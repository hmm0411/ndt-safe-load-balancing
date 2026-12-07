#!/usr/bin/env python3
"""M2 with the real time between snapshots, and bounds where telemetry is missing (07/12).

Review #3 (4.3) and #4 (3.1): M2 (metrics.overload_time) adds dt = 1 s per overloaded
snapshot. This recomputes it with the measured interval to the next usable snapshot:

  d          = median interval between usable snapshots of the episode
  dt_i       = min(t_{i+1} - t_i, 1.5 d)      (the last snapshot gets d)
  unobserved = sum of max(0, t_{i+1} - t_i - 1.5 d)   (gaps: skipped or missing snapshots)
  M2_dt      = sum of dt_i over snapshots with max_c U_c >= 1      (lower bound)
  M2_upper   = M2_dt + unobserved                                   (every gap overloaded)

and repeats the main test of plan B (Full vs each baseline, exact Wilcoxon, Holm) on M2_dt,
to show whether the conclusion depends on the 1 s convention. Descriptive; nothing frozen is
changed. Window and usable snapshots exactly as campaign.utilization_samples (after the 30 s
warm-up, a snapshot without every controller's rate is skipped, never read as 0).

  python3 scripts/analysis/m2_dt_audit.py --runs data/experiment_runs/campaign_4c \
      --prefix B- D- DA- V- --out results/sensitivity/m2_dt_audit
"""
from __future__ import annotations

import argparse
import json
import statistics
import sys
from collections.abc import Mapping, Sequence
from pathlib import Path
from typing import Any

import yaml

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from src.experiments.final_evaluation import campaign as cp  # noqa: E402
from src.experiments.final_evaluation.metrics import overload_time  # noqa: E402
from src.experiments.final_evaluation.stats import exact_signed_rank_p, holm  # noqa: E402

GAP_FACTOR = 1.5
B_BASELINES = ("static", "threshold", "forecast_only", "ndt_no_feedback")


def m2_dt(samples: Sequence[tuple[float, Mapping[str, float]]],
          limit: float = 1.0) -> dict[str, float]:
    """M2 by the 1 s convention and by the measured interval, with the unobserved time."""
    if not samples:
        raise ValueError("no usable snapshot")
    times = [t for t, _ in samples]
    gaps = [b - a for a, b in zip(times, times[1:])]
    d = statistics.median(gaps) if gaps else 1.0
    cap = GAP_FACTOR * d
    dts = [min(g, cap) for g in gaps] + [d]
    unobserved = sum(max(0.0, g - cap) for g in gaps)
    over = [max(u.values()) >= limit for _, u in samples]
    m2 = sum(dt for dt, o in zip(dts, over) if o)
    return {"m2_count_s": overload_time(samples, 1.0, limit), "m2_dt_s": m2,
            "m2_upper_s": m2 + unobserved, "observed_s": sum(dts),
            "unobserved_s": unobserved, "median_interval_s": d, "snapshots": float(len(samples))}


def episode(run: Path, capacity: Mapping[str, float], warmup_s: float) -> dict[str, Any]:
    meta = json.loads((run / "meta.json").read_text(encoding="utf-8"))
    start = cp._time(meta["workload_started_at"])
    samples, skipped = cp.utilization_samples(cp.read_jsonl(run / "snapshots.jsonl"),
                                              capacity, start, warmup_s)
    return {"episode_id": meta["episode_id"], "method": meta["method"],
            "workload": meta["workload"], "seed": int(meta["seed"]), "skipped": skipped,
            **m2_dt(samples)}


def b_test(rows: Sequence[Mapping[str, Any]], metric: str, plan: str = "B") -> dict[str, Any]:
    """Full vs each baseline of ``plan`` (B: 4C40S, B2: 2C20S) on ``metric``: exact Wilcoxon
    over (workload, seed), Holm over the baselines."""
    table = {(r["method"], r["workload"], r["seed"]): float(r[metric]) for r in rows
             if str(r["episode_id"]).startswith(plan + "-")}
    out: dict[str, Any] = {}
    for base in [b for b in B_BASELINES if any(k[0] == b for k in table)]:
        diffs = [table[(base, w, s)] - table[("full", w, s)]
                 for (m, w, s) in table if m == "full" and (base, w, s) in table]
        out[base] = {"pairs": len(diffs), "won": sum(d > 0 for d in diffs),
                     "tied": sum(d == 0 for d in diffs), "lost": sum(d < 0 for d in diffs),
                     "p_exact": exact_signed_rank_p(diffs)}
    adjusted = holm({b: v["p_exact"] for b, v in out.items()})
    for b in out:
        out[b]["p_holm"] = adjusted[b]
    return out


