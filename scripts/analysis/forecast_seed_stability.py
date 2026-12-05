#!/usr/bin/env python3
"""Seed stability of the forecast models: refit the SELECTED Random Forest and XGBoost of a
frozen model version with several random_state values; nothing is reselected or saved.

  NDT_FORECAST_PROFILE=4c40s python3 scripts/analysis/forecast_seed_stability.py \
      --out results/sensitivity/forecast_seed_stability_4c.json

Declared 05/12 (docs/evaluation-protocol-v1.md) before running; descriptive. Same dataset,
run-level split and hyperparameters as training (configs/forecasting/models.yaml + the
version's training_manifest.json); only random_state changes. The first seed (42) is the
deployed one, so its row must reproduce the frozen test RMSE (checked, reported).
RMSE ratio = model / persistence on the same rows (< 1 = better than persistence).
"""
from __future__ import annotations

import argparse
import csv
import json
import math
import sys
from collections.abc import Callable, Mapping, Sequence
from pathlib import Path
from typing import Any

import numpy as np
import yaml

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from src.twin.forecasting.baselines import persistence_predict  # noqa: E402
from src.twin.forecasting.evaluator import evaluate_by_workload  # noqa: E402
from src.twin.forecasting.metrics import evaluate_regression  # noqa: E402
from src.twin.forecasting.splitter import split_records  # noqa: E402
from src.twin.forecasting.tree_models import (  # noqa: E402
    TreeForecastModel,
    fit_random_forest,
    fit_xgboost,
)
from src.twin.forecasting.versions import MODEL_VERSION, dataset_version  # noqa: E402

SEEDS = (42, 1, 2, 3, 4)
EVAL_SPLITS = ("validation", "test", "unseen")


def _rmse(records: list[dict[str, Any]], pred: np.ndarray) -> float:
    y = np.asarray([float(r["future_utilization"]) for r in records], dtype=float)
    return float(evaluate_regression(y, pred)["rmse"])


def evaluate(model_pred: Callable[[list[dict[str, Any]]], np.ndarray],
             splits: Mapping[str, list[dict[str, Any]]]) -> dict[str, Any]:
    """RMSE and the ratio to persistence per split, and per workload on test."""
    out: dict[str, Any] = {}
    for name in EVAL_SPLITS:
        rows = splits.get(name) or []
        if not rows:
            continue
        pred, base = model_pred(rows), persistence_predict(rows)
        rmse, prmse = _rmse(rows, pred), _rmse(rows, base)
        out[name] = {"rmse": rmse, "ratio": rmse / prmse if prmse > 0 else None}
    test = splits.get("test") or []
    if test:
        mw = evaluate_by_workload(test, model_pred(test))
        pw = evaluate_by_workload(test, persistence_predict(test))
        out["test_by_workload"] = {w: mw[w]["rmse"] / pw[w]["rmse"] if pw[w]["rmse"] > 0 else None
                                   for w in sorted(mw)}
    return out


def spread(values: Sequence[float | None]) -> dict[str, float | None]:
    xs = [v for v in values if v is not None and math.isfinite(v)]
    if not xs:
        return {"min": None, "max": None, "range": None, "mean": None, "sd": None}
    mean = sum(xs) / len(xs)
    sd = math.sqrt(sum((x - mean) ** 2 for x in xs) / (len(xs) - 1)) if len(xs) > 1 else 0.0
    return {"min": min(xs), "max": max(xs), "range": max(xs) - min(xs), "mean": mean, "sd": sd}


def summarize(per_seed: Mapping[str, Sequence[Mapping[str, Any]]]) -> dict[str, Any]:
    """Spread across seeds of every ratio, and how often RF beats XGBoost on test."""
    out: dict[str, Any] = {}
    for model, rows in per_seed.items():
        item: dict[str, Any] = {s: spread([r["metrics"].get(s, {}).get("ratio") for r in rows])
                                for s in EVAL_SPLITS}
        workloads = sorted({w for r in rows for w in r["metrics"].get("test_by_workload", {})})
        item["test_by_workload"] = {w: spread([r["metrics"]["test_by_workload"].get(w)
                                               for r in rows]) for w in workloads}
        out[model] = item
    rf, xgb = per_seed.get("random_forest", []), per_seed.get("xgboost", [])
    pairs = [(a["metrics"]["test"]["rmse"], b["metrics"]["test"]["rmse"])
             for a, b in zip(rf, xgb, strict=False) if "test" in a["metrics"]]
    out["rf_better_on_test"] = f"{sum(a < b for a, b in pairs)}/{len(pairs)}"
    return out


