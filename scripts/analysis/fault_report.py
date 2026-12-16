#!/usr/bin/env python3
"""Fault scenarios D (D1-D7) and fault ablations DA: report from the collected episodes.

    python3 scripts/analysis/fault_report.py \
        --episodes results/campaign/episodes_D.csv results/campaign/episodes_DA.csv \
        --plans results/campaign/plan_D.csv results/campaign/plan_DA.csv \
        --out results/campaign/D

D1-D6: expected behaviour of Full (check_episode), k/n episodes passed.
D7: S1 = destinations overloaded after a committed migration (actual U_dst >= 1), Full vs
    Threshold paired by seed at every destination level; Wilcoxon (zero pairs dropped) per
    level, Holm over the levels (protocol "Thay doi" 28/11). Secondary: M2 overload time and
    peak U (the cost of refusing to migrate).
DA: what each ablation did in its fault, next to Full on the same seeds; descriptive.
D1-D3 (04/12, descriptive): when the Hard Gate reopened after the fault; D3 moves to c3.
Exit 1 when an episode of the plans is missing.
"""
from __future__ import annotations

import argparse
import csv
import json
import statistics
import sys
from collections.abc import Mapping, Sequence
from pathlib import Path
from typing import Any

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from scripts.analysis.campaign_report import ACCENT, STYLE, _value  # noqa: E402
from src.experiments.final_evaluation.stats import (  # noqa: E402
    exact_signed_rank_p,
    holm,
    wilcoxon_signed_rank,
)

SCENARIOS = ("d1", "d2", "d3", "d4", "d5", "d6")
D7_METHODS = ("full", "threshold")


def read(paths: Sequence[Path]) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    for path in paths:
        with path.open(newline="", encoding="utf-8") as handle:
            for r in csv.DictReader(handle):
                r = dict(r)
                r["check"] = json.loads(r["fault_check"]) if r.get("fault_check") else {}
                r["recovery"] = (json.loads(r["gate_recovery"]) if r.get("gate_recovery")
                                 else None)
                rows.append(r)
    ids = [r["episode_id"] for r in rows]
    if len(set(ids)) != len(ids):
        raise SystemExit("an episode appears twice in the episode files")
    return rows


def missing_from(plans: Sequence[Path], rows: Sequence[Mapping[str, Any]]) -> list[str]:
    done = {r["episode_id"] for r in rows}
    planned: list[str] = []
    for path in plans:
        with path.open(newline="", encoding="utf-8") as handle:
            planned += [r["episode_id"] for r in csv.DictReader(handle)]
    return [e for e in planned if e not in done]


def _med(values: Sequence[float | None]) -> float | None:
    known = [float(v) for v in values if v is not None]
    return statistics.median(known) if known else None


def _fmt(value: Any, digits: int = 2) -> str:
    if value is None:
        return "–"
    if isinstance(value, float):
        return f"{value:.{digits}f}".rstrip("0").rstrip(".") if digits else f"{value:.0f}"
    return str(value)


def scenario_table(rows: Sequence[Mapping[str, Any]]) -> list[dict[str, Any]]:
    """D1-D6, Full of plan D: passed k/n and what the check measured."""
    out = []
    for s in SCENARIOS:
        sub = [r for r in rows if r["episode_id"].startswith("D-full-") and r["workload"] == s]
        checks = [r["check"] for r in sub]
        item: dict[str, Any] = {"scenario": s, "episodes": len(sub),
                                "passed": sum(c.get("pass") is True for c in checks),
                                "fault_took_effect": sum(c.get("fault_took_effect", True) is True
                                                         for c in checks)}
        if s in ("d1", "d2", "d3"):
            item["decisions_in_window"] = _med([c.get("decisions_in_window") for c in checks])
            item["executed_in_window"] = sum(int(c.get("executed_in_window") or 0)
                                             for c in checks)
        if s in ("d4", "d5", "d6"):
            item["statuses"] = sorted(str(c.get("migration_status") or c.get("http_statuses"))
                                      for c in checks)
        if s == "d1":
            item["step_overload_after_fault_s"] = _med(
                [_value(r.get("step_overload_after_fault_s")) for r in sub])
        out.append(item)
    return out


