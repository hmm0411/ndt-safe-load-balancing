#!/usr/bin/env python3
"""Run the repo's scripts/analysis/export_episodes.py with two extra fields in every decision.

Usage:  python3 export_rank.py <repo dir> <the usual export_episodes.py arguments>

The repo is not changed. replay.py copies recorded values only; this wrapper copies more of
them, from the same decision record:
  candidates[].rank, *_score (min-max component scores), source_relief, destination_headroom,
               imbalance_gain, max_utilization_gain, pred_dst_rank   <- record.ranking.ranked[]
  weights, ranking_policy, ranking_status                            <- record.ranking
Nothing is recomputed. Episodes without a ranking (static, threshold, dry-run cycles before
the gate) get no extra field.
"""

from __future__ import annotations

import runpy
import sys
from pathlib import Path

REPO = Path(sys.argv.pop(1)).resolve()
sys.path.insert(0, str(REPO))
from src.experiments.final_evaluation import replay as R  # noqa: E402

COMPONENTS = (
    "source_relief",
    "destination_headroom",
    "imbalance",
    "response",
    "global_improvement",
    "migration_cost",
)
RAW = (
    "source_relief",
    "destination_headroom",
    "imbalance_gain",
    "max_utilization_gain",
    "response_headroom_ms",
    "migration_cost",
)
_cand0, _dec0 = R._candidates, R.decision_entry


def _candidates(record):
    out = _cand0(record)
    ranked = {
        str(r.get("candidate_id")): r for r in ((record.get("ranking") or {}).get("ranked") or [])
    }
    for c in out:
        r = ranked.get(c["id"])
        if not r:
            continue
        c["rank"] = r.get("rank")
        for k in COMPONENTS:
            c[f"{k}_score"] = R._num(r.get(f"{k}_score"))
        for k in RAW:
            c[k] = R._num(r.get(k))
    return out


def decision_entry(record, start):
    d = _dec0(record, start)
    rk = record.get("ranking") or {}
    w = rk.get("effective_weights")
    if isinstance(w, dict) and w:
        d["weights"] = {str(k): R._num(v) for k, v in w.items()}
    if rk:
        d["ranking_policy"] = rk.get("policy_version")
        d["ranking_status"] = rk.get("status")
    return d


R._candidates = _candidates
R.decision_entry = decision_entry
script = REPO / "scripts/analysis/export_episodes.py"
sys.argv[0] = str(script)
runpy.run_path(str(script), run_name="__main__")
