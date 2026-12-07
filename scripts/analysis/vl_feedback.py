#!/usr/bin/env python3
"""Plan VL (declared 07/12): what the feedback did over 1200 s episodes, descriptive.

Per episode, from the stored files only (nothing is re-run):
  duration check  meta duration_s and wall_s, first and last snapshot after the workload start
  m_f             forecast.jsonl margin_feedback: per controller initial / final value, updates,
                  misses (coverage = 1 - misses / updates; counted in the fixed mode too), and
                  the value of the busiest-margin controller at each phase end
  m_U             the last margin_feedback of the decision records: initial / final, updates,
                  misses (confounded windows give no update)
  M2 by phase     overloaded snapshots (1 s each, as M2) in [30, 300), [300, 600), [600, 900),
                  [900, end)
Medians per method x workload. The primary VL test (M2, paired) is in v2_report.py vl.

  python3 scripts/analysis/vl_feedback.py --runs data/experiment_runs/campaign_4c \
      --out results/campaign/VL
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

PHASES = (30.0, 300.0, 600.0, 900.0)


def phase_m2(samples: Sequence[tuple[float, Mapping[str, float]]],
             phases: Sequence[float] = PHASES, limit: float = 1.0) -> list[float]:
    """Overloaded snapshots (1 s each) per phase [phases[i], phases[i+1]); last phase open."""
    out = [0.0] * len(phases)
    for t, u in samples:
        if t < phases[0] or max(u.values()) < limit:
            continue
        i = max(k for k, start in enumerate(phases) if t >= start)
        out[i] += 1.0
    return out


def forecast_margins(payloads: Sequence[Mapping[str, Any]], start: float,
                     phases: Sequence[float] = PHASES) -> dict[str, Any]:
    """m_f of every controller at the end of the episode, and the largest m_f at each
    phase end (the last payload before it)."""
    timed = sorted(((cp._time(p["created_at"]) - start, p["margin_feedback"]["margins"])
                    for p in payloads if p.get("created_at") and p.get("margin_feedback")),
                   key=lambda x: x[0])
    if not timed:
        raise ValueError("no margin_feedback in forecast.jsonl")
    last = timed[-1][1]
    per = {str(c): {"initial": float(m["initial"]), "final": float(m["value"]),
                    "updates": int(m["updates"]), "misses": int(m["misses"])}
           for c, m in last.items()}
    ends = list(phases[1:]) + [timed[-1][0]]
    trajectory = []
    for end in ends:
        before = [m for t, m in timed if t <= end]
        trajectory.append(None if not before else
                          max(float(m["value"]) for m in before[-1].values()))
    updates = sum(v["updates"] for v in per.values())
    misses = sum(v["misses"] for v in per.values())
    return {"controllers": per, "updates": updates, "misses": misses,
            "coverage": None if not updates else 1.0 - misses / updates,
            "max_initial": max(v["initial"] for v in per.values()),
            "max_final": max(v["final"] for v in per.values()), "max_by_phase": trajectory}


def outcome_margin(records: Sequence[Mapping[str, Any]]) -> dict[str, Any]:
    """m_U after the last outcome window that updated it (none: no update in the episode)."""
    fb = [r for r in records if (r.get("margin_feedback") or {}).get("margin")]
    scored = [r for r in records if r.get("status") == "COMMITTED"
              and not (r.get("actual_post") or {}).get("confounded")
              and (r.get("actual_post") or {}).get("u_dst") is not None
              and (r.get("selected") or {}).get("predicted_dst_utilization") is not None
              and (r.get("selected") or {}).get("utilization_margin") is not None]
    # coverage of the margin each decision used, in both modes (fixed: no update)
    covered = sum(float(r["actual_post"]["u_dst"]) <= float(r["selected"][
        "predicted_dst_utilization"]) + float(r["selected"]["utilization_margin"])
        for r in scored)
    base = {"scored": len(scored), "covered": covered,
            "margin_used": [float(r["selected"]["utilization_margin"]) for r in scored]}
    if not fb:
        return {**base, "updates": 0, "misses": 0, "initial": None, "final": None}
    last = max(fb, key=lambda r: (r["margin_feedback"]["margin"]["updates"],
                                  str(r.get("decided_at"))))["margin_feedback"]["margin"]
    return {**base, "updates": int(last["updates"]), "misses": int(last["misses"]),
            "initial": float(last["initial"]), "final": float(last["value"])}


def episode(run: Path, capacity: Mapping[str, float], warmup_s: float) -> dict[str, Any]:
    meta = json.loads((run / "meta.json").read_text(encoding="utf-8"))
    start = cp._time(meta["workload_started_at"])
    snaps = cp.read_jsonl(run / "snapshots.jsonl")
    times = sorted(cp._time(s["created_at"]) - start for s in snaps)
    samples, skipped = cp.utilization_samples(snaps, capacity, start, warmup_s)
    records = [json.loads(p.read_text(encoding="utf-8"))
               for p in sorted(run.glob("decisions/*/record.json"))]
    return {"episode_id": meta["episode_id"], "method": meta["method"],
            "workload": meta["workload"], "seed": int(meta["seed"]),
            "status": meta.get("status"), "duration_s": meta.get("duration_s"),
            "wall_s": meta.get("wall_s"), "first_snapshot_s": times[0] if times else None,
            "last_snapshot_s": times[-1] if times else None, "skipped": skipped,
            "m2_by_phase": phase_m2(samples),
            "m_f": forecast_margins(cp.read_jsonl(run / "forecast.jsonl"), start),
            "m_u": outcome_margin(records)}


def _med(values: Sequence[float | None]) -> float | None:
    xs = [v for v in values if v is not None]
    return statistics.median(xs) if xs else None


def summarize(rows: Sequence[Mapping[str, Any]]) -> dict[str, Any]:
    out: dict[str, Any] = {}
    for key in sorted({(r["method"], r["workload"]) for r in rows}):
        mine = [r for r in rows if (r["method"], r["workload"]) == key]
        mu_scored = sum(r["m_u"]["scored"] for r in mine)
        out[" ".join(key)] = {
            "episodes": len(mine),
            "last_snapshot_min": min(r["last_snapshot_s"] or 0.0 for r in mine),
            "m2_by_phase": [_med([r["m2_by_phase"][i] for r in mine])
                            for i in range(len(PHASES))],
            "mf_initial": _med([r["m_f"]["max_initial"] for r in mine]),
            "mf_by_phase": [_med([r["m_f"]["max_by_phase"][i] for r in mine])
                            for i in range(len(PHASES))],
            "mf_coverage": _med([r["m_f"]["coverage"] for r in mine]),
            "mf_updates": _med([r["m_f"]["updates"] for r in mine]),
            "mu_updates": sum(r["m_u"]["updates"] for r in mine),
            "mu_final": _med([r["m_u"]["final"] for r in mine]),
            "mu_scored": mu_scored,
            "mu_coverage": None if not mu_scored else
            sum(r["m_u"]["covered"] for r in mine) / mu_scored}
    return out


def _f(x: Any, nd: int = 3) -> str:
    return "-" if x is None else f"{x:.{nd}f}"


def report_md(groups: Mapping[str, Mapping[str, Any]]) -> str:
    ph = ["30-300", "300-600", "600-900", "900-end"]
    lines = ["# Plan VL: feedback over 1200 s (descriptive)", "",
             "m_f: largest controller margin (median over episodes) at each phase end; coverage "
             "= 1 - misses / updates of the one-sided forecast error, every controller. m_U "
             "coverage: committed, unconfounded migrations with U_dst <= predicted + the margin "
             "the decision used.", "",
             "| method workload | episodes | last snapshot (min, s) | M2 by phase "
             f"({' / '.join(ph)}) | m_f initial | m_f by phase | m_f coverage | m_U updates | "
             "m_U final | m_U coverage (n) |", "|---|---|---|---|---|---|---|---|---|---|"]
    for k, g in groups.items():
        m2 = " / ".join(_f(v, 1) for v in g["m2_by_phase"])
        mf = " / ".join(_f(v) for v in g["mf_by_phase"])
        lines.append(f"| {k} | {g['episodes']} | {_f(g['last_snapshot_min'], 0)} | {m2} | "
                     f"{_f(g['mf_initial'])} | {mf} | {_f(g['mf_coverage'])} | "
                     f"{g['mu_updates']} | {_f(g['mu_final'])} | {_f(g['mu_coverage'])} "
                     f"({g['mu_scored']}) |")
    return "\n".join(lines) + "\n"


def main(argv: Sequence[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=(__doc__ or "").splitlines()[0])
    ap.add_argument("--runs", type=Path, required=True)
    ap.add_argument("--prefix", default="VL-")
    ap.add_argument("--config", type=Path, default=ROOT / "configs/experiments/campaign_4c_v1.yaml")
    ap.add_argument("--out", type=Path, required=True)
    args = ap.parse_args(argv)
    cfg = yaml.safe_load(args.config.read_text(encoding="utf-8"))
    capacity = {str(k): float(v["c_safe_pps"]) for k, v in json.loads(
        (ROOT / str(cfg["capacity"])).read_text(encoding="utf-8"))["controllers"].items()}
    rows, problems = [], []
    for meta in sorted(args.runs.glob(f"{args.prefix}*/meta.json")):
        try:
            rows.append(episode(meta.parent, capacity, float(cfg["warmup_s"])))
        except (OSError, ValueError, KeyError) as exc:
            problems.append(f"{meta.parent.name}: {exc}")
    if not rows:
        raise SystemExit("no episode")
    groups = summarize(rows)
    args.out.mkdir(parents=True, exist_ok=True)
    (args.out / "vl_feedback.json").write_text(json.dumps(
        {"episodes": rows, "groups": groups, "problems": problems}, indent=2,
        sort_keys=True) + "\n", encoding="utf-8")
    md = report_md(groups)
    (args.out / "vl_feedback.md").write_text(md, encoding="utf-8")
    print(md)
    for r in rows:
        print(f"{r['episode_id']}: status {r['status']} duration {r['duration_s']} "
              f"wall {r['wall_s']} snapshots {_f(r['first_snapshot_s'], 0)}-"
              f"{_f(r['last_snapshot_s'], 0)} s")
    for p in problems:
        print("!! " + p)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