def recovery(rows: Sequence[Mapping[str, Any]]) -> dict[str, Any]:
    """D1-D3, Full (descriptive, 04/12): when the Hard Gate reopened after the fault, and for
    D3 every migration to c3, during the fault (c3 stopped) or after the gate reopened."""
    out: dict[str, Any] = {}
    for s in ("d1", "d2", "d3"):
        sub = sorted((r for r in rows if r["episode_id"].startswith("D-full-")
                      and r["workload"] == s and r.get("recovery")), key=lambda r: int(r["seed"]))
        if not sub:
            continue
        closed = [r["recovery"]["gate_closed_after_fault_s"] for r in sub]
        known = [float(c) for c in closed if c is not None]
        item: dict[str, Any] = {
            "episodes": len(sub), "fault_end_s": sub[0]["recovery"]["fault_end_s"],
            "gate_closed_after_fault_s": {"median": _med(known),
                                          "min": min(known, default=None),
                                          "max": max(known, default=None)},
            "invalid_decisions_median": _med([r["recovery"]["invalid_decisions"] for r in sub])}
        if s == "d3":
            per_seed = []
            for r in sub:
                rec = r["recovery"]
                lo, hi = float(rec["fault_start_s"]), float(rec["fault_end_s"])
                reopened = rec["gate_reopened_s"]
                to_c3 = [e for e in rec["executed"] if e["target"] == "c3"]
                per_seed.append({
                    "seed": int(r["seed"]), "pass": r["check"].get("pass"),
                    "gate_reopened_s": reopened,
                    "to_c3_during_fault": [e for e in to_c3 if lo <= e["t"] <= hi],
                    "to_c3_gate_closed_after_fault": [
                        e for e in to_c3 if hi < e["t"] and (reopened is None
                                                            or e["t"] < reopened)],
                    "to_c3_after_reopen": [e for e in to_c3
                                           if reopened is not None and e["t"] >= reopened]})
            item["c3"] = per_seed
        out[s] = item
    return out


def d7_level(workload: str) -> float:
    return int(workload.split("-u", 1)[1]) / 100.0


def d7(rows: Sequence[Mapping[str, Any]]) -> dict[str, Any]:
    """Per level: S1 of Full and Threshold by seed, Wilcoxon on Threshold - Full."""
    sub = [r for r in rows if str(r["workload"]).startswith("d7-")
           and r["episode_id"].startswith("D-")]
    levels = sorted({str(r["workload"]) for r in sub}, key=d7_level)
    out: dict[str, Any] = {}
    for w in levels:
        by: dict[str, dict[int, Mapping[str, Any]]] = {m: {} for m in D7_METHODS}
        for r in sub:
            if r["workload"] == w and r["method"] in by:
                by[r["method"]][int(r["seed"])] = r
        seeds = sorted(set(by["full"]) & set(by["threshold"]))

        def s1(r: Mapping[str, Any]) -> float:
            return float(r["check"].get("overloaded_destinations") or 0)

        diffs = [s1(by["threshold"][s]) - s1(by["full"][s]) for s in seeds]
        test = wilcoxon_signed_rank(diffs) if seeds else None
        item: dict[str, Any] = {"level": d7_level(w), "pairs": len(seeds),
                                "test": None if test is None else vars(test),
                                "p_exact": exact_signed_rank_p(diffs) if seeds else None}
        for m in D7_METHODS:
            eps = list(by[m].values())
            item[m] = {
                "episodes": len(eps),
                "s1_total": sum(s1(r) for r in eps),
                "episodes_with_unsafe": sum(s1(r) > 0 for r in eps),
                "committed": sum(int(_value(r.get("committed")) or 0) for r in eps),
                "migrations_median": _med([_value(r.get("migrations")) for r in eps]),
                "max_u_dst_post": max((float(r["check"]["max_u_dst_post"]) for r in eps
                                       if r["check"].get("max_u_dst_post") is not None),
                                      default=None),
                "overload_time_median": _med([_value(r.get("overload_time_s")) for r in eps]),
                "peak_u_median": _med([_value(r.get("max_u")) for r in eps]),
            }
        item["seeds_full_safer"] = sum(d > 0 for d in diffs)
        item["seeds_tied"] = sum(d == 0 for d in diffs)
        out[w] = item
    # Holm over every declared level (protocol 28/11: "Holm qua 5 mức"); a level where all
    # pairs tie has no test and enters the family with p = 1 (06/12, it was left out before).
    adjusted = holm({w: (v["test"] or {}).get("p_value") for w, v in out.items()})
    family = holm({w: 1.0 if v["p_exact"] is None else v["p_exact"] for w, v in out.items()})
    for w, v in out.items():
        v["p_holm_tested_only"] = adjusted.get(w)
        v["p_holm"] = family.get(w)
    return out


