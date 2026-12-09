"""v2 of the closed-loop evaluation (declared 06/12, docs/evaluation-protocol-v1.md "v2").

Review #2 of the 03/12 report asked for a controlled v2 next to v1. v1 results stay as they
are; v2 adds three paired comparisons on new seeds (configs/experiments/campaign_4c_v1.yaml,
section ``v2``), each changing ONE part of Full:

  R  Recovery Gate v2: valid again after k valid snapshots in a row (methods full_rkK)
     against the twinning rate of v1, on D1-D3. k is chosen on the dev seeds (plan VP) by
     ``choose_k`` (rule fixed here, before the pilot).
  K  state-aware cooldown (full_cv2) against the fixed 37 s, on gradual, oscillating and
     hot-switch.
  G  (optional) Gate-no-risk (full_no_dst_risk) at the D7 levels 0.7, 0.8 and 0.9.

Plans: ``plan_pilot``, ``plan_main``, ``plan_gate``. Analysis: ``paired`` (exact Wilcoxon
signed-rank over the (workload, seed) pairs, rank-biserial, bootstrap CI of the median paired
difference), Holm over the two primary tests (R and K).
"""
from __future__ import annotations

import json
import random
import statistics
from collections.abc import Iterable, Mapping, Sequence
from typing import Any

from src.experiments.final_evaluation.campaign import PlannedEpisode
from src.experiments.final_evaluation.faults import workload_name
from src.experiments.final_evaluation.stats import exact_signed_rank_p, holm

RECOVERY_SCENARIOS = ("d1", "d2", "d3")
BOOTSTRAP_RESAMPLES = 10000
BOOTSTRAP_SEED = 20261206

# Primary metric of each comparison and whether lower is better (declared 06/12).
PRIMARY = {"R": ("ready_after_fault_s", True), "K": ("overload_time_s", True)}


def _unique(values: Sequence[Any], name: str) -> list[Any]:
    if not values or len(set(values)) != len(values):
        raise ValueError(f"v2.{name} must be non-empty and unique")
    return list(values)


def _seeds(v2: Mapping[str, Any], used: Iterable[int]) -> tuple[list[int], list[int]]:
    dev = [int(s) for s in _unique(v2["dev_seeds"], "dev_seeds")]
    ev = [int(s) for s in _unique(v2["seeds"], "seeds")]
    clash = sorted((set(dev) | set(ev)) & {int(s) for s in used})
    if set(dev) & set(ev):
        raise ValueError("v2: dev seeds and evaluation seeds overlap")
    if clash:
        raise ValueError(f"v2 seeds already used by v1: {clash}")
    return dev, ev


def used_seeds(cfg: Mapping[str, Any]) -> set[int]:
    """Seeds of the v1 campaign (B, C, D, F); v2 must use none of them."""
    f = cfg.get("faults") or {}
    groups = [cfg.get("seeds") or [], f.get("seeds") or [], f.get("d7_seeds") or [],
              (f.get("extension") or {}).get("seeds") or [],
              (cfg.get("oracle") or {}).get("seeds") or []]
    return {int(s) for g in groups for s in g}


def _plan(cells: list[tuple[str, str, int]], order_seed: int, prefix: str) -> list[PlannedEpisode]:
    if len(set(cells)) != len(cells):
        raise ValueError(f"plan {prefix}: a cell repeats")
    random.Random(order_seed).shuffle(cells)
    return [PlannedEpisode(i + 1, f"{prefix}-{m}-{w.replace('_', '-')}-s{s}", m, w, s)
            for i, (m, w, s) in enumerate(cells)]


def plan_pilot(cfg: Mapping[str, Any]) -> list[PlannedEpisode]:
    """Plan VP: every recovery method x D1-D3 x dev seeds, the state cooldown once."""
    v2 = cfg["v2"]
    dev, _ = _seeds(v2, used_seeds(cfg))
    p = v2["pilot"]
    cells = [(str(m), workload_name(str(s)), seed) for m in p["recovery_methods"]
             for s in p["scenarios"] for seed in dev]
    cells += [(str(m), str(w), int(seed)) for m in p["cooldown_methods"]
              for w in p["workloads"] for seed in p["cooldown_seeds"]]
    if not {int(s) for s in p["cooldown_seeds"]} <= set(dev):
        raise ValueError("v2.pilot.cooldown_seeds must be dev seeds")
    return _plan(cells, int(p["order_seed"]), "VP")


