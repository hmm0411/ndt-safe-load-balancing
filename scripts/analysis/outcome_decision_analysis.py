#!/usr/bin/env python3
"""Outcome models at the Safety Gate boundary (v2 offline analysis, declared 06/12).

Review #2 (section 2.3-2.5): RMSE alone does not say how a model behaves where the gate
decides. On the frozen post-migration-v2 data (750 committed attempts, split r01-r03 /
r04 / r05) this compares, for u_dst_post only (the target the gate checks):

  analytical, Best Direct (deployed), Best Hybrid, and H4 = A + beta (H - A), beta in
  BETAS chosen on VALIDATION by the narrowest one-sided margin (ties: smaller beta).

Each model gets its own margin by the deployed rule (split conformal, one-sided, element
ceil((n+1) 0.95) of max(0, y - y_hat) on validation). On TEST, once: MAE, RMSE, P95 |e|,
mean signed error, P95 and max underprediction, coverage, and the gate verdicts
(accept = y_hat + m <= 1, unsafe = y >= 1): false-safe, false-unsafe, unsafe acceptance
rate, safe rejection rate, disagreement between models; by workload, destination level,
direction, switch share group and U_dst bin. Plus a learning curve of Direct RF on
r01 / r01-r02 / r01-r03 (validation). Only executed, measured attempts are used: nothing
is said about candidates that were never executed.

The test split was opened once on 25/11 for the model choice; this reads it again for a
descriptive analysis and chooses nothing on it (beta is chosen on validation).

  python3 scripts/analysis/outcome_decision_analysis.py --out results/outcome_v2_decision
"""
from __future__ import annotations

import argparse
import json
import math
import sys
from collections.abc import Callable, Mapping, Sequence
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from src.twin.outcome.margins import one_sided_margin  # noqa: E402

TARGET = "u_dst_post"
LIMIT = 1.0
BETAS = (0.0, 0.25, 0.5, 0.75, 1.0)
U_DST_BINS = (0.5, 0.7, 0.9)
GROUP_KEYS = ("workload", "destination_load_level", "direction", "switch_share_group",
              "u_dst_bin")
REPEATS = (("r01",), ("r01", "r02"), ("r01", "r02", "r03"))


def u_dst_bin(value: float) -> str:
    edges = (0.0, *U_DST_BINS)
    for lo, hi in zip(edges, (*U_DST_BINS, math.inf)):
        if lo <= value < hi:
            return f"[{lo:.1f}, {hi:.1f})" if math.isfinite(hi) else f">= {lo:.1f}"
    return f"< {edges[0]:.1f}"


def _q(values: Sequence[float], level: float) -> float:
    """Upper empirical quantile (element ceil(n level)), as P95 elsewhere in the repo."""
    xs = sorted(values)
    return xs[max(0, min(len(xs), math.ceil(level * len(xs))) - 1)]


def evaluate(actual: Sequence[float], pred: Sequence[float], margin: float,
             limit: float = LIMIT) -> dict[str, Any]:
    """Errors and gate verdicts of one model on one set of rows."""
    if len(actual) != len(pred) or not actual:
        raise ValueError("actual and pred must be non-empty and of the same length")
    err = [a - p for a, p in zip(actual, pred)]          # > 0 = underprediction
    under = [max(0.0, e) for e in err]
    accept = [p + margin <= limit for p in pred]
    unsafe = [a >= limit for a in actual]
    n = len(actual)
    fs = sum(1 for ok, bad in zip(accept, unsafe) if ok and bad)
    fu = sum(1 for ok, bad in zip(accept, unsafe) if not ok and not bad)
    n_acc, n_safe = sum(accept), n - sum(unsafe)
    return {"n": n, "mae": sum(abs(e) for e in err) / n,
            "rmse": math.sqrt(sum(e * e for e in err) / n),
            "p95_abs_error": _q([abs(e) for e in err], 0.95),
            "mean_signed_error": sum(err) / n,
            "p95_under": _q(under, 0.95), "max_under": max(under),
            "margin": margin,
            "coverage": sum(1 for a, p in zip(actual, pred) if a <= p + margin) / n,
            "accepted": n_acc, "unsafe": sum(unsafe),
            "false_safe": fs, "false_unsafe": fu,
            "unsafe_acceptance_rate": fs / n_acc if n_acc else None,
            "safe_rejection_rate": fu / n_safe if n_safe else None}


def shrink(analytical: Sequence[float], hybrid: Sequence[float], beta: float) -> list[float]:
    """H4: A + beta (H - A); beta 0 = Analytical, 1 = Hybrid."""
    if not 0.0 <= beta <= 1.0:
        raise ValueError("beta must be in [0, 1]")
    return [a + beta * (h - a) for a, h in zip(analytical, hybrid)]


