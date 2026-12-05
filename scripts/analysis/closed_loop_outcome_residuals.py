#!/usr/bin/env python3
"""Outcome model error in the closed loop, by controller pair (v2 offline, declared 06/12).

post-migration-v2 was trained on c1<->c2 migrations only (model card); the 4C campaign moved
switches from c1 to c2, c3 and c4. For every COMMITTED decision of the pipeline methods with an
observed outcome (actual_post, mean of 5 Hard-Gate-valid snapshots >= 35 s after the commit)
this compares what the gate saw (predicted U_dst and its margin at that moment) with what
followed, per (source -> destination) pair:

  n, mean signed error (actual - predicted, > 0 = underprediction), RMSE, P95 underprediction,
  coverage (actual <= predicted + margin), false-safe (accepted and actual U_dst >= 1).

Heuristic baselines (Threshold, Forecast-only) have no outcome model and are left out.
Outcome windows another migration interrupted (v2 'confounded') are counted apart.

  python3 scripts/analysis/closed_loop_outcome_residuals.py \
      --runs data/experiment_runs/campaign_4c --out results/sensitivity/closed_loop_residuals
"""
from __future__ import annotations

import argparse
import json
import math
from collections.abc import Iterable, Mapping, Sequence
from pathlib import Path
from typing import Any

LIMIT = 1.0


def residual_rows(records: Iterable[Mapping[str, Any]], episode: str) -> list[dict[str, Any]]:
    out = []
    for r in records:
        sel = r.get("selected") or {}
        post = r.get("actual_post") or {}
        if r.get("status") != "COMMITTED" or sel.get("selector") == "heuristic":
            continue
        pred, actual = sel.get("predicted_dst_utilization"), post.get("u_dst")
        if not isinstance(pred, (int, float)) or not isinstance(actual, (int, float)):
            continue
        margin = sel.get("utilization_margin")
        out.append({"episode": episode, "method": r.get("method"),
                    "pair": f"{sel.get('source_controller')}->{sel.get('target_controller')}",
                    "predicted": float(pred), "actual": float(actual),
                    "margin": None if margin is None else float(margin),
                    "confounded": bool(post.get("confounded"))})
    return out


def summarize(rows: Sequence[Mapping[str, Any]]) -> dict[str, Any]:
    if not rows:
        return {"n": 0}
    err = [r["actual"] - r["predicted"] for r in rows]
    under = sorted(max(0.0, e) for e in err)
    with_m = [r for r in rows if r["margin"] is not None]
    return {"n": len(rows), "mean_signed_error": sum(err) / len(err),
            "rmse": math.sqrt(sum(e * e for e in err) / len(err)),
            "p95_under": under[max(0, math.ceil(0.95 * len(under)) - 1)],
            "max_under": under[-1],
            "coverage": (sum(r["actual"] <= r["predicted"] + r["margin"] for r in with_m)
                         / len(with_m)) if with_m else None,
            "actual_overload": sum(r["actual"] >= LIMIT for r in rows),
            "false_safe": sum(r["actual"] >= LIMIT for r in with_m
                              if r["predicted"] + r["margin"] <= LIMIT)}


def tables(rows: Sequence[Mapping[str, Any]]) -> dict[str, Any]:
    clean = [r for r in rows if not r["confounded"]]
    pairs = sorted({r["pair"] for r in clean})
    methods = sorted({str(r["method"]) for r in clean})
    return {"all": summarize(clean), "confounded": summarize([r for r in rows if r["confounded"]]),
            "by_pair": {p: summarize([r for r in clean if r["pair"] == p]) for p in pairs},
            "by_method_pair": {f"{m} {p}": summarize([r for r in clean if r["method"] == m
                                                       and r["pair"] == p])
                               for m in methods for p in pairs
                               if any(r["method"] == m and r["pair"] == p for r in clean)}}


def _f(x: Any) -> str:
    return "-" if x is None else (f"{x:.4f}" if isinstance(x, float) else str(x))


def report_md(res: Mapping[str, Any]) -> str:
    cols = ("n", "mean_signed_error", "rmse", "p95_under", "max_under", "coverage",
            "actual_overload", "false_safe")
    lines = ["# Outcome model in the closed loop, by controller pair", "",
             "Committed pipeline decisions with an observed outcome. Error = actual - "
             "predicted U_dst (> 0 = underprediction); coverage with the margin used at the "
             "decision. Trained pairs: c1->c2, c2->c1 only.", "",
             "| scope | " + " | ".join(cols) + " |", "|---|" + "---|" * len(cols)]
    lines.append("| all (clean) | " + " | ".join(_f(res["all"].get(c)) for c in cols) + " |")
    for p, s in res["by_pair"].items():
        lines.append(f"| {p} | " + " | ".join(_f(s.get(c)) for c in cols) + " |")
    lines += ["", "| method pair | " + " | ".join(cols) + " |", "|---|" + "---|" * len(cols)]
    for k, s in res["by_method_pair"].items():
        lines.append(f"| {k} | " + " | ".join(_f(s.get(c)) for c in cols) + " |")
    lines += ["", f"Confounded windows (left out): {res['confounded'].get('n', 0)}"]
    return "\n".join(lines) + "\n"


def main(argv: Sequence[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=(__doc__ or "").splitlines()[0])
    ap.add_argument("--runs", type=Path, nargs="+", required=True)
    ap.add_argument("--prefix", default="", help="episode ids starting with this")
    ap.add_argument("--out", type=Path, required=True)
    args = ap.parse_args(argv)
    rows: list[dict[str, Any]] = []
    for root in args.runs:
        for ep in sorted(p for p in root.glob(f"{args.prefix}*") if (p / "meta.json").is_file()):
            records = [json.loads(p.read_text(encoding="utf-8"))
                       for p in sorted(ep.glob("decisions/*/record.json"))]
            rows += residual_rows(records, ep.name)
    if not rows:
        raise SystemExit("no committed pipeline decision with an observed outcome")
    res = tables(rows)
    args.out.mkdir(parents=True, exist_ok=True)
    (args.out / "closed_loop_residuals.json").write_text(
        json.dumps({"rows": rows, **res}, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    md = report_md(res)
    (args.out / "closed_loop_residuals.md").write_text(md, encoding="utf-8")
    print(md)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
