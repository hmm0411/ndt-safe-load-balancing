"""Oracle F (docs/evaluation-protocol-v1.md, "Thay doi" 29/11): sampled regret of the ranking.

Each F episode is Full forced to the k-th beneficial safe candidate (k = 1..5) of its first
selection, one shot. ``oracle_row`` reads that one decision from the episode's records;
``regret`` compares, per (workload, seed), the outcome of k = 1 (Full's own choice) with the
best outcome among the ranks that migrated. Lower is better for every outcome used here, so
regret = value(k = 1) - min_k value(k) >= 0, and 0 means Full's choice was the best sampled.

Limit (stated in the protocol): the five episodes of one (workload, seed) are separate runs;
the state at the first selection is close but not identical, so part of a difference is run
to run noise, not the choice.
"""
from __future__ import annotations

import math
from collections.abc import Iterable, Mapping, Sequence
from typing import Any

from src.experiments.final_evaluation.campaign import EXECUTED

OUTCOMES = ("i", "u_dst", "u_src")   # actual_post fields: imbalance, destination, source


def oracle_row(records: Iterable[Mapping[str, Any]]) -> dict[str, Any]:
    """The episode's one shot: forced rank, pool, status and the observed outcome."""
    shots = sorted((r for r in records if isinstance(r.get("oracle"), Mapping)
                    and (r.get("status") in EXECUTED or r.get("status") == "RANK_UNAVAILABLE")),
                   key=lambda r: str(r.get("decided_at")))
    if not shots:
        return {"oracle_status": None}
    shot = shots[0]
    oracle, actual = shot["oracle"], shot.get("actual_post") or {}
    out: dict[str, Any] = {
        "oracle_status": shot.get("status"),
        "oracle_rank": oracle.get("forced_rank"),
        "oracle_pool_size": oracle.get("pool_size"),
        "oracle_candidate": (shot.get("selected") or {}).get("candidate_id"),
        "oracle_decided_at": shot.get("decided_at"),
    }
    for name in OUTCOMES:
        value = actual.get(name)
        out[f"oracle_actual_{name}"] = float(value) if isinstance(value, (int, float)) and \
            math.isfinite(value) else None
    return out


def _num(value: Any) -> float | None:
    try:
        x = float(value)
    except (TypeError, ValueError):
        return None
    return x if math.isfinite(x) else None


def regret(rows: Sequence[Mapping[str, Any]], outcome: str) -> list[dict[str, Any]]:
    """Per (workload, seed): value of every rank, regret of rank 1 and the best rank.
    ``outcome`` is a column of the rows (oracle_actual_i, overload_time_s, ...)."""
    cells: dict[tuple[str, int], dict[int, float | None]] = {}
    for r in rows:
        # the rank comes from the method name: a run without its shot has no oracle_rank
        k = int(str(r["method"]).rsplit("rank", 1)[1])
        value = _num(r.get(outcome)) if r.get("oracle_status") == "COMMITTED" else None
        cells.setdefault((str(r["workload"]), int(r["seed"])), {})[k] = value
    out = []
    for (workload, seed), by_rank in sorted(cells.items()):
        known = {k: v for k, v in by_rank.items() if v is not None}
        best = min(known, key=lambda k: (known[k], k)) if known else None
        first = known.get(1)
        out.append({"workload": workload, "seed": seed, "outcome": outcome,
                    "values": {str(k): by_rank[k] for k in sorted(by_rank)},
                    "ranks_with_outcome": len(known),
                    "best_rank": best,
                    "regret": None if first is None or best is None else first - known[best]})
    return out