def choose_beta(actual: Sequence[float], analytical: Sequence[float],
                hybrid: Sequence[float], betas: Sequence[float] = BETAS) -> dict[str, Any]:
    """On validation: the beta whose one-sided 95% margin is narrowest (ties: smaller)."""
    margins = {b: float(one_sided_margin(actual, shrink(analytical, hybrid, b))["value"])
               for b in betas}
    best = min(betas, key=lambda b: (margins[b], b))
    return {"beta": best, "validation_margins": {str(b): m for b, m in margins.items()}}


def disagreement(verdicts: Mapping[str, Sequence[bool]]) -> dict[str, int]:
    names = sorted(verdicts)
    out = {}
    for i, a in enumerate(names):
        for b in names[i + 1:]:
            out[f"{a} vs {b}"] = sum(x != y for x, y in zip(verdicts[a], verdicts[b]))
    rows = len(next(iter(verdicts.values()))) if verdicts else 0
    out["any"] = sum(len({verdicts[n][i] for n in names}) > 1 for i in range(rows))
    return out


def by_group(rows: Sequence[Mapping[str, Any]], preds: Mapping[str, Sequence[float]],
             margins: Mapping[str, float], key: str) -> list[dict[str, Any]]:
    out = []
    for value in sorted({str(r[key]) for r in rows}):
        idx = [i for i, r in enumerate(rows) if str(r[key]) == value]
        actual = [float(rows[i][TARGET]) for i in idx]
        for name, pred in preds.items():
            m = evaluate(actual, [pred[i] for i in idx], margins[name])
            out.append({"group": key, "value": value, "model": name, **m})
    return out


def analyse(val: Sequence[Mapping[str, Any]], test: Sequence[Mapping[str, Any]],
            predict: Callable[[str, Sequence[Mapping[str, Any]]], list[float]],
            names: Mapping[str, str]) -> dict[str, Any]:
    """``names``: role -> model name (analytical, best_direct, best_hybrid);
    ``predict(name, rows)``: u_dst_post predictions of that model."""
    yv = [float(r[TARGET]) for r in val]
    yt = [float(r[TARGET]) for r in test]
    pv = {role: predict(n, val) for role, n in names.items()}
    pt = {role: predict(n, test) for role, n in names.items()}
    beta = choose_beta(yv, pv["analytical"], pv["best_hybrid"])
    pv["h4_shrinkage"] = shrink(pv["analytical"], pv["best_hybrid"], beta["beta"])
    pt["h4_shrinkage"] = shrink(pt["analytical"], pt["best_hybrid"], beta["beta"])
    margins = {role: float(one_sided_margin(yv, p)["value"]) for role, p in pv.items()}
    test_rows = [dict(r, u_dst_bin=u_dst_bin(float(r["dst_utilization"]))) for r in test]
    verdicts = {role: [p + margins[role] <= LIMIT for p in pred] for role, pred in pt.items()}
    return {"target": TARGET, "limit": LIMIT, "names": dict(names), "beta": beta,
            "margins_validation": margins,
            "validation": {role: evaluate(yv, p, margins[role]) for role, p in pv.items()},
            "test": {role: evaluate(yt, p, margins[role]) for role, p in pt.items()},
            "test_disagreement": disagreement(verdicts),
            "test_by_group": [g for key in GROUP_KEYS
                              for g in by_group(test_rows, pt, margins, key)]}


def learning_curve(rows: Sequence[Mapping[str, Any]], features: Sequence[str],
                   params: Mapping[str, Any]) -> list[dict[str, Any]]:
    """Direct RF for u_dst_post with the deployed parameters, on growing train repeats."""
    from sklearn.ensemble import RandomForestRegressor

    from src.twin.outcome.trainer import matrix
    val = [r for r in rows if r["split"] == "validation"]
    yv = [float(r[TARGET]) for r in val]
    out = []
    for repeats in REPEATS:
        train = [r for r in rows if r["split"] == "train" and str(r["repeat"]) in repeats]
        model = RandomForestRegressor(**dict(params))
        model.fit(matrix(train, features), [float(r[TARGET]) for r in train])
        pred = [float(v) for v in model.predict(matrix(val, features))]
        m = evaluate(yv, pred, float(one_sided_margin(yv, pred)["value"]))
        out.append({"repeats": "+".join(repeats), "train_rows": len(train),
                    "validation_rmse": m["rmse"], "validation_margin": m["margin"],
                    "validation_p95_under": m["p95_under"]})
    return out


def _f(x: Any, nd: int = 4) -> str:
    return "-" if x is None else (f"{x:.{nd}f}" if isinstance(x, float) else str(x))


