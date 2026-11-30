#!/usr/bin/env python3
"""Scenario G, horizon part: forecast quality and margin for h = 1, 3, 5 steps (offline).

The features of a row do not depend on h, so the frozen forecast dataset is relabelled with
U(t+h) inside each continuity sequence (labels.attach_future_utilization; rows without an
observation h steps later are dropped). For every h, XGBoost is refit on train with the
hyperparameters selected for the deployed model (hyperparameter_search.json, no new
search), m_f is the global finite-sample q95 of |e| on validation (the deployed rule, one
value for all controllers; the deployed per-controller values are close to it), and test /
hot-switch are scored with the runtime forecast (OOD gate of the deployed feature ranges,
runtime ignore list). Reported: RMSE and its ratio to persistence, m_f, one-sided coverage,
and the alarm quality of [U_hat + m_f >= 1] or [U(t) >= 1]. Nothing deployed changes.

Note: the relabelled h = 3 has a few rows fewer than the deployed dataset (its sequences
were already cut 3 rows before their end) and is refit, so it is close to, not equal to,
forecast-models-v4; the h = 3 row is the reference the other two are read against.

    NDT_FORECAST_PROFILE=4c40s python3 scripts/analysis/horizon_sensitivity.py \
        --out results/sensitivity/horizon.json
"""
from __future__ import annotations

import argparse
import csv
import json
import sys
from collections.abc import Mapping, Sequence
from pathlib import Path
from typing import Any

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from src.twin.forecasting.labels import attach_future_utilization  # noqa: E402
from src.twin.forecasting.margin import finite_sample_quantile, overload_confusion  # noqa: E402

HORIZONS = (1, 3, 5)


def relabel(rows: Sequence[Mapping[str, Any]], h: int) -> list[dict[str, Any]]:
    """Rows with U(t+h) as future_utilization; rows without it are dropped."""
    out = attach_future_utilization([dict(r) for r in rows], horizon_steps=h)
    return [r for r in out if r["future_utilization"] is not None]


def rmse(y: np.ndarray, pred: np.ndarray) -> float:
    return float(np.sqrt(np.mean((y - pred) ** 2)))


def score(y: np.ndarray, pred: np.ndarray, current: np.ndarray, m_f: float,
          threshold: float = 1.0) -> dict[str, Any]:
    persistence = rmse(y, current)
    return {"samples": int(y.size), "rmse": rmse(y, pred), "rmse_persistence": persistence,
            "rmse_ratio": rmse(y, pred) / persistence if persistence > 0 else None,
            "coverage_one_sided": float(np.mean(y - pred <= m_f)),
            "runtime_rule": overload_confusion(y, np.maximum(pred + m_f, current), threshold)}


def report_md(rows: Sequence[Mapping[str, Any]]) -> str:
    lines = ["# Scenario G: forecast horizon h (offline, runtime forecast with the OOD gate)",
             "", "RMSE ratio = model / persistence (< 1 = better than persistence). Rule: "
             "[U_hat + m_f >= 1] or [U(t) >= 1]; FA false alarm rate, MO missed overload rate.",
             "", "| h (s) | m_f | test RMSE ratio | test cov. | test FA | test MO | "
             "hot-switch RMSE ratio | hot-switch cov. | hot-switch MO |",
             "|---|---|---|---|---|---|---|---|---|"]
    for r in rows:
        t, u = r["test"], r["unseen"]
        lines.append(
            f"| {r['h']} | {r['m_f']:.3f} | {t['rmse_ratio']:.3f} | "
            f"{t['coverage_one_sided']:.3f} | {t['runtime_rule']['false_alarm_rate']:.3f} | "
            f"{t['runtime_rule']['missed_overload_rate']:.3f} | {u['rmse_ratio']:.3f} | "
            f"{u['coverage_one_sided']:.3f} | {u['runtime_rule']['missed_overload_rate']:.3f} |")
    return "\n".join(lines) + "\n"


def main(argv: Sequence[str] | None = None) -> int:
    import yaml

    from scripts.analysis.margin_coverage_report import out_of_range
    from scripts.experiments.compute_forecast_margin import time_ordered
    from src.twin.forecasting.baselines import persistence_predict
    from src.twin.forecasting.linear_model import records_to_matrix
    from src.twin.forecasting.ood import FeatureRanges, gate_mask
    from src.twin.forecasting.splitter import split_records
    from src.twin.forecasting.tree_models import fit_xgboost
    from src.twin.forecasting.versions import (
        MODEL_VERSION,
        MODELS_ROOT,
        PROCESSED_ROOT,
        dataset_version,
    )

    ap = argparse.ArgumentParser(description=(__doc__ or "").splitlines()[0])
    ap.add_argument("--model-version", default=MODEL_VERSION)
    ap.add_argument("--runtime-config", type=Path,
                    default=ROOT / "configs/forecasting/runtime_4c40s.yaml")
    ap.add_argument("--n-jobs", type=int, default=2,
                    help="XGBoost threads; keep low if anything else runs on the VM")
    ap.add_argument("--out", type=Path, required=True)
    args = ap.parse_args(argv)
    model_dir = MODELS_ROOT / args.model_version
    names = list(json.loads((model_dir / "feature_schema.json").read_text())["feature_names"])
    search = json.loads((model_dir / "hyperparameter_search.json").read_text())["xgboost"]
    fixed = {**search["fixed"], "n_jobs": args.n_jobs}
    grid = {k: [v] for k, v in search["selected"].items()}   # the selected point only
    ranges = FeatureRanges.from_dict(
        json.loads((model_dir / "feature_ranges.json").read_text(encoding="utf-8")), names)
    ignore = [str(n) for n in yaml.safe_load(args.runtime_config.read_text(encoding="utf-8"))
              .get("ood_ignore_features") or ()]
    dataset = PROCESSED_ROOT / dataset_version() / "forecast_dataset.csv"
    with dataset.open(encoding="utf-8", newline="") as handle:
        base = [dict(row) for row in csv.DictReader(handle)]
    rows_out = []
    for h in HORIZONS:
        splits = split_records(relabel(base, h))
        model, _ = fit_xgboost(list(splits["train"]), list(splits["validation"]), names,
                               grid=grid, fixed=fixed)
        scored: dict[str, Any] = {}
        m_f = 0.0
        for name in ("validation", "test", "unseen"):
            rows = time_ordered(list(splits[name]))
            y = np.asarray([float(r["future_utilization"]) for r in rows])
            current = np.asarray(persistence_predict(rows), dtype=float)
            flags = out_of_range(ranges, records_to_matrix(rows, list(ranges.feature_names)),
                                 ignore)
            gate = gate_mask(flags, [str(r["sequence_id"]) for r in rows],
                             ranges.consecutive_steps)
            pred = np.where(gate, current, model.predict(rows))
            if name == "validation":
                m_f = finite_sample_quantile(np.abs(y - pred), 0.95)
            scored[name] = score(y, pred, current, m_f)
        rows_out.append({"h": h, "m_f": m_f, **scored})
        print(f"h={h}: m_f {m_f:.4f}, test RMSE ratio {scored['test']['rmse_ratio']:.3f}")
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps({"model_version": args.model_version, "params": grid,
                                    "rows": rows_out}, indent=2, sort_keys=True) + "\n",
                        encoding="utf-8")
    md = args.out.with_suffix(".md")
    md.write_text(report_md(rows_out), encoding="utf-8")
    print(md.read_text(encoding="utf-8"))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