def ablations(rows: Sequence[Mapping[str, Any]]) -> list[dict[str, Any]]:
    """DA episodes next to Full on the same fault and seed (D1/D2 from plan D)."""
    out = []
    da = [r for r in rows if r["episode_id"].startswith("DA-")]
    for r in sorted(da, key=lambda r: (r["workload"], r["method"], int(r["seed"]))):
        ref = next((x for x in rows if x["episode_id"].startswith(("D-full-", "DA-full-"))
                    and x["method"] == "full" and x["workload"] == r["workload"]
                    and x["seed"] == r["seed"]), None)
        c = r["check"]
        item = {"method": r["method"], "fault": r["workload"], "seed": int(r["seed"]),
                "pass": c.get("pass"), "executed_in_window": c.get("executed_in_window"),
                "executed_to_c2_in_window": c.get("executed_to_c2_in_window"),
                "migration_status": c.get("migration_status"),
                "owner_after": c.get("owner_after"),
                "killed_during_delay": c.get("killed_during_delay"),
                "step_overload_after_fault_s": _value(r.get("step_overload_after_fault_s")),
                "step_peak_u_after_fault": _value(r.get("step_peak_u_after_fault")),
                "to_step_decisions": c.get("to_step_decisions"),
                "overload_time_s": _value(r.get("overload_time_s"))}
        if ref is not None and ref is not r:
            rc = ref["check"]
            item["full_reference"] = {
                "pass": rc.get("pass"), "executed_in_window": rc.get("executed_in_window"),
                "migration_status": rc.get("migration_status"),
                "step_overload_after_fault_s": _value(ref.get("step_overload_after_fault_s")),
                "overload_time_s": _value(ref.get("overload_time_s"))}
        out.append(item)
    return out


def plot_d7(result: Mapping[str, Any], path: Path) -> None:
    levels = [v["level"] for v in result.values()]
    fig, ax = plt.subplots(figsize=(3.4, 2.3))
    # Full first (solid, filled), Threshold on top (dashed, hollow) so both stay visible at 0
    for m, color, marker, label, style, face, z in (
            ("full", ACCENT, "o", "Full", "-", ACCENT, 2),
            ("threshold", "#f47230", "s", "Threshold", "--", "white", 3)):
        ys = [v[m]["episodes_with_unsafe"] for v in result.values()]
        ax.plot(levels, ys, color=color, marker=marker, linewidth=1.4, markersize=5,
                linestyle=style, markerfacecolor=face, label=label, zorder=z)
    ax.set_xlabel("Destination load level (U of c2-c4)")
    ax.set_ylabel("Episodes with an overloaded\ndestination (of 10)")
    ax.set_xticks(levels)
    ax.set_ylim(-0.5, 10.5)
    ax.legend(frameon=False)
    for ext in ("png", "pdf"):
        fig.savefig(path.with_suffix(f".{ext}"))
    plt.close(fig)


