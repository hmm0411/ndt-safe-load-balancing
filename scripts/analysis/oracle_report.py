#!/usr/bin/env python3
"""Oracle F: sampled regret of Full's ranking (src/experiments/final_evaluation/oracle.py).

    python3 scripts/analysis/oracle_report.py --episodes results/campaign/episodes_F.csv \
        --plan results/campaign/plan_F.csv --out results/campaign/F

Outcomes, lower is better: observed imbalance i, destination U and source U after the one
migration (actual_post), and the episode's M2 overload time. Descriptive only (3 seeds per
workload). Exit 1 when an episode of the plan is missing.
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

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from src.experiments.final_evaluation.oracle import regret  # noqa: E402

OUTCOMES = {"oracle_actual_i": "imbalance i after", "oracle_actual_u_dst": "U_dst after",
            "oracle_actual_u_src": "U_src after", "overload_time_s": "M2 overload time (s)"}


def read(path: Path) -> list[dict[str, str]]:
    with path.open(newline="", encoding="utf-8") as handle:
        return list(csv.DictReader(handle))


def _fmt(value: Any) -> str:
    return "–" if value is None else f"{value:.3f}".rstrip("0").rstrip(".")


def summarize(rows: Sequence[Mapping[str, Any]]) -> dict[str, Any]:
    out: dict[str, Any] = {"statuses": {}, "outcomes": {}}
    for r in rows:
        key = f"{r['method']}:{r.get('oracle_status') or 'none'}"
        out["statuses"][key] = out["statuses"].get(key, 0) + 1
    for col in OUTCOMES:
        cells = regret(rows, col)
        known = [c["regret"] for c in cells if c["regret"] is not None]
        out["outcomes"][col] = {
            "cells": cells,
            "median_regret": statistics.median(known) if known else None,
            "max_regret": max(known) if known else None,
            "rank1_best": sum(c["best_rank"] == 1 for c in cells if c["regret"] is not None),
            "cells_with_regret": len(known),
        }
    return out


def report_md(result: Mapping[str, Any], missing: Sequence[str]) -> str:
    lines = ["# Scenario F: sampled regret of the ranking (oracle, one shot)", ""]
    if missing:
        lines += [f"**Incomplete: {len(missing)} planned episodes missing.**", ""]
    lines += ["Regret = outcome of rank 1 (Full's choice) - best outcome over the ranks that "
              "migrated, same workload and seed; 0 = Full's choice was the best sampled.", "",
              "| outcome | cells | rank 1 best | median regret | max regret |",
              "|---|---|---|---|---|"]
    for col, label in OUTCOMES.items():
        o = result["outcomes"][col]
        lines.append(f"| {label} | {o['cells_with_regret']} | {o['rank1_best']} | "
                     f"{_fmt(o['median_regret'])} | {_fmt(o['max_regret'])} |")
    lines += ["", "## Per workload and seed (imbalance i after)", "",
              "| workload | seed | rank 1 | rank 2 | rank 3 | rank 4 | rank 5 | best | regret |",
              "|---|---|---|---|---|---|---|---|---|"]
    for c in result["outcomes"]["oracle_actual_i"]["cells"]:
        values = [_fmt(c["values"].get(str(k))) for k in range(1, 6)]
        lines.append(f"| {c['workload']} | {c['seed']} | {' | '.join(values)} | "
                     f"{c['best_rank'] or '–'} | {_fmt(c['regret'])} |")
    lines += ["", "Statuses of the one shot: " + ", ".join(
        f"{k} {v}" for k, v in sorted(result["statuses"].items())), "",
        "Limit: the ranks of one cell are separate runs; part of a difference is run-to-run "
        "noise, not the choice.", ""]
    return "\n".join(lines)


def main(argv: Sequence[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=(__doc__ or "").splitlines()[0])
    ap.add_argument("--episodes", type=Path, required=True)
    ap.add_argument("--plan", type=Path)
    ap.add_argument("--out", type=Path, required=True)
    args = ap.parse_args(argv)
    rows = [r for r in read(args.episodes) if str(r["method"]).startswith("full_rank")]
    if not rows:
        raise SystemExit(f"{args.episodes}: no oracle episode")
    done = {r["episode_id"] for r in rows}
    missing = [r["episode_id"] for r in read(args.plan)] if args.plan else []
    missing = [e for e in missing if e not in done]
    result = summarize(rows)
    args.out.mkdir(parents=True, exist_ok=True)
    (args.out / "oracle_stats.json").write_text(
        json.dumps({**result, "missing": missing}, indent=2, sort_keys=True) + "\n",
        encoding="utf-8")
    (args.out / "report.md").write_text(report_md(result, missing), encoding="utf-8")
    print(f"{len(rows)} oracle episodes, {len(missing)} missing -> {args.out}")
    return 1 if missing else 0


if __name__ == "__main__":
    raise SystemExit(main())