def report_md(meta: Mapping[str, Any], per_seed: Mapping[str, Sequence[Mapping[str, Any]]],
              summary: Mapping[str, Any]) -> str:
    lines = ["# Forecast models: stability across random_state", "",
             f"Model version {meta['model_version']}, dataset {meta['dataset_version']}, seeds "
             f"{', '.join(map(str, meta['seeds']))} (42 = deployed). Only random_state changes; "
             "RMSE ratio = model / persistence.", "",
             "Reproduction of the frozen test RMSE with seed 42: "
             + ", ".join(f"{m} {'yes' if v['ok'] else 'NO'} ({v['refit']:.5f} vs {v['frozen']:.5f})"
                         for m, v in meta["reproduction"].items()), "",
             "| model | seed | validation ratio | test ratio | hot-switch (unseen) ratio | "
             "test RMSE |", "|---|---|---|---|---|---|"]
    for model, rows in per_seed.items():
        for r in rows:
            m = r["metrics"]
            lines.append(f"| {model} | {r['seed']} | {m['validation']['ratio']:.4f} | "
                         f"{m['test']['ratio']:.4f} | "
                         f"{m['unseen']['ratio']:.4f} | {m['test']['rmse']:.5f} |"
                         if "unseen" in m else
                         f"| {model} | {r['seed']} | {m['validation']['ratio']:.4f} | "
                         f"{m['test']['ratio']:.4f} | – | {m['test']['rmse']:.5f} |")
    lines += ["", "Spread across seeds of the test ratio per workload (min - max, range):", "",
              "| model | workload | min | max | range |", "|---|---|---|---|---|"]
    for model in per_seed:
        for split in EVAL_SPLITS:
            s = summary[model][split]
            if s["min"] is not None:
                lines.append(f"| {model} | {split} (all) | {s['min']:.4f} | {s['max']:.4f} | "
                             f"{s['range']:.4f} |")
        for w, s in summary[model]["test_by_workload"].items():
            if s["min"] is not None:
                lines.append(f"| {model} | test {w} | {s['min']:.4f} | {s['max']:.4f} | "
                             f"{s['range']:.4f} |")
    lines += ["", f"Random Forest has the lower test RMSE in {summary['rf_better_on_test']} seeds."]
    return "\n".join(lines) + "\n"


def main(argv: Sequence[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=(__doc__ or "").splitlines()[0])
    ap.add_argument("--model-version", default=MODEL_VERSION)
    ap.add_argument("--config", type=Path, default=ROOT / "configs/forecasting/models.yaml")
    ap.add_argument("--data-root", type=Path, default=ROOT / "data/forecasting/processed")
    ap.add_argument("--models-root", type=Path, default=ROOT / "data/models/forecasting")
    ap.add_argument("--seeds", type=int, nargs="+", default=list(SEEDS))
    ap.add_argument("--out", type=Path, required=True)
    args = ap.parse_args(argv)

    data_dir = args.data_root / dataset_version()
    with (data_dir / "forecast_dataset.csv").open(encoding="utf-8", newline="") as handle:
        records = [dict(r) for r in csv.DictReader(handle)]
    features = list(json.loads((data_dir / "forecast_dataset_manifest.json")
                               .read_text(encoding="utf-8"))["feature_names"])
    model_dir = args.models_root / args.model_version
    manifest = json.loads((model_dir / "training_manifest.json").read_text(encoding="utf-8"))
    frozen = json.loads((model_dir / "test_metrics.json").read_text(encoding="utf-8"))
    cfg = yaml.safe_load(args.config.read_text(encoding="utf-8"))
    splits = split_records(records)

    per_seed: dict[str, list[dict[str, Any]]] = {"random_forest": [], "xgboost": []}
    for seed in args.seeds:
        fits: dict[str, TreeForecastModel] = {}
        rf_params = dict(manifest["random_forest_params"])
        fits["random_forest"], _ = fit_random_forest(
            splits["train"], splits["validation"], features,
            grid={k: (v,) for k, v in rf_params.items()},
            fixed={**cfg["random_forest"]["fixed"], "random_state": seed})
        fits["xgboost"], _ = fit_xgboost(
            splits["train"], splits["validation"], features,
            grid={k: (v,) for k, v in manifest["xgboost_params"].items()},
            fixed={**cfg["xgboost"]["fixed"], "random_state": seed})
        for name, model in fits.items():
            per_seed[name].append({"seed": seed, "params": model.params,
                                   "best_iteration": model.extra.get("best_iteration"),
                                   "metrics": evaluate(model.predict, splits)})
        print(f"seed {seed}: " + ", ".join(
            f"{n} test ratio {per_seed[n][-1]['metrics']['test']['ratio']:.4f}" for n in fits))

    reproduction = {}
    for name, rows in per_seed.items():
        first = next((r for r in rows if r["seed"] == 42), None)
        if first is not None and name in frozen:
            refit, ref = first["metrics"]["test"]["rmse"], float(frozen[name]["rmse"])
            reproduction[name] = {"refit": refit, "frozen": ref,
                                  "ok": abs(refit - ref) <= 1e-6 * max(1.0, ref)}
    summary = summarize(per_seed)
    meta = {"model_version": args.model_version, "dataset_version": dataset_version(),
            "seeds": list(args.seeds), "reproduction": reproduction,
            "rows": {k: len(v) for k, v in splits.items()}}
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps({"meta": meta, "per_seed": per_seed, "summary": summary},
                                   indent=2, sort_keys=True) + "\n", encoding="utf-8")
    args.out.with_suffix(".md").write_text(report_md(meta, per_seed, summary), encoding="utf-8")
    print(f"-> {args.out}")
    return 0 if all(v["ok"] for v in reproduction.values()) else 1


if __name__ == "__main__":
    raise SystemExit(main())