def _moves(events: Sequence[Mapping[str, Any]]) -> str:
    return ", ".join(f"{_fmt(float(e['t']), 1)} s {e['status']}" for e in events) or "–"


def recovery_md(rec: Mapping[str, Any]) -> list[str]:
    if not rec:
        return []
    lines = ["", "## D1-D3, Full: when the Hard Gate reopened (descriptive, added 04/12)", "",
             "Not a pass criterion. The twinning rate (60 s window, >= 0.95) keeps snapshots "
             "invalid after the fault ends; reopened = first decision after the fault that is "
             "not INVALID_SNAPSHOT.", "",
             "| fault | episodes | fault ends (s) | gate closed after the fault (s), median "
             "[min, max] | INVALID_SNAPSHOT decisions (median) |", "|---|---|---|---|---|"]
    for s, v in rec.items():
        g = v["gate_closed_after_fault_s"]
        lines.append(f"| {s.upper()} | {v['episodes']} | {_fmt(float(v['fault_end_s']), 1)} | "
                     f"{_fmt(g['median'], 1)} [{_fmt(g['min'], 1)}, {_fmt(g['max'], 1)}] | "
                     f"{_fmt(v['invalid_decisions_median'], 0)} |")
    if "c3" in rec.get("d3", {}):
        lines += ["", "D3: migrations to c3 (c3 stopped during the fault). The check counts a "
                  "move to c3 at any time after the fault started.", "",
                  "| seed | pass | gate reopened (s) | to c3 during the fault | to c3 after the "
                  "fault, gate closed | to c3 after the gate reopened |", "|---|---|---|---|---|---|"]
        for c in rec["d3"]["c3"]:
            lines.append(f"| {c['seed']} | {c['pass']} | {_fmt(c['gate_reopened_s'], 1)} | "
                         f"{_moves(c['to_c3_during_fault'])} | "
                         f"{_moves(c['to_c3_gate_closed_after_fault'])} | "
                         f"{_moves(c['to_c3_after_reopen'])} |")
    return lines


