#!/usr/bin/env python3
"""Scenario G, margin part: sensitivity of the forecast margin m_f to its level alpha.

For every alpha, m_f is recomputed on validation exactly as the deployed one (finite-sample
quantile of |e| per controller, error_margins), next to the one-sided variant (quantile of
e = U - U_hat), and evaluated on test and hot-switch with the runtime forecast (OOD gate on,
margin_coverage_report). Reported per alpha and kind: margin, one-sided coverage, and the
alarm quality of the runtime risk rule [U_hat + m_f >= 1] or [U(t) >= 1]: false alarm and
missed overload. Nothing is refit and nothing deployed changes: the campaign ran with the
deployed m_f (alpha 0.05, |e|), which the alpha = 0.05 row must reproduce.

    NDT_FORECAST_PROFILE=4c40s python3 scripts/analysis/margin_sensitivity.py \
        --out results/sensitivity/margin_alpha.json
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

from src.twin.forecasting.margin import (  # noqa: E402
    finite_sample_quantile,
    margin_for,
    overload_confusion,
)

ALPHAS = (0.01, 0.05, 0.10, 0.20)
KINDS = ("abs", "one_sided")   # abs = the deployed rule; one_sided = quantile of U - U_hat


def margins_at(e: np.ndarray, controllers: Sequence[str], alpha: float,
               kind: str) -> dict[str, Any]:
    """error_margins-like {global, controllers} at level 1 - alpha."""
    if kind not in KINDS:
        raise ValueError(f"kind must be one of {KINDS}")
    v = np.abs(e) if kind == "abs" else e
    ids = np.asarray([str(c) for c in controllers])
    level = 1.0 - alpha
    return {"global": finite_sample_quantile(v, level),
            "controllers": {c: finite_sample_quantile(v[ids == c], level)
                            for c in sorted(set(ids.tolist()))}}


def evaluate(y: np.ndarray, pred: np.ndarray, current: np.ndarray,
             controllers: Sequence[str], margins: Mapping[str, Any],
             threshold: float = 1.0) -> dict[str, Any]:
    m = np.asarray([margin_for(dict(margins), str(c)) for c in controllers])
    upper = pred + m
    runtime_alarm = np.maximum(upper, current)   # forecast only adds alarms (CLAUDE.md 6)
    return {"samples": int(y.size), "margin_mean": float(np.mean(m)),
            "coverage_one_sided": float(np.mean(y - pred <= m)) if y.size else None,
            "forecast_rule": overload_confusion(y, upper, threshold),
            "runtime_rule": overload_confusion(y, runtime_alarm, threshold)}


def sensitivity(splits: Mapping[str, Mapping[str, Any]],
                alphas: Sequence[float] = ALPHAS) -> list[dict[str, Any]]:
    """``splits``: validation / test / unseen -> {y, pred, current, controllers}."""
    val = splits["validation"]
    e = np.asarray(val["y"]) - np.asarray(val["pred"])
    out = []
    for alpha in alphas:
        for kind in KINDS:
            margins = margins_at(e, val["controllers"], alpha, kind)
            row: dict[str, Any] = {"alpha": alpha, "kind": kind, "margins": margins}
            for name, s in splits.items():
                row[name] = evaluate(np.asarray(s["y"]), np.asarray(s["pred"]),
                                     np.asarray(s["current"]), s["controllers"], margins)
            out.append(row)
    return out


def report_md(rows: Sequence[Mapping[str, Any]], deployed: Mapping[str, Any]) -> str:
    lines = ["# Scenario G: sensitivity of m_f to alpha (runtime forecast, OOD gate on)", "",
             f"Deployed: alpha 0.05, |e|, global m_f {deployed['global']:.4f}. Rule: "
             "[U_hat + m_f >= 1] or [U(t) >= 1]; FA = false alarm rate, MO = missed overload "
             "rate.", "",
             "| alpha | kind | m_f mean | test cov. | test FA | test MO | hot-switch cov. | "
             "hot-switch FA | hot-switch MO |", "|---|---|---|---|---|---|---|---|---|"]
    for r in rows:
        t, u = r["test"], r["unseen"]
        lines.append(
            f"| {r['alpha']:.2f} | {r['kind']} | {t['margin_mean']:.3f} | "
            f"{t['coverage_one_sided']:.3f} | {t['runtime_rule']['false_alarm_rate']:.3f} | "
            f"{t['runtime_rule']['missed_overload_rate']:.3f} | "
            f"{u['coverage_one_sided']:.3f} | {u['runtime_rule']['false_alarm_rate']:.3f} | "
            f"{u['runtime_rule']['missed_overload_rate']:.3f} |")
    return "\n".join(lines) + "\n"


def main(argv: Sequence[str] | None = None) -> int:
    import yaml

    from scripts.analysis.margin_coverage_report import out_of_range
    from scripts.experiments.compute_forecast_margin import load_predictor, time_ordered
    from src.twin.forecasting.baselines import persistence_predict
    from src.twin.forecasting.linear_model import records_to_matrix
    from src.twin.forecasting.ood import FeatureRanges, gate_mask
    from src.twin.forecasting.splitter import split_records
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
    ap.add_argument("--out", type=Path, required=True)
    args = ap.parse_args(argv)
    model_dir = MODELS_ROOT / args.model_version
    deployed = json.loads((model_dir / "error_margin.json").read_text(encoding="utf-8"))
    names = list(json.loads((model_dir / "feature_schema.json").read_text())["feature_names"])
    predict = load_predictor(model_dir, str(deployed["model_name"]), names)
    ranges = FeatureRanges.from_dict(
        json.loads((model_dir / "feature_ranges.json").read_text(encoding="utf-8")), names)
    ignore = [str(n) for n in yaml.safe_load(args.runtime_config.read_text(encoding="utf-8"))
              .get("ood_ignore_features") or ()]
    dataset = PROCESSED_ROOT / dataset_version() / "forecast_dataset.csv"
    with dataset.open(encoding="utf-8", newline="") as handle:
        records = split_records([dict(row) for row in csv.DictReader(handle)])
    splits: dict[str, dict[str, Any]] = {}
    for name in ("validation", "test", "unseen"):
        rows = time_ordered(list(records[name]))
        model = np.asarray(predict(rows), dtype=float)
        current = np.asarray(persistence_predict(rows), dtype=float)
        flags = out_of_range(ranges, records_to_matrix(rows, list(ranges.feature_names)),
                             ignore)
        gate = gate_mask(flags, [str(r["sequence_id"]) for r in rows], ranges.consecutive_steps)
        splits[name] = {"y": np.asarray([float(r["future_utilization"]) for r in rows]),
                        "pred": np.where(gate, current, model), "current": current,
                        "controllers": [str(r["controller_id"]) for r in rows]}
    rows_out = sensitivity(splits)
    check = next(r for r in rows_out if r["alpha"] == 0.05 and r["kind"] == "abs")
    reproduced = abs(check["margins"]["global"] - float(deployed["global"])) < 1e-9
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps({"model_version": args.model_version,
                                    "deployed_m_f_global": deployed["global"],
                                    "deployed_reproduced": reproduced, "rows": rows_out},
                                   indent=2, sort_keys=True) + "\n", encoding="utf-8")
    md = args.out.with_suffix(".md")
    md.write_text(report_md(rows_out, deployed), encoding="utf-8")
    print(md.read_text(encoding="utf-8"))
    print(f"deployed m_f reproduced at alpha 0.05: {reproduced}; wrote {args.out}")
    return 0 if reproduced else 1


if __name__ == "__main__":
    raise SystemExit(main())
