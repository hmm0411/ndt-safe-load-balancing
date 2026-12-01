"""Compact per-episode file for the dashboard's REPLAY mode and for plots on a laptop.

One episode directory (meta.json, snapshots.jsonl, forecast.jsonl, faults.jsonl,
decisions/*/record.json; written by run_campaign_episode.py) becomes one JSON object,
schema ``ndt-episode-replay-v1``. Times are seconds after the workload start (the same
clock as the fault windows and every metric). Series are column arrays, so a 240 s episode
of 4 controllers and 40 switches is a few hundred kB before compression:

  episode     id, method, workload, seed, scenario (id prefix), config, git, warm-up
  controllers / switches   ids, in the order every array below uses
  capacity    c_safe (pps) per controller, as the run's U used
  frames      one per snapshot: t, validity (fresh, complete, consistent, valid,
              twinning rate, quality score), per controller U / processed pps /
              response p95, per switch owner index and processed pps
  forecast    one per forecast payload: t, per controller U_hat, m_f, upper bound, risk,
              OOD fallback, status
  decisions   one per decision record: t, status, at-risk set, funnel, rejection counts,
              selection, revalidation, transaction, observed outcome, margins, and (when
              the Safety Gate ran) every candidate with its prediction, verdict and score
  faults      the fault spec, the runner's fault events and the expected-behaviour check
  events      a time-ordered list the player marks on its time line

Nothing is recomputed here beyond U = processed rate / c_safe: the values are the run's.
"""
from __future__ import annotations

import json
import math
from collections.abc import Iterable, Mapping, Sequence
from datetime import datetime
from pathlib import Path
from typing import Any

SCHEMA = "ndt-episode-replay-v1"
EXECUTED_STATUSES = ("COMMITTED", "RESTORED", "FAILED")


def _ts(value: Any) -> float:
    return datetime.fromisoformat(str(value).replace("Z", "+00:00")).timestamp()


def _num(value: Any, digits: int = 4) -> float | None:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    x = float(value)
    return round(x, digits) if math.isfinite(x) else None


def read_jsonl(path: Path) -> list[dict[str, Any]]:
    if not path.is_file():
        return []
    out = []
    with path.open(encoding="utf-8") as handle:
        for line in handle:
            line = line.strip()
            if line:
                try:
                    out.append(json.loads(line))
                except json.JSONDecodeError:
                    continue   # a line cut by a killed process
    return out


def frames(snapshots: Sequence[Mapping[str, Any]], controllers: Sequence[str],
           switches: Sequence[str], capacity: Mapping[str, float],
           start: float) -> dict[str, Any]:
    """Column arrays, one entry per snapshot in time order; a missing value is null."""
    index = {c: i for i, c in enumerate(controllers)}
    cols: dict[str, Any] = {k: [] for k in ("t", "snapshot_id", "valid", "fresh", "complete",
                                            "consistent", "twinning_rate", "quality_score",
                                            "owner", "sw_pps")}
    for k in ("u", "pps", "rt_p95"):
        cols[k] = {c: [] for c in controllers}
    for snap in sorted(snapshots, key=lambda s: _ts(s["created_at"])):
        q = snap.get("quality") or {}
        cols["t"].append(round(_ts(snap["created_at"]) - start, 3))
        cols["snapshot_id"].append(snap.get("snapshot_id"))
        for k in ("valid", "fresh", "complete", "consistent"):
            cols[k].append(q.get(k))
        cols["twinning_rate"].append(_num(q.get("twinning_rate")))
        cols["quality_score"].append(_num(q.get("quality_score")))
        by_c = {str(c.get("controller_id")): c for c in snap.get("controllers") or []}
        for c in controllers:
            row = by_c.get(c) or {}
            pps = _num(row.get("processed_packet_in_rate"), 2)
            cols["pps"][c].append(pps)
            cols["u"][c].append(None if pps is None or not capacity.get(c)
                                else round(pps / float(capacity[c]), 4))
            cols["rt_p95"][c].append(_num(row.get("response_p95_ms"), 2))
        owners = {str(o.get("switch_id")): str(o.get("owner_controller_id"))
                  for o in snap.get("ownership") or []}
        cols["owner"].append([index.get(owners.get(s, ""), -1) for s in switches])
        rates = {str(s.get("switch_id")): s.get("processed_packet_in_rate")
                 for s in snap.get("switches") or []}
        cols["sw_pps"].append([_num(rates.get(s), 1) for s in switches])
    return cols


