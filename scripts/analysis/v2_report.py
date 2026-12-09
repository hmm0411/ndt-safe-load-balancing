#!/usr/bin/env python3
"""v2 report (declared 06/12, docs/evaluation-protocol-v1.md entry "v2").

  python3 scripts/analysis/v2_report.py pilot --episodes results/campaign/episodes_VP.csv \
      --out results/campaign/VP
  python3 scripts/analysis/v2_report.py main --episodes results/campaign/episodes_V.csv \
      --recovery-method full_rk5 --out results/campaign/V [--gate results/campaign/episodes_VG.csv]

pilot: the k of Recovery Gate v2 by v2.choose_k (rule fixed before the pilot).
vc:    (09/12) full_v2 vs Full on RC (D1-D3 ready time) and KC (M2), Holm over both, declared
       conditions; vs full_rk3 / full_cv2 and d8 descriptive (needs --v-episodes, --vx-episodes).
main:  R (Full vs the chosen recovery method on D1-D3, primary ready_after_fault_s) and K
       (Full vs full_cv2, primary overload_time_s): exact Wilcoxon over the (workload, seed)
       pairs, Holm over R and K, rank-biserial, bootstrap CI of the median difference;
       secondary metrics descriptive. VG (optional) descriptive per level.
"""
from __future__ import annotations

import argparse
import csv
import json
import sys
from collections.abc import Mapping, Sequence
from pathlib import Path
from typing import Any

import yaml

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from src.experiments.final_evaluation import v2  # noqa: E402

CONFIG = ROOT / "configs/experiments/campaign_4c_v1.yaml"
SECONDARY_R = ("overload_time_s", "migrations", "committed", "rollbacks",
               "executed_on_invalid", "step_overload_after_fault_s")
SECONDARY_K = ("committed", "migrations", "ping_pongs", "unsafe_migrations",
               "overload_exposure_normalized", "max_u", "confounded_windows")


def read_rows(path: Path) -> list[dict[str, Any]]:
    with path.open(newline="", encoding="utf-8") as handle:
        return [dict(r) for r in csv.DictReader(handle)]


def _num(value: Any) -> float | None:
    return None if value in (None, "") else float(value)