def report_md(res: Mapping[str, Any]) -> str:
    cols = ("margin", "rmse", "mae", "mean_signed_error", "p95_under", "max_under", "coverage",
            "accepted", "unsafe", "false_safe", "false_unsafe", "unsafe_acceptance_rate",
            "safe_rejection_rate")
    lines = ["# Outcome models at the Safety Gate (u_dst_post, post-migration-v2)", "",
             f"Models: {res['names']}; H4 beta = {res['beta']['beta']} (validation margins "
             f"{res['beta']['validation_margins']}). accept = y_hat + m <= 1, unsafe = y >= 1.",
             "", "| split | model | " + " | ".join(cols) + " |", "|---|---|" + "---|" * len(cols)]
    for split in ("validation", "test"):
        for role, m in res[split].items():
            lines.append(f"| {split} | {role} | " + " | ".join(_f(m[c]) for c in cols) + " |")
    lines += ["", f"Test disagreement of the gate verdicts: {res['test_disagreement']}", "",
              "## Test by group", "",
              "| group | value | model | n | rmse | mean signed | coverage | false-safe | "
              "false-unsafe |", "|---|---|---|---|---|---|---|---|---|"]
    for g in res["test_by_group"]:
        lines.append(f"| {g['group']} | {g['value']} | {g['model']} | {g['n']} | "
                     f"{_f(g['rmse'])} | {_f(g['mean_signed_error'])} | {_f(g['coverage'])} | "
                     f"{g['false_safe']} | {g['false_unsafe']} |")
    if res.get("learning_curve"):
        lines += ["", "## Learning curve (Direct RF, u_dst_post, validation)", "",
                  "| train repeats | rows | RMSE | margin | P95 under |", "|---|---|---|---|---|"]
        for lc in res["learning_curve"]:
            lines.append(f"| {lc['repeats']} | {lc['train_rows']} | {_f(lc['validation_rmse'])}"
                         f" | {_f(lc['validation_margin'])} | "
                         f"{_f(lc['validation_p95_under'])} |")
    return "\n".join(lines) + "\n"


def main(argv: Sequence[str] | None = None) -> int:
    from src.twin.outcome.dataset import load_dataset
    from src.twin.outcome.frozen import FinalPaths, FrozenModels, load_frozen

    rep = Path("data/outcome/reports/4c-v2")
    ap = argparse.ArgumentParser(description=(__doc__ or "").splitlines()[0])
    ap.add_argument("--dataset", type=Path,
                    default=Path("data/outcome/processed/migration-outcome-processed-v2"))
    ap.add_argument("--config", type=Path, default=Path("configs/outcome/dataset_4c_v2.yaml"))
    ap.add_argument("--models-config", type=Path, default=Path("configs/outcome/models.yaml"))
    ap.add_argument("--eval-config", type=Path, default=Path("configs/outcome/evaluation.yaml"))
    ap.add_argument("--direct-dir", type=Path, default=rep / "direct")
    ap.add_argument("--hybrid-dir", type=Path, default=rep / "hybrid")
    ap.add_argument("--final-dir", type=Path, default=rep / "final")
    ap.add_argument("--artifact", type=Path, default=Path("data/models/outcome/post-migration-v2"))
    ap.add_argument("--out", type=Path, required=True)
    args = ap.parse_args(argv)
    paths = FinalPaths(args.dataset, args.config, args.models_config, args.eval_config,
                       args.direct_dir, args.hybrid_dir, args.final_dir)
    frozen = load_frozen(paths)
    models = FrozenModels(paths, frozen)
    rows = load_dataset(args.dataset / "outcome_dataset.csv")
    val = [r for r in rows if r["split"] == "validation"]
    test = [r for r in rows if r["split"] == "test"]
    names = {"analytical": "analytical", "best_direct": frozen.best_direct,
             "best_hybrid": frozen.best_hybrid}

    def predict(name: str, part: Sequence[Mapping[str, Any]]) -> list[float]:
        return [float(v) for v in models.predict(name, part)[TARGET]]

    res = analyse(val, test, predict, names)
    deployed = json.loads((args.artifact / "uncertainty_margin.json").read_text(encoding="utf-8"))
    res["deployed_m_U"] = deployed["m_U"]
    res["reproduces_deployed_m_U"] = math.isclose(res["margins_validation"]["best_direct"],
                                                  float(deployed["m_U"]), rel_tol=1e-9)
    params = json.loads((args.artifact / "hyperparameters.json").read_text(encoding="utf-8"))
    res["learning_curve"] = learning_curve(rows, models.model_features,
                                           params["deployed"]["parameters"][TARGET])
    args.out.mkdir(parents=True, exist_ok=True)
    (args.out / "outcome_decision.json").write_text(json.dumps(res, indent=2, sort_keys=True)
                                                    + "\n", encoding="utf-8")
    (args.out / "outcome_decision.md").write_text(report_md(res), encoding="utf-8")
    print(report_md(res))
    print(f"deployed m_U reproduced: {res['reproduces_deployed_m_U']}")
    return 0 if res["reproduces_deployed_m_U"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
