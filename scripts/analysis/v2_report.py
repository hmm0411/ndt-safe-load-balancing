#!/usr/bin/env python3
"""v2 report (declared 06/12, docs/evaluation-protocol-v1.md entry "v2").

  python3 scripts/analysis/v2_report.py pilot --episodes results/campaign/episodes_VP.csv \
      --out results/campaign/VP
  python3 scripts/analysis/v2_report.py main --episodes results/campaign/episodes_V.csv \
      --recovery-method full_rk5 --out results/campaign/V [--gate results/campaign/episodes_VG.csv]

pilot: the k of Recovery Gate v2 by v2.choose_k (rule fixed before the pilot).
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


def main(argv: Sequence[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=(__doc__ or "").splitlines()[0])
    ap.add_argument("mode", choices=("pilot", "main"))
    ap.add_argument("--config", type=Path, default=CONFIG)
    ap.add_argument("--episodes", type=Path, required=True)
    ap.add_argument("--recovery-method")
    ap.add_argument("--gate", type=Path, help="episodes CSV of plan VG (optional)")
    ap.add_argument("--out", type=Path, required=True)
    args = ap.parse_args(argv)
    cfg = yaml.safe_load(args.config.read_text(encoding="utf-8"))["v2"]
    rows = read_rows(args.episodes)
    args.out.mkdir(parents=True, exist_ok=True)
    if args.mode == "pilot":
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