def report_md(table: Sequence[Mapping[str, Any]], d7r: Mapping[str, Any],
              da: Sequence[Mapping[str, Any]], missing: Sequence[str],
              rec: Mapping[str, Any] | None = None) -> str:
    lines = ["# Scenario D: faults, and fault ablations (DA)", ""]
    if missing:
        lines += [f"**Incomplete: {len(missing)} planned episodes missing** "
                  f"({', '.join(missing[:8])}{' ...' if len(missing) > 8 else ''}).", ""]
    lines += ["## D1-D6, Full: expected behaviour (check_episode)", "",
              "| fault | passed | fault took effect | detail |", "|---|---|---|---|"]
    for t in table:
        detail = []
        if "decisions_in_window" in t:
            detail.append(f"median decisions in window {_fmt(t['decisions_in_window'], 0)}, "
                          f"executed in window {t['executed_in_window']}")
        if "statuses" in t:
            detail.append("statuses " + ", ".join(t["statuses"]))
        if t.get("step_overload_after_fault_s") is not None:
            detail.append(f"c2 overload after the fault {_fmt(t['step_overload_after_fault_s'])}"
                          " s (median)")
        lines.append(f"| {t['scenario'].upper()} | {t['passed']}/{t['episodes']} | "
                     f"{t['fault_took_effect']}/{t['episodes']} | {'; '.join(detail)} |")
    lines += recovery_md(rec or {})
    lines += ["", "## D7: no safe destination, Full vs Threshold", "",
              "S1 = committed migrations whose observed U_dst after the move is >= 1; "
              "committed = all committed migrations (the denominator). Wilcoxon on Threshold - "
              "Full per level, zero pairs dropped: p exact = permutation distribution with "
              "mid-ranks, p normal = normal approximation used before 06/12. Holm over all 5 "
              "declared levels, a level with every pair tied counted as p = 1.", "",
              "| level | S1 Full | S1 Threshold | committed F / T | episodes unsafe F / T | "
              "seeds Full safer, tied | p exact | p normal | p (Holm, 5 levels) | M2 F / T (s) "
              "| peak U F / T |",
              "|---|---|---|---|---|---|---|---|---|---|---|"]
    for v in d7r.values():
        f, t = v["full"], v["threshold"]
        p = (v["test"] or {}).get("p_value")
        lines.append(
            f"| {v['level']:.2f} | {_fmt(f['s1_total'], 0)} | {_fmt(t['s1_total'], 0)} | "
            f"{f['committed']} / {t['committed']} | "
            f"{f['episodes_with_unsafe']} / {t['episodes_with_unsafe']} | "
            f"{v['seeds_full_safer']}, {v['seeds_tied']} of {v['pairs']} | "
            f"{_fmt(v['p_exact'], 4)} | {_fmt(p, 4)} | {_fmt(v['p_holm'], 4)} | "
            f"{_fmt(f['overload_time_median'])} / {_fmt(t['overload_time_median'])} | "
            f"{_fmt(f['peak_u_median'])} / {_fmt(t['peak_u_median'])} |")
    lines += ["", "## DA: fault ablations (descriptive)", "",
              "| ablation | fault | seed | executed in window (to c2) | c2 overload after "
              "fault (s), peak U | migration status, owner | Full on the same seed |",
              "|---|---|---|---|---|---|---|"]
    for a in da:
        ref = a.get("full_reference") or {}
        ref_text = (f"pass {ref.get('pass')}, in window {ref.get('executed_in_window')}, "
                    f"{ref.get('migration_status') or ''}") if ref else "–"
        lines.append(
            f"| {a['method']} | {a['fault']} | {a['seed']} | "
            f"{_fmt(a['executed_in_window'])} ({_fmt(a['executed_to_c2_in_window'])}) | "
            f"{_fmt(a['step_overload_after_fault_s'])}, {_fmt(a['step_peak_u_after_fault'])} | "
            f"{_fmt(a['migration_status'])}, {_fmt(a['owner_after'])} | {ref_text} |")
    lines += ["", "The twin's view at each in-window migration to c2 (frozen U, predicted "
              "U_dst, observed U_dst) is in fault_stats.json, to_step_decisions.", ""]
    return "\n".join(lines)


def main(argv: Sequence[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=(__doc__ or "").splitlines()[0])
    ap.add_argument("--episodes", type=Path, nargs="+", required=True)
    ap.add_argument("--plans", type=Path, nargs="*", default=[])
    ap.add_argument("--out", type=Path, required=True)
    args = ap.parse_args(argv)
    rows = read(args.episodes)
    missing = missing_from(args.plans, rows)
    table, d7r, da, rec = scenario_table(rows), d7(rows), ablations(rows), recovery(rows)
    args.out.mkdir(parents=True, exist_ok=True)
    (args.out / "fault_stats.json").write_text(json.dumps(
        {"d1_d6": table, "d7": d7r, "da": da, "gate_recovery": rec, "missing": missing},
        indent=2, sort_keys=True) + "\n", encoding="utf-8")
    (args.out / "report.md").write_text(report_md(table, d7r, da, missing, rec),
                                        encoding="utf-8")
    if d7r:
        plt.style.use(STYLE)
        plot_d7(d7r, args.out / "fig_D7_unsafe_by_level")
    print(f"{len(rows)} episodes, {len(missing)} missing -> {args.out}")
    return 1 if missing else 0


if __name__ == "__main__":
    raise SystemExit(main())