def forecast_series(payloads: Sequence[Mapping[str, Any]], controllers: Sequence[str],
                    start: float) -> dict[str, Any]:
    cols: dict[str, Any] = {"t": [], "model_version": None, "horizon_s": None}
    for k in ("u_hat", "margin", "upper", "risk", "ood", "status"):
        cols[k] = {c: [] for c in controllers}
    for p in sorted((p for p in payloads if p.get("created_at")),
                    key=lambda p: _ts(p["created_at"])):
        cols["t"].append(round(_ts(p["created_at"]) - start, 3))
        cols["model_version"] = cols["model_version"] or p.get("model_version")
        cols["horizon_s"] = cols["horizon_s"] or _num(p.get("horizon_seconds"))
        by_c = {str(x.get("controller_id")): x for x in p.get("controllers") or []}
        for c in controllers:
            x = by_c.get(c) or {}
            cols["u_hat"][c].append(_num(x.get("predicted_utilization")))
            cols["margin"][c].append(_num(x.get("error_margin_utilization")))
            cols["upper"][c].append(_num(x.get("upper_utilization_bound")))
            cols["risk"][c].append(x.get("overload_risk"))
            cols["ood"][c].append(x.get("ood_fallback"))
            cols["status"][c].append(x.get("status"))
    return cols


def _candidates(record: Mapping[str, Any]) -> list[dict[str, Any]]:
    scores = {str(r.get("candidate_id")): r for r in
              ((record.get("ranking") or {}).get("ranked") or [])}
    out = []
    for e in record.get("candidates") or []:
        cand, safety = e.get("candidate") or {}, e.get("safety") or {}
        cid = str(cand.get("candidate_id"))
        rank = scores.get(cid) or {}
        out.append({
            "id": cid, "switch": cand.get("switch_id"), "src": cand.get("source_controller"),
            "dst": cand.get("target_controller"),
            "share": _num(cand.get("switch_control_load_share")),
            "precheck": (e.get("precheck") or {}).get("reasons") or [],
            "outcome_status": e.get("outcome_status"), "outcome_reason": e.get("outcome_reason"),
            "pred_src": _num(rank.get("predicted_src_utilization")),
            "pred_dst": _num(safety.get("predicted_dst_utilization")),
            "margin": _num(safety.get("utilization_margin")),
            "upper": _num(safety.get("dst_upper_bound")),
            "pred_imbalance": _num(rank.get("predicted_imbalance")),
            "safe": bool(e.get("safe")),
            "failed": list(safety.get("failed_checks") or []),
            "skipped": [list(x) for x in safety.get("skipped_checks") or []],
            "score": _num(rank.get("total_score")),
        })
    return out


def decision_entry(record: Mapping[str, Any], start: float) -> dict[str, Any]:
    sel = record.get("selected") or None
    funnel = record.get("funnel") or {}
    return {
        "t": round(_ts(record["decided_at"]) - start, 3),
        "id": record.get("decision_id"), "mode": record.get("mode"),
        "status": record.get("status"), "detail": record.get("detail"),
        "snapshot_id": (record.get("twin_state") or {}).get("snapshot_id"),
        "at_risk": list(record.get("at_risk") or []),
        "funnel": {k: funnel.get(k) for k in ("raw", "eligible", "evaluated", "safe")},
        "reasons": record.get("reasons") or {},
        "selected": None if not sel else {
            "candidate_id": sel.get("candidate_id"), "switch": sel.get("switch_id"),
            "src": sel.get("source_controller"), "dst": sel.get("target_controller"),
            "score": _num(sel.get("total_score")),
            "pred_src": _num(sel.get("predicted_src_utilization")),
            "pred_dst": _num(sel.get("predicted_dst_utilization")),
            "margin": _num(sel.get("utilization_margin"))},
        "revalidation": record.get("revalidation"),
        "transaction": record.get("transaction"),
        "actual_post": record.get("actual_post"),
        "margin_feedback": record.get("margin_feedback"),
        "oracle": record.get("oracle"),
        "timing_ms": _num(sum(float(v) for v in (record.get("timings_ms") or {}).values()
                              if isinstance(v, (int, float))), 2),
        "candidates": _candidates(record),
    }