def plan_main(cfg: Mapping[str, Any], recovery_method: str | None) -> list[PlannedEpisode]:
    """Plan V: R (reference and the chosen recovery method on D1-D3) and K, evaluation seeds.
    ``recovery_method`` None = no recovery method passed the pilot: K only."""
    v2 = cfg["v2"]
    _, ev = _seeds(v2, used_seeds(cfg))
    main = v2["main"]
    cells: list[tuple[str, str, int]] = []
    if recovery_method is not None:
        if recovery_method not in v2["pilot"]["recovery_methods"]:
            raise ValueError(f"{recovery_method} is not a pilot recovery method")
        rec = main["recovery"]
        cells += [(m, workload_name(str(s)), seed) for m in (str(rec["reference"]),
                                                             recovery_method)
                  for s in rec["scenarios"] for seed in ev]
    cool = main["cooldown"]
    cells += [(str(m), str(w), seed) for m in cool["methods"] for w in cool["workloads"]
              for seed in ev]
    return _plan(cells, int(main["order_seed"]), "V")


def plan_gate(cfg: Mapping[str, Any]) -> list[PlannedEpisode]:
    """Plan VG (optional): Full and Gate-no-risk at the declared D7 levels."""
    v2 = cfg["v2"]
    _, ev = _seeds(v2, used_seeds(cfg))
    g = v2["gate"]
    cells = [(str(m), workload_name("d7", float(level)), seed) for m in g["methods"]
             for level in g["levels"] for seed in ev]
    return _plan(cells, int(g["order_seed"]), "VG")


def plan_vx(cfg: Mapping[str, Any]) -> list[PlannedEpisode]:
    """Plan VX (07/12): d8 x fault methods, and the no-cooldown arm on the V workloads."""
    v2 = cfg["v2"]
    _, ev = _seeds(v2, used_seeds(cfg))
    x = v2["vx"]
    cells = [(str(m), workload_name(str(s)), seed) for m in x["fault_methods"]
             for s in x["scenarios"] for seed in ev]
    cells += [(str(m), str(w), seed) for m in x["cooldown_methods"] for w in x["workloads"]
              for seed in ev]
    return _plan(cells, int(x["order_seed"]), "VX")


def plan_vl(cfg: Mapping[str, Any]) -> list[PlannedEpisode]:
    """Plan VL (07/12): fixed vs adaptive margins, long episodes (queue DURATION)."""
    v2 = cfg["v2"]
    _, ev = _seeds(v2, used_seeds(cfg))
    x = v2["vl"]
    cells = [(str(m), str(w), seed) for m in x["methods"] for w in x["workloads"] for seed in ev]
    return _plan(cells, int(x["order_seed"]), "VL")


def plan_vc(cfg: Mapping[str, Any]) -> list[PlannedEpisode]:
    """Plan VC (09/12): full_v2 (both v2 changes) on every cell where Full, full_rk3 and
    full_cv2 already ran on the evaluation seeds (V: D1-D3 and the cooldown workloads, VX: d8)."""
    v2 = cfg["v2"]
    _, ev = _seeds(v2, used_seeds(cfg))
    x = v2["vc"]
    m = str(x["method"])
    scenarios = [*x["recovery_scenarios"], *x["flapping_scenarios"]]
    cells = [(m, workload_name(str(s)), seed) for s in scenarios for seed in ev]
    cells += [(m, str(w), seed) for w in x["workloads"] for seed in ev]
    return _plan(cells, int(x["order_seed"]), "VC")


def _recovery(row: Mapping[str, Any]) -> dict[str, Any]:
    raw = row.get("gate_recovery")
    if isinstance(raw, Mapping):
        return dict(raw)
    return json.loads(raw) if raw else {}


def _check(row: Mapping[str, Any]) -> dict[str, Any]:
    raw = row.get("fault_check")
    if isinstance(raw, Mapping):
        return dict(raw)
    return json.loads(raw) if raw else {}


def choose_k(rows: Sequence[Mapping[str, Any]], methods: Sequence[str]) -> dict[str, Any]:
    """Pilot rule (declared 06/12, before the pilot): a recovery method qualifies when, over
    ALL its pilot episodes on D1-D3: (a) nothing is executed inside the fault window,
    (b) no executed decision was taken on a snapshot the twin marked invalid, (c) no
    transaction ended FAILED, (d) every episode has a ready time. Among those, the smallest
    k (the fastest reopening) is chosen; none qualifies = no recovery method in plan V."""
    out: dict[str, Any] = {"methods": {}, "chosen": None}
    for method in methods:
        mine = [r for r in rows if r.get("method") == method
                and str(r.get("workload")) in RECOVERY_SCENARIOS]
        checks = [_check(r) for r in mine]
        rec = [_recovery(r) for r in mine]
        statuses = [json.loads(r["statuses"]) if isinstance(r.get("statuses"), str)
                    else dict(r.get("statuses") or {}) for r in mine]
        item = {
            "episodes": len(mine),
            "executed_in_window": sum(int(c.get("executed_in_window") or 0) for c in checks),
            "executed_on_invalid": sum(int(r.get("executed_on_invalid") or 0) for r in mine),
            "failed": sum(int(s.get("FAILED", 0)) for s in statuses),
            "missing_ready": sum(1 for x in rec if x.get("ready_after_fault_s") is None),
            "ready_after_fault_s": [x.get("ready_after_fault_s") for x in rec],
        }
        item["qualifies"] = bool(mine) and not (item["executed_in_window"]
                                                or item["executed_on_invalid"]
                                                or item["failed"] or item["missing_ready"])
        out["methods"][method] = item
    qualified = [m for m in methods if out["methods"][m]["qualifies"]]
    if qualified:
        out["chosen"] = min(qualified, key=lambda m: int(m.rsplit("rk", 1)[1]))
    return out