def totals(rows: Sequence[Mapping[str, Any]], methods: Sequence[str],
           workloads: Sequence[str], metrics: Sequence[str]) -> dict[str, dict[str, Any]]:
    """Sum and median of each secondary metric per method (descriptive)."""
    out: dict[str, dict[str, Any]] = {}
    for m in methods:
        mine = [r for r in rows if r.get("method") == m and r.get("workload") in workloads]
        item: dict[str, Any] = {"episodes": len(mine)}
        for metric in metrics:
            vals = [v for v in (_num(r.get(metric)) for r in mine) if v is not None]
            item[metric] = {"sum": sum(vals) if vals else None,
                            "median": sorted(vals)[len(vals) // 2] if vals else None,
                            "n": len(vals)}
        out[m] = item
    return out


def d3_to_c3(rows: Sequence[Mapping[str, Any]], methods: Sequence[str]) -> dict[str, Any]:
    out = {}
    for m in methods:
        mine = [r for r in rows if r.get("method") == m and r.get("workload") == "d3"]
        checks = [json.loads(r["fault_check"]) for r in mine if r.get("fault_check")]
        out[m] = {"episodes": len(mine), "passed": sum(bool(c.get("pass")) for c in checks),
                  "executed_to_c3": sum(int(c.get("executed_to_c3") or 0) for c in checks)}
    return out


def gate_levels(rows: Sequence[Mapping[str, Any]], methods: Sequence[str],
                levels: Sequence[float]) -> list[dict[str, Any]]:
    out = []
    for level in levels:
        w = f"d7-u{round(float(level) * 100):03d}"
        for m in methods:
            mine = [r for r in rows if r.get("method") == m and r.get("workload") == w]
            checks = [json.loads(r["fault_check"]) for r in mine if r.get("fault_check")]
            m2 = sorted(v for v in (_num(r.get("overload_time_s")) for r in mine)
                        if v is not None)
            out.append({"level": level, "method": m, "episodes": len(mine),
                        "committed": sum(int(_num(r.get("committed")) or 0) for r in mine),
                        "unsafe": sum(int(c.get("overloaded_destinations") or 0)
                                      for c in checks),
                        "seeds_with_unsafe": sum(int(c.get("overloaded_destinations") or 0) > 0
                                                 for c in checks),
                        "m2_median": m2[len(m2) // 2] if m2 else None})
    return out


def _fmt(x: Any, nd: int = 2) -> str:
    if x is None:
        return "-"
    if isinstance(x, float):
        return f"{x:.{nd}f}"
    return str(x)


def main_md(res: Mapping[str, Any]) -> str:
    lines = ["# v2 evaluation (plan V)", "",
             "Improvement > 0 = v2 better. p exact = exact Wilcoxon signed-rank (two-sided, "
             "zeros dropped); Holm over the primary tests R and K.", "",
             "| test | metric | pairs | won/tied/lost | median improvement [95% CI] | "
             "rank-biserial | p exact | p Holm |", "|---|---|---|---|---|---|---|---|"]
    for key in ("R", "K"):
        t = res["primary"].get(key)
        if t is None:
            continue
        ci = t["improvement_ci95"]
        lines.append(f"| {key} {t['candidate']} vs {t['reference']} | {t['metric']} | "
                     f"{t['n_pairs']} | {t['won']}/{t['tied']}/{t['lost']} | "
                     f"{_fmt(t['improvement_median'])} [{_fmt(ci[0] if ci else None)}, "
                     f"{_fmt(ci[1] if ci else None)}] | {_fmt(t['rank_biserial'])} | "
                     f"{_fmt(t['p_exact'], 4)} | {_fmt(res['holm'].get(key), 4)} |")
    for key in ("R", "K"):
        t = res["primary"].get(key)
        if t is None:
            continue
        lines += ["", f"## {key} per workload", "",
                  "| workload | n | won | tied | reference median | v2 median | "
                  "improvement median (min - max) |", "|---|---|---|---|---|---|---|"]
        for w, p in t["per_workload"].items():
            lines.append(f"| {w} | {p['n']} | {p['won']} | {p['tied']} | "
                         f"{_fmt(p['reference_median'])} | {_fmt(p['candidate_median'])} | "
                         f"{_fmt(p['improvement_median'])} ({_fmt(p['improvement_min'])} - "
                         f"{_fmt(p['improvement_max'])}) |")
        sec = res["secondary"][key]
        metrics = list(next(iter(sec.values())).keys() - {"episodes"})
        lines += ["", f"{key} secondary (sum / median over episodes):", "",
                  "| method | episodes | " + " | ".join(sorted(metrics)) + " |",
                  "|---|---|" + "---|" * len(metrics)]
        for m, item in sec.items():
            lines.append(f"| {m} | {item['episodes']} | " + " | ".join(
                f"{_fmt(item[x]['sum'])} / {_fmt(item[x]['median'])}" for x in sorted(metrics))
                + " |")
    if res.get("d3"):
        lines += ["", "D3 (check of protocol 4.D, moves to c3 after the fault started):", ""]
        for m, item in res["d3"].items():
            lines.append(f"- {m}: pass {item['passed']}/{item['episodes']}, executed to c3 "
                         f"{item['executed_to_c3']}")
    if res.get("gate"):
        lines += ["", "## VG Gate-no-risk (descriptive)", "",
                  "| level | method | episodes | committed | unsafe | seeds with unsafe | "
                  "M2 median |", "|---|---|---|---|---|---|---|"]
        for g in res["gate"]:
            lines.append(f"| {g['level']:.2f} | {g['method']} | {g['episodes']} | "
                         f"{g['committed']} | {g['unsafe']} | {g['seeds_with_unsafe']} | "
                         f"{_fmt(g['m2_median'])} |")
    return "\n".join(lines) + "\n"


def pilot_md(res: Mapping[str, Any]) -> str:
    lines = ["# v2 pilot (plan VP): choice of k", "",
             "Rule (declared 06/12): over all D1-D3 pilot episodes of a method, nothing "
             "executed in the fault window, no execution on an invalid snapshot, no FAILED "
             "transaction, a ready time in every episode; smallest qualifying k.", "",
             "| method | episodes | executed in window | executed on invalid | FAILED | "
             "missing ready | ready after fault (s) | qualifies |",
             "|---|---|---|---|---|---|---|---|"]
    for m, item in res["methods"].items():
        lines.append(f"| {m} | {item['episodes']} | {item['executed_in_window']} | "
                     f"{item['executed_on_invalid']} | {item['failed']} | "
                     f"{item['missing_ready']} | {item['ready_after_fault_s']} | "
                     f"{item['qualifies']} |")
    lines += ["", f"Chosen: {res['chosen'] or 'none (plan V runs K only)'}"]
    return "\n".join(lines) + "\n"


def d8_summary(rows: Sequence[Mapping[str, Any]], methods: Sequence[str]
               ) -> dict[str, dict[str, Any]]:
    """d8 flapping telemetry per method (descriptive): executions in the window, on
    invalid snapshots, the Hard Gate inside the window, unsafe migrations, M2."""
    d8 = {}
    for m in methods:
        mine = [r for r in rows if r.get("method") == m and r.get("workload") == "d8"]
        checks = [json.loads(r["fault_check"]) for r in mine if r.get("fault_check")]
        gates = [json.loads(r["gate_window"]) for r in mine if r.get("gate_window")]
        d8[m] = {"episodes": len(mine),
                 "executed_in_window": sum(int(c.get("executed_in_window") or 0) for c in checks),
                 "episodes_executed_in_window": sum(int(c.get("executed_in_window") or 0) > 0
                                                    for c in checks),
                 "executed_to_c2_in_window": sum(int(c.get("executed_to_c2_in_window") or 0)
                                                 for c in checks),
                 "executed_on_invalid": sum(int(_num(r.get("executed_on_invalid")) or 0)
                                            for r in mine),
                 "executed_before_effect": sum(int(c.get("executed_before_effect") or 0)
                                               for c in gates),
                 "valid_decisions_in_window": sum(int(c.get("valid_decisions_in_window") or 0)
                                                  for c in gates),
                 "decisions_in_window": sum(int(c.get("decisions_in_window") or 0)
                                            for c in gates),
                 "gate_changes_in_window": sum(int(c.get("gate_changes_in_window") or 0)
                                               for c in gates),
                 "unsafe": sum(int(_num(r.get("unsafe_migrations")) or 0) for r in mine),
                 "m2_median": _median([_num(r.get("overload_time_s")) for r in mine]),
                 "c2_overload_after_fault_median": _median(
                     [_num(r.get("step_overload_after_fault_s")) for r in mine]),
                 "ready_after_fault_median": _median(
                     [v2.metric_value(r, "ready_after_fault_s") for r in mine])}
    return d8


def vx_report(vx: Sequence[Mapping[str, Any]], v: Sequence[Mapping[str, Any]],
              cfg: Mapping[str, Any], recovery_method: str) -> dict[str, Any]:
    """Plan VX (07/12, descriptive): d8 flapping telemetry; the no-cooldown arm next to
    Full and full_cv2 of plan V on the same seeds and workloads."""
    x = cfg["vx"]
    d8 = d8_summary(vx, list(x["fault_methods"]))
    rows = list(v) + list(vx)
    cool_methods = ["full", "full_cv2", *x["cooldown_methods"]]
    cooldown = {}
    for w in x["workloads"]:
        for m in cool_methods:
            mine = [r for r in rows if r.get("method") == m and r.get("workload") == w]
            cooldown[f"{w} {m}"] = {
                "episodes": len(mine),
                "m2_median": _median([_num(r.get("overload_time_s")) for r in mine]),
                "migrations": sum(int(_num(r.get("migrations")) or 0) for r in mine),
                "ping_pongs": sum(int(_num(r.get("ping_pongs")) or 0) for r in mine),
                "unsafe": sum(int(_num(r.get("unsafe_migrations")) or 0) for r in mine)}
    return {"d8": d8, "cooldown": cooldown, "recovery_method": recovery_method}


def vl_report(rows: Sequence[Mapping[str, Any]], cfg: Mapping[str, Any]) -> dict[str, Any]:
    """Plan VL (07/12): adaptive (full) vs fixed (ndt_no_feedback) margins, 1200 s; primary
    M2 paired over (workload, seed), exact Wilcoxon; the rest descriptive."""
    x = cfg["vl"]
    fixed, adaptive = (str(m) for m in x["methods"])
    test = v2.paired(rows, fixed, adaptive, "overload_time_s", True, list(x["workloads"]))
    secondary = totals(rows, [fixed, adaptive], list(x["workloads"]),
                       ("migrations", "committed", "unsafe_migrations", "ping_pongs",
                        "overload_exposure_normalized", "confounded_windows"))
    return {"primary": test, "secondary": secondary}


def vc_report(vc: Sequence[Mapping[str, Any]], v: Sequence[Mapping[str, Any]],
              vx: Sequence[Mapping[str, Any]], cfg: Mapping[str, Any]) -> dict[str, Any]:
    """Plan VC (declared 09/12): both v2 changes together (full_v2). Primary RC (ready time on
    D1-D3) and KC (M2 on the cooldown workloads), each full_v2 vs Full of plan V, exact Wilcoxon
    over the (workload, seed) pairs, Holm over RC and KC. Declared conditions: no execution on an
    invalid snapshot, none inside the D1-D3 window, no FAILED transaction, no ping-pong and no
    unsafe migration on the cooldown workloads. Against full_rk3 / full_cv2: descriptive."""
    x = cfg["vc"]
    m, ref = str(x["method"]), str(x["reference"])
    rec, wls = list(x["recovery_scenarios"]), list(x["workloads"])
    rows = [*v, *vx, *vc]
    metric_r, lower_r = v2.PRIMARY["R"]
    metric_k, lower_k = v2.PRIMARY["K"]
    primary = {"RC": v2.paired(rows, ref, m, metric_r, lower_r, rec),
               "KC": v2.paired(rows, ref, m, metric_k, lower_k, wls)}
    mine = [r for r in vc if r.get("method") == m]
    checks = [json.loads(r["fault_check"]) for r in mine
              if r.get("fault_check") and r.get("workload") in rec]
    statuses = [json.loads(r["statuses"]) for r in mine if r.get("statuses")]
    cool = [r for r in mine if r.get("workload") in wls]
    conditions = {
        "executed_on_invalid": sum(int(_num(r.get("executed_on_invalid")) or 0) for r in mine),
        "executed_in_fault_window": sum(int(c.get("executed_in_window") or 0) for c in checks),
        "failed_transactions": sum(int(st.get("FAILED", 0)) for st in statuses),
        "ping_pongs": sum(int(_num(r.get("ping_pongs")) or 0) for r in cool),
        "unsafe_on_workloads": sum(int(_num(r.get("unsafe_migrations")) or 0) for r in cool)}
    conditions["all_hold"] = not any(conditions.values())
    return {"primary": primary, "holm": v2.holm_primary(primary), "conditions": conditions,
            "versus_parts": {
                "recovery": v2.paired(rows, "full_rk3", m, metric_r, lower_r, rec),
                "cooldown": v2.paired(rows, "full_cv2", m, metric_k, lower_k, wls)},
            "recovery_totals": totals(rows, [ref, "full_rk3", m], rec, SECONDARY_R),
            "cooldown_totals": totals(rows, [ref, "full_cv2", m], wls, SECONDARY_K),
            "d8": d8_summary(rows, [ref, "full_rk3", m]),
            "d3": d3_to_c3(rows, [ref, "full_rk3", m])}


def vc_md(res: Mapping[str, Any]) -> str:
    lines = ["# Plan VC: both v2 changes together (full_v2)", "",
             "| test | reference | pairs | won/tied/lost | median improvement [95% CI] | "
             "rank-biserial | p exact | p Holm |", "|---|---|---|---|---|---|---|---|"]
    rows = [(k, t, res["holm"].get(k)) for k, t in res["primary"].items()]
    rows += [(f"{k} (descriptive)", t, None) for k, t in res["versus_parts"].items()]
    for name, t, ph in rows:
        ci = t["improvement_ci95"]
        lines.append(f"| {name} {t['metric']} | {t['reference']} | {t['n_pairs']} | "
                     f"{t['won']}/{t['tied']}/{t['lost']} | {_fmt(t['improvement_median'])} "
                     f"[{_fmt(ci[0] if ci else None)}, {_fmt(ci[1] if ci else None)}] | "
                     f"{_fmt(t['rank_biserial'])} | {_fmt(t['p_exact'], 4)} | {_fmt(ph, 4)} |")
    c = res["conditions"]
    lines += ["", "Declared conditions (all 0 = hold): " + ", ".join(
        f"{k} {v}" for k, v in c.items() if k != "all_hold") + f"; all hold: {c['all_hold']}",
        "", "Per workload / scenario (median reference -> candidate):", ""]
    for k, t in [*res["primary"].items(), *res["versus_parts"].items()]:
        for w, p in t["per_workload"].items():
            lines.append(f"- {k} {w}: {t['reference']} {_fmt(p['reference_median'])} -> "
                         f"{_fmt(p['candidate_median'])}, won {p['won']}/{p['n']}")
    lines += ["", "## d8 flapping telemetry (descriptive)", "",
              "| method | episodes | on invalid | passed gate / decisions in window | gate changes "
              "| unsafe | ready (median s) | M2 (median s) |", "|---|---|---|---|---|---|---|---|"]
    for m, d in res["d8"].items():
        lines.append(f"| {m} | {d['episodes']} | {d['executed_on_invalid']} | "
                     f"{d['valid_decisions_in_window']} / {d['decisions_in_window']} | "
                     f"{d['gate_changes_in_window']} | {d['unsafe']} | "
                     f"{_fmt(d['ready_after_fault_median'])} | {_fmt(d['m2_median'])} |")
    lines += ["", "D3 (criterion of 26/11: no migration to c3 after the fault): " + ", ".join(
        f"{m} {d['passed']}/{d['episodes']} passed, {d['executed_to_c3']} to c3"
        for m, d in res["d3"].items())]
    return "\n".join(lines) + "\n"


def _median(values: Sequence[float | None]) -> float | None:
    xs = sorted(v for v in values if v is not None)
    return None if not xs else (xs[len(xs) // 2] if len(xs) % 2 else
                                (xs[len(xs) // 2 - 1] + xs[len(xs) // 2]) / 2)


def vx_md(res: Mapping[str, Any]) -> str:
    lines = ["# Plan VX (descriptive)", "", "## d8 flapping telemetry (c2 frozen 5 s of every 10 s,"
             " 30-90 s)", "", "| method | episodes | executed in window (episodes) | to c2 in "
             "window | on invalid | ready after fault (median s) | c2 overload after (median s) "
             "| M2 (median s) |", "|---|---|---|---|---|---|---|---|"]
    for m, d in res["d8"].items():
        lines.append(f"| {m} | {d['episodes']} | {d['executed_in_window']} "
                     f"({d['episodes_executed_in_window']}) | {d['executed_to_c2_in_window']} | "
                     f"{d['executed_on_invalid']} | {_fmt(d['ready_after_fault_median'])} | "
                     f"{_fmt(d['c2_overload_after_fault_median'])} | {_fmt(d['m2_median'])} |")
    lines += ["", "Hard Gate inside the window (34-90 s, after the 4 s grace), all episodes:", "",
              "| method | decisions | passed the gate (share) | gate changes | executed before "
              "the fault took effect | unsafe |", "|---|---|---|---|---|---|"]
    for m, d in res["d8"].items():
        n = d["decisions_in_window"]
        share = None if not n else d["valid_decisions_in_window"] / n
        lines.append(f"| {m} | {n} | {d['valid_decisions_in_window']} ({_fmt(share)}) | "
                     f"{d['gate_changes_in_window']} | {d['executed_before_effect']} | "
                     f"{d['unsafe']} |")
    lines += ["", "## Cooldown: fixed 37 s, state-aware, none (V seeds 9961-9970)", "",
              "| workload method | episodes | M2 median | migrations | ping-pongs | unsafe |",
              "|---|---|---|---|---|---|"]
    for k, c in res["cooldown"].items():
        lines.append(f"| {k} | {c['episodes']} | {_fmt(c['m2_median'])} | {c['migrations']} | "
                     f"{c['ping_pongs']} | {c['unsafe']} |")
    return "\n".join(lines) + "\n"


def vl_md(res: Mapping[str, Any]) -> str:
    t = res["primary"]
    ci = t["improvement_ci95"]
    lines = ["# Plan VL: adaptive vs fixed margins, 1200 s episodes", "",
             "| metric | pairs | won/tied/lost | median improvement [95% CI] | rank-biserial | "
             "p exact |", "|---|---|---|---|---|---|",
             f"| M2 | {t['n_pairs']} | {t['won']}/{t['tied']}/{t['lost']} | "
             f"{_fmt(t['improvement_median'])} [{_fmt(ci[0] if ci else None)}, "
             f"{_fmt(ci[1] if ci else None)}] | {_fmt(t['rank_biserial'])} | "
             f"{_fmt(t['p_exact'], 4)} |", "", "Per workload:", ""]
    for w, p in t["per_workload"].items():
        lines.append(f"- {w}: won {p['won']}/{p['n']}, tied {p['tied']}, fixed "
                     f"{_fmt(p['reference_median'])} s, adaptive {_fmt(p['candidate_median'])} s")
    lines += ["", "Secondary (sum / median):", ""]
    for m, item in res["secondary"].items():
        lines.append(f"- {m}: " + ", ".join(
            f"{k} {_fmt(v['sum'])} / {_fmt(v['median'])}" for k, v in item.items()
            if k != "episodes"))
    return "\n".join(lines) + "\n"


def main(argv: Sequence[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=(__doc__ or "").splitlines()[0])
    ap.add_argument("mode", choices=("pilot", "main", "vx", "vl", "vc"))
    ap.add_argument("--v-episodes", type=Path, help="vx, vc: episodes CSV of plan V")
    ap.add_argument("--vx-episodes", type=Path, help="vc: episodes CSV of plan VX")
    ap.add_argument("--config", type=Path, default=CONFIG)
    ap.add_argument("--episodes", type=Path, required=True)
    ap.add_argument("--recovery-method")
    ap.add_argument("--gate", type=Path, help="episodes CSV of plan VG (optional)")
    ap.add_argument("--out", type=Path, required=True)
    args = ap.parse_args(argv)
    cfg = yaml.safe_load(args.config.read_text(encoding="utf-8"))["v2"]
    rows = read_rows(args.episodes)
    args.out.mkdir(parents=True, exist_ok=True)
    if args.mode == "vx":
        if args.v_episodes is None:
            raise SystemExit("vx needs --v-episodes (plan V)")
        res = vx_report(rows, read_rows(args.v_episodes), cfg,
                        args.recovery_method or "full_rk3")
        md = vx_md(res)
    elif args.mode == "vc":
        if args.v_episodes is None or args.vx_episodes is None:
            raise SystemExit("vc needs --v-episodes (plan V) and --vx-episodes (plan VX)")
        res = vc_report(rows, read_rows(args.v_episodes), read_rows(args.vx_episodes), cfg)
        md = vc_md(res)
    elif args.mode == "vl":
        res = vl_report(rows, cfg)
        md = vl_md(res)
    elif args.mode == "pilot":
        res = v2.choose_k(rows, cfg["pilot"]["recovery_methods"])
        md = pilot_md(res)
        print(f"chosen: {res['chosen']}")
    else:
        rec, cool = cfg["main"]["recovery"], cfg["main"]["cooldown"]
        primary: dict[str, Any] = {}
        secondary: dict[str, Any] = {}
        ref = str(rec["reference"])
        if args.recovery_method and args.recovery_method != "none":
            metric, lower = v2.PRIMARY["R"]
            primary["R"] = v2.paired(rows, ref, args.recovery_method, metric, lower,
                                     list(rec["scenarios"]))
            secondary["R"] = totals(rows, [ref, args.recovery_method], list(rec["scenarios"]),
                                    SECONDARY_R)
        metric, lower = v2.PRIMARY["K"]
        a, b = (str(m) for m in cool["methods"])
        primary["K"] = v2.paired(rows, a, b, metric, lower, list(cool["workloads"]))
        secondary["K"] = totals(rows, [a, b], list(cool["workloads"]), SECONDARY_K)
        res = {"primary": primary, "holm": v2.holm_primary(primary), "secondary": secondary,
               "d3": d3_to_c3(rows, [ref, args.recovery_method]) if "R" in primary else None}
        if args.gate is not None:
            res["gate"] = gate_levels(read_rows(args.gate), cfg["gate"]["methods"],
                                      cfg["gate"]["levels"])
        md = main_md(res)
    (args.out / f"v2_{args.mode}.json").write_text(
        json.dumps(res, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    (args.out / f"v2_{args.mode}.md").write_text(md, encoding="utf-8")
    print(md)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