def summarize(rows: Sequence[Mapping[str, Any]]) -> dict[str, Any]:
    groups: dict[str, dict[str, Any]] = {}
    for key in sorted({(r["episode_id"].split("-")[0], r["method"], r["workload"]) for r in rows}):
        mine = [r for r in rows if (r["episode_id"].split("-")[0], r["method"],
                                    r["workload"]) == key]
        diff = [abs(r["m2_dt_s"] - r["m2_count_s"]) for r in mine]
        groups[" ".join(key)] = {
            "episodes": len(mine),
            "m2_count_median": statistics.median(r["m2_count_s"] for r in mine),
            "m2_dt_median": statistics.median(r["m2_dt_s"] for r in mine),
            "m2_upper_median": statistics.median(r["m2_upper_s"] for r in mine),
            "observed_median": statistics.median(r["observed_s"] for r in mine),
            "unobserved_max": max(r["unobserved_s"] for r in mine),
            "abs_diff_max": max(diff)}
    return groups


def report_md(groups: Mapping[str, Mapping[str, Any]],
              tests: Mapping[str, Mapping[str, Any]]) -> str:
    lines = ["# M2 with the measured interval between snapshots", "",
             "M2 count = 1 s per overloaded snapshot (as reported); M2 dt = measured interval "
             f"(capped at {GAP_FACTOR} x the episode's median interval); upper = M2 dt + "
             "unobserved time (gaps counted as overloaded). Medians over episodes.", "",
             "| plan method workload | episodes | M2 count | M2 dt | M2 upper | observed (s) | "
             "max unobserved (s) | max abs(dt - count) |", "|---|---|---|---|---|---|---|---|"]
    for k, g in groups.items():
        lines.append(f"| {k} | {g['episodes']} | {g['m2_count_median']:.1f} | "
                     f"{g['m2_dt_median']:.1f} | {g['m2_upper_median']:.1f} | "
                     f"{g['observed_median']:.1f} | {g['unobserved_max']:.1f} | "
                     f"{g['abs_diff_max']:.2f} |")
    lines += ["", "Main test of plans B / B2 (Full vs baseline, exact Wilcoxon, Holm over the "
              "plan's baselines):", "",
              "| plan metric | baseline | pairs | won/tied/lost | p exact | p Holm |",
              "|---|---|---|---|---|---|"]
    for metric, res in tests.items():
        for b, v in res.items():
            p = v["p_exact"]
            ph = v["p_holm"]
            lines.append(f"| {metric} | {b} | {v['pairs']} | {v['won']}/{v['tied']}/{v['lost']}"
                         f" | {'-' if p is None else f'{p:.2g}'} | "
                         f"{'-' if ph is None else f'{ph:.2g}'} |")
    return "\n".join(lines) + "\n"


def main(argv: Sequence[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=(__doc__ or "").splitlines()[0])
    ap.add_argument("--runs", type=Path, required=True)
    ap.add_argument("--prefix", nargs="+", required=True)
    ap.add_argument("--config", type=Path, default=ROOT / "configs/experiments/campaign_4c_v1.yaml")
    ap.add_argument("--out", type=Path, required=True)
    args = ap.parse_args(argv)
    cfg = yaml.safe_load(args.config.read_text(encoding="utf-8"))
    capacity = {str(k): float(v["c_safe_pps"]) for k, v in json.loads(
        (ROOT / str(cfg["capacity"])).read_text(encoding="utf-8"))["controllers"].items()}
    rows, problems = [], []
    for prefix in args.prefix:
        for meta in sorted(args.runs.glob(f"{prefix}*/meta.json")):
            try:
                rows.append(episode(meta.parent, capacity, float(cfg["warmup_s"])))
            except (OSError, ValueError, KeyError) as exc:
                problems.append(f"{meta.parent.name}: {exc}")
    if not rows:
        raise SystemExit("no episode")
    groups = summarize(rows)
    tests = {f"{plan} {m}": b_test(rows, m, plan) for plan in ("B", "B2")
             if any(r["episode_id"].startswith(plan + "-") for r in rows)
             for m in ("m2_count_s", "m2_dt_s")}
    args.out.mkdir(parents=True, exist_ok=True)
    (args.out / "m2_dt_audit.json").write_text(json.dumps(
        {"episodes": rows, "groups": groups, "b_test": tests, "problems": problems},
        indent=2, sort_keys=True) + "\n", encoding="utf-8")
    md = report_md(groups, tests)
    (args.out / "m2_dt_audit.md").write_text(md, encoding="utf-8")
    print(md)
    for p in problems:
        print("!! " + p)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