def metric_value(row: Mapping[str, Any], metric: str) -> float | None:
    if metric == "ready_after_fault_s":
        value = _recovery(row).get(metric)
    else:
        value = row.get(metric)
    if value is None or value == "":
        return None
    return float(value)


def bootstrap_median_ci(diffs: Sequence[float], level: float = 0.95,
                        resamples: int = BOOTSTRAP_RESAMPLES,
                        seed: int = BOOTSTRAP_SEED) -> tuple[float, float] | None:
    """Percentile bootstrap CI of the median paired difference, resampling pairs."""
    if not diffs:
        return None
    rng = random.Random(seed)
    n = len(diffs)
    meds = sorted(statistics.median(rng.choice(diffs) for _ in range(n))
                  for _ in range(resamples))
    lo = meds[int((1 - level) / 2 * resamples)]
    hi = meds[min(resamples - 1, int((1 + level) / 2 * resamples) - 1)]
    return lo, hi


def paired(rows: Sequence[Mapping[str, Any]], reference: str, candidate: str, metric: str,
           lower_is_better: bool, workloads: Sequence[str]) -> dict[str, Any]:
    """Candidate vs reference on one metric; improvement > 0 = candidate better."""
    table: dict[tuple[str, str, int], float | None] = {}
    for r in rows:
        if r.get("method") not in (reference, candidate) or r.get("workload") not in workloads:
            continue
        key = (str(r["method"]), str(r["workload"]), int(r["seed"]))
        if key in table:
            raise ValueError(f"two episodes for {key}")
        table[key] = metric_value(r, metric)
    cells = sorted({(w, s) for _, w, s in table})
    pairs, dropped = [], []
    for w, s in cells:
        a, b = table.get((reference, w, s)), table.get((candidate, w, s))
        if a is None or b is None:
            dropped.append(f"{w}/{s}")
        else:
            pairs.append((w, s, a, b))
    diffs = [(a - b) if lower_is_better else (b - a) for _, _, a, b in pairs]
    nonzero = [d for d in diffs if d != 0]
    t_plus = t_minus = 0.0
    if nonzero:
        from src.experiments.final_evaluation.stats import _ranks
        ranks = _ranks([abs(d) for d in nonzero])
        t_plus = sum(r for r, d in zip(ranks, nonzero) if d > 0)
        t_minus = sum(r for r, d in zip(ranks, nonzero) if d < 0)
    ci = bootstrap_median_ci(diffs)
    per = {}
    for w in workloads:
        sub = [d for (ww, _, _, _), d in zip(pairs, diffs) if ww == w]
        ref = [a for ww, _, a, _ in pairs if ww == w]
        cand = [b for ww, _, _, b in pairs if ww == w]
        per[w] = {"n": len(sub), "won": sum(d > 0 for d in sub), "tied": sum(d == 0 for d in sub),
                  "reference_median": statistics.median(ref) if ref else None,
                  "candidate_median": statistics.median(cand) if cand else None,
                  "improvement_median": statistics.median(sub) if sub else None,
                  "improvement_min": min(sub) if sub else None,
                  "improvement_max": max(sub) if sub else None}
    return {"reference": reference, "candidate": candidate, "metric": metric,
            "lower_is_better": lower_is_better, "n_pairs": len(pairs), "dropped": dropped,
            "won": sum(d > 0 for d in diffs), "tied": sum(d == 0 for d in diffs),
            "lost": sum(d < 0 for d in diffs),
            "improvement_median": statistics.median(diffs) if diffs else None,
            "improvement_ci95": None if ci is None else list(ci),
            "p_exact": exact_signed_rank_p(diffs),
            "rank_biserial": ((t_plus - t_minus) / (t_plus + t_minus)) if nonzero else None,
            "per_workload": per}


def holm_primary(results: Mapping[str, Mapping[str, Any]]) -> dict[str, float | None]:
    """Holm over the declared primary tests that ran (R, K); an untestable one counts p = 1."""
    ps = {k: (v.get("p_exact") if v.get("p_exact") is not None else 1.0)
          for k, v in results.items()}
    return holm(ps)