def events(decisions: Sequence[Mapping[str, Any]], fault_events: Sequence[Mapping[str, Any]],
           frame_cols: Mapping[str, Any], fault: Mapping[str, Any] | None,
           warmup_s: float) -> list[dict[str, Any]]:
    """What the player marks on its time line, in time order."""
    out: list[dict[str, Any]] = [{"t": warmup_s, "kind": "warmup_end",
                                  "text": "decisions start (warm-up over)"}]
    if fault and fault.get("window"):
        lo, hi = fault["window"]
        out += [{"t": lo, "kind": "fault_start", "text": f"fault {fault.get('scenario')}"},
                {"t": hi, "kind": "fault_end", "text": f"fault {fault.get('scenario')} ends"}]
    for e in fault_events:
        text = " ".join(f"{k}={e[k]}" for k in ("action", "signal", "controller_id", "kind",
                                                 "status", "http_status") if e.get(k) is not None)
        out.append({"t": e.get("t"), "kind": "fault_action", "text": text})
    prev_risk = False
    for d in decisions:
        if d["status"] in EXECUTED_STATUSES and d["mode"] != "DRY_RUN":
            sel = d.get("selected") or {}
            out.append({"t": d["t"], "kind": d["status"].lower(), "decision": d["id"],
                        "text": f"{sel.get('switch')} {sel.get('src')} -> {sel.get('dst')}"})
        risk = bool(d.get("at_risk"))
        if risk and not prev_risk:
            out.append({"t": d["t"], "kind": "risk", "decision": d["id"],
                        "text": "at risk: " + ", ".join(d["at_risk"])})
        prev_risk = risk
    valid = frame_cols.get("valid") or []
    for i, v in enumerate(valid):
        if v is False and (i == 0 or valid[i - 1] is not False):
            out.append({"t": frame_cols["t"][i], "kind": "invalid", "text": "twin state invalid"})
        if v is True and i > 0 and valid[i - 1] is False:
            out.append({"t": frame_cols["t"][i], "kind": "valid", "text": "twin state valid again"})
    return sorted(out, key=lambda e: (e["t"] if e["t"] is not None else -1.0))


def build(run_dir: Path, capacity: Mapping[str, float], warmup_s: float,
          scenario: str | None = None) -> dict[str, Any]:
    """The replay object of one episode directory (see the module docstring)."""
    meta = json.loads((run_dir / "meta.json").read_text(encoding="utf-8"))
    start = _ts(meta["workload_started_at"])
    snapshots = read_jsonl(run_dir / "snapshots.jsonl")
    controllers = sorted(capacity)
    switches = sorted({str(o.get("switch_id")) for s in snapshots
                       for o in s.get("ownership") or []},
                      key=lambda s: (len(s), s))
    records = [json.loads(p.read_text(encoding="utf-8"))
               for p in sorted(run_dir.glob("decisions/*/record.json"))]
    decisions = sorted((decision_entry(r, start) for r in records if r.get("decided_at")),
                       key=lambda d: d["t"])
    frame_cols = frames(snapshots, controllers, switches, capacity, start)
    fault_events = read_jsonl(run_dir / "faults.jsonl")
    eid = str(meta.get("episode_id") or run_dir.name)
    return {
        "schema": SCHEMA,
        "episode": {"id": eid, "scenario": scenario or eid.split("-", 1)[0],
                    "method": meta.get("method"), "workload": meta.get("workload"),
                    "seed": meta.get("seed"), "status": meta.get("status"),
                    "config": meta.get("config"), "config_version": meta.get("config_version"),
                    "git_commit": meta.get("git_commit"),
                    "workload_started_at": meta.get("workload_started_at"),
                    "duration_s": meta.get("duration_s"), "warmup_s": warmup_s,
                    "other_level": meta.get("other_level"),
                    "workload_scale": meta.get("workload_scale")},
        "controllers": controllers, "switches": switches,
        "capacity": {c: round(float(capacity[c]), 2) for c in controllers},
        "frames": frame_cols,
        "forecast": forecast_series(read_jsonl(run_dir / "forecast.jsonl"), controllers, start),
        "decisions": decisions,
        "faults": {"spec": meta.get("fault"), "check": meta.get("fault_check"),
                   "events": fault_events},
        "events": events(decisions, fault_events, frame_cols, meta.get("fault"), warmup_s),
    }


def index_entry(replay: Mapping[str, Any], path: str) -> dict[str, Any]:
    """One row of index.json, what the dashboard's episode picker lists."""
    ep = replay["episode"]
    statuses: dict[str, int] = {}
    for d in replay["decisions"]:
        if d.get("mode") != "DRY_RUN":
            statuses[str(d["status"])] = statuses.get(str(d["status"]), 0) + 1
    check = (replay.get("faults") or {}).get("check") or {}
    return {"id": ep["id"], "path": path, "scenario": ep["scenario"], "method": ep["method"],
            "workload": ep["workload"], "seed": ep["seed"],
            "controllers": len(replay["controllers"]), "switches": len(replay["switches"]),
            "frames": len(replay["frames"]["t"]), "statuses": statuses,
            "fault_pass": check.get("pass")}


def dumps(obj: Any) -> str:
    return json.dumps(obj, separators=(",", ":"), ensure_ascii=False)


def iter_episode_dirs(root: Path, prefixes: Iterable[str]) -> list[Path]:
    wanted = tuple(prefixes)
    return sorted(p for p in root.iterdir() if p.is_dir() and (p / "meta.json").is_file()
                  and (not wanted or p.name.startswith(wanted)))
