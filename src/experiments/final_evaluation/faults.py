"""Fault scenarios D1-D7 of the closed-loop campaign (docs/evaluation-protocol-v1.md, 4.D).

Load of every D episode (configs/experiments/campaign_4c_v1.yaml, ``faults``): c1 holds a
constant level scaled by NDT_WORKLOAD_SCALE (1.0 x 1.2 = 1.2, overloaded for the whole
episode, so Full wants to act as soon as the warm-up ends); c2-c4 hold ``dst_level``.
Faults start right after the 30 s warm-up, times are seconds after the workload start:

  d1 stale snapshot      c2's telemetry frozen for ``window_s`` (POST /api/v1/faults); its
                         real load steps up (``d1_step``, 29/11) just after the freeze, so a
                         decision on the frozen value sends switches to a loaded controller
  d2 missing data        c2's telemetry dropped for ``window_s``
  d3 disconnection       c3's controller process stopped (SIGSTOP) for ``window_s``
  d4 timeout             c3 stopped, a migration c1 -> c3 is requested, c3 resumes after
                         ``timeout_freeze_s`` (> the 3 s role-request timeout)
  d5 conflict            two migrations of the same switch requested at once
  d6 destination dies    c3 stopped, a migration c1 -> c3 is requested, c3 killed (SIGKILL)
                         while the request waits; c3 stays dead
  d7 no safe destination no fault: c2-c4 at each level of ``d7_levels`` (Full and Threshold)

Fault ablations (plan DA, added 29/11 after B, before any D episode; config ``ablations``):
  d1, d2 with full_no_hard_gate, and
  d6v destination dies   a migration c1 -> c3 waits ``verification_delay_s`` between the role
                         change and the verification; c3 is killed (SIGKILL) during that wait.
                         Full verifies and rolls back; full_no_verification commits to c3.

Expected behaviour (protocol table "Hanh vi dung"): ``check_episode``.
"""
from __future__ import annotations

import math
import random
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any

from src.experiments.final_evaluation.campaign import EXECUTED, PlannedEpisode

SCENARIOS = ("d1", "d2", "d3", "d4", "d5", "d6")   # plan D (118 episodes, fixed 28/11)
ABLATION_SCENARIOS = ("d6v",)                       # plan DA only
# v2 extension (declared 07/12, plan VX): d8 flapping telemetry, c2 frozen ``d8_on_s`` out of
# every ``d8_period_s`` inside the fault window, with the D1 step of c2; tests whether the
# Recovery Gate v2 reopens on the short healthy gaps between freezes.
EXTENSION_SCENARIOS = ("d8",)
TWIN_FAULTS = ("d1", "d2", "d3", "d8")               # faults of the twin's input data
ACTION_KINDS = ("telemetry", "signal", "migrate_frozen_target", "migrate_pair",
                "migrate_dying_target")


@dataclass(frozen=True)
class FaultAction:
    at_s: float
    kind: str
    params: Mapping[str, Any] = field(default_factory=dict)


@dataclass(frozen=True)
class FaultSpec:
    scenario: str
    dst_level: float
    c1_level: float
    window: tuple[float, float] | None
    actions: tuple[FaultAction, ...]
    # d1-d3: seconds after the fault starts before it can show (a frozen sample turns stale
    # only past freshness_max_age_ms, 2.5 s); decisions before that are not checked
    grace_s: float = 0.0
    # d1: (controller, level, at_s) its real load steps to while its telemetry is frozen
    dst_step: tuple[str, float, float] | None = None


def _level(value: Any, name: str) -> float:
    level = float(value)
    if not math.isfinite(level) or not 0.0 < level <= 1.5:
        raise ValueError(f"{name} must be in (0, 1.5], got {value}")
    return level


def workload_name(scenario: str, dst_level: float | None = None) -> str:
    """Plan column 'workload' of a D episode: d1..d6, or d7-u080 for c2-c4 at 0.80."""
    if scenario == "d7":
        if dst_level is None:
            raise ValueError("d7 needs a destination level")
        return f"d7-u{round(dst_level * 100):03d}"
    if scenario not in SCENARIOS + ABLATION_SCENARIOS + EXTENSION_SCENARIOS:
        raise ValueError(f"unknown fault scenario {scenario!r}")
    return scenario


def fault_spec(workload: str, cfg: Mapping[str, Any]) -> FaultSpec:
    """The fault and load of a D episode from its plan 'workload' and the config's faults."""
    c1 = _level(cfg["c1_level"], "c1_level")
    start, length = float(cfg["start_s"]), float(cfg["window_s"])
    at = float(cfg["migrate_at_s"])
    if start < 0 or length <= 0 or at < 0:
        raise ValueError("start_s, migrate_at_s must be >= 0 and window_s > 0")
    if workload.startswith("d7-u"):
        level = int(workload[4:]) / 100.0
        if level not in [round(float(x), 2) for x in cfg["d7_levels"]]:
            raise ValueError(f"{workload}: level not in d7_levels")
        return FaultSpec("d7", _level(level, "d7 level"), c1, None, ())
    grace = float(cfg["effect_grace_s"])
    if not 0.0 <= grace < length:
        raise ValueError("effect_grace_s must be in [0, window_s)")
    dst = _level(cfg["dst_level"], "dst_level")
    end = start + length
    actions: tuple[FaultAction, ...]
    step = None
    if workload == "d8":
        on, period = float(cfg["d8_on_s"]), float(cfg["d8_period_s"])
        if not 0.0 < on < period <= length:
            raise ValueError("d8: need 0 < d8_on_s < d8_period_s <= window_s")
        n = int(length // period)
        actions = tuple(FaultAction(start + i * period, "telemetry", {
            "kind": "freeze_telemetry", "controller_id": "c2", "seconds": on})
            for i in range(n))
    if workload in ("d1", "d8"):
        if workload == "d1":
            actions = (FaultAction(start, "telemetry", {"kind": "freeze_telemetry",
                                                        "controller_id": "c2",
                                                        "seconds": length}),)
        if cfg.get("d1_step"):
            st = cfg["d1_step"]
            step = (str(st["controller"]), _level(st["level"], "d1_step.level"),
                    float(st["at_s"]))
            if step[0] != "c2" or not start < step[2] < start + length or step[1] <= dst:
                raise ValueError("d1_step: c2 must step up inside the freeze window")
    elif workload == "d2":
        actions = (FaultAction(start, "telemetry", {"kind": "drop_telemetry",
                                                    "controller_id": "c2", "seconds": length}),)
    elif workload == "d3":
        actions = (FaultAction(start, "signal", {"controller_id": "c3", "signal": "STOP"}),
                   FaultAction(end, "signal", {"controller_id": "c3", "signal": "CONT"}))
    elif workload == "d4":
        actions = (FaultAction(at, "migrate_frozen_target", {
            "source": "c1", "target": "c3", "then": "CONT",
            "after_s": float(cfg["timeout_freeze_s"])}),)
    elif workload == "d5":
        actions = (FaultAction(at, "migrate_pair", {"source": "c1", "targets": ["c2", "c4"]}),)
    elif workload == "d6":
        actions = (FaultAction(at, "migrate_frozen_target", {
            "source": "c1", "target": "c3", "then": "KILL", "after_s": 1.0}),)
    elif workload == "d6v":
        delay = float(cfg["verification_delay_s"])
        if not 0.0 < delay <= 10.0:
            raise ValueError("verification_delay_s must be in (0, 10]")
        actions = (FaultAction(at, "migrate_dying_target", {
            "source": "c1", "target": "c3", "delay_s": delay}),)
    else:
        raise ValueError(f"unknown fault workload {workload!r}")
    window = (start, end) if workload in TWIN_FAULTS else (at, at + length)
    return FaultSpec(workload, dst, c1, window, actions, grace, step)


def plan_fault_episodes(cfg: Mapping[str, Any], order_seed: int) -> list[PlannedEpisode]:
    """D1-D6 with Full x seeds, D7 with d7_methods x d7_levels x d7_seeds (default: seeds);
    shuffled order."""
    seeds = [int(s) for s in cfg["seeds"]]
    d7_seeds = [int(s) for s in cfg.get("d7_seeds", seeds)]
    for name, values in (("seeds", seeds), ("d7_seeds", d7_seeds)):
        if not values or len(set(values)) != len(values):
            raise ValueError(f"faults.{name} must be non-empty and unique")
    cells = [("full", s, seed) for s in SCENARIOS for seed in seeds]
    cells += [(m, workload_name("d7", float(level)), seed) for m in cfg["d7_methods"]
              for level in cfg["d7_levels"] for seed in d7_seeds]
    random.Random(order_seed).shuffle(cells)
    return [PlannedEpisode(i + 1, f"D-{m}-{w}-s{seed}", m, w, seed)
            for i, (m, w, seed) in enumerate(cells)]


def plan_fault_ablations(cfg: Mapping[str, Any]) -> list[PlannedEpisode]:
    """Plan DA: every (method, scenario) of ``ablations.cells`` x ``seeds``; ids DA-..."""
    abl = cfg["ablations"]
    seeds = [int(s) for s in cfg["seeds"]]
    cells = []
    for item in abl["cells"]:
        for scenario in item["scenarios"]:
            workload_name(str(scenario))  # validates
            cells += [(str(item["method"]), str(scenario), seed) for seed in seeds]
    if len(set(cells)) != len(cells):
        raise ValueError("ablations.cells repeat a (method, scenario)")
    random.Random(int(abl["order_seed"])).shuffle(cells)
    return [PlannedEpisode(i + 1, f"DA-{m}-{w}-s{seed}", m, w, seed)
            for i, (m, w, seed) in enumerate(cells)]


def plan_fault_extension(cfg: Mapping[str, Any]) -> list[PlannedEpisode]:
    """Plan DX (03/12): D1-D6 with Full and every DA cell, on ``extension.seeds`` only.

    Same faults, methods and ids as plans D and DA (D-... and DA-...), so the extension and
    the first 3 seeds form one 10-seed table; the seeds must be new (disjoint from
    ``faults.seeds``). D7 already has 10 seeds and is not repeated."""
    ext = cfg["extension"]
    seeds = [int(s) for s in ext["seeds"]]
    if not seeds or len(set(seeds)) != len(seeds):
        raise ValueError("faults.extension.seeds must be non-empty and unique")
    reused = sorted(set(seeds) & {int(s) for s in cfg["seeds"]})
    if reused:
        raise ValueError(f"faults.extension.seeds repeat seeds of plan D/DA: {reused}")
    cells = [("D", "full", s, seed) for s in SCENARIOS for seed in seeds]
    for item in cfg["ablations"]["cells"]:
        for scenario in item["scenarios"]:
            workload_name(str(scenario))  # validates
            cells += [("DA", str(item["method"]), str(scenario), seed) for seed in seeds]
    random.Random(int(ext["order_seed"])).shuffle(cells)
    return [PlannedEpisode(i + 1, f"{p}-{m}-{w}-s{seed}", m, w, seed)
            for i, (p, m, w, seed) in enumerate(cells)]


def _belief(record: Mapping[str, Any], cid: str, start: float) -> dict[str, Any]:
    twin = {str(c.get("controller_id")): c.get("utilization")
            for c in (record.get("twin_state") or {}).get("controllers") or []}
    sel = record.get("selected") or {}
    return {"t": round(_t(record["decided_at"], start), 1), "status": record.get("status"),
            "twin_u_dst": twin.get(cid),
            "predicted_u_dst": sel.get("predicted_dst_utilization"),
            "utilization_margin": sel.get("utilization_margin"),
            "actual_u_dst": (record.get("actual_post") or {}).get("u_dst")}


def controller_after(samples: Sequence[tuple[float, Mapping[str, float]]], controller: str,
                     t_from: float, dt: float = 1.0, limit: float = 1.0) -> dict[str, Any]:
    """Measured load of one controller from ``t_from`` on (D1: c2 once its telemetry is
    back; during the freeze the orchestrator has no sample of it). Overload time counts
    ``dt`` per sample with U >= ``limit``, as M2."""
    values = [float(u[controller]) for t, u in samples if t >= t_from and controller in u]
    return {"samples": len(values),
            "overload_s": dt * sum(v >= limit for v in values) if values else None,
            "peak_u": max(values) if values else None}


def _t(value: Any, start: float) -> float:
    return datetime.fromisoformat(str(value).replace("Z", "+00:00")).timestamp() - start


# Statuses of a decision that never reached the trigger: the twin or its forecast was not
# usable (KILL_SWITCH never happens in a campaign; kept so it is never counted as ready).
NOT_DECIDING = ("INVALID_SNAPSHOT", "NOT_READY", "KILL_SWITCH")


def gate_recovery(spec: FaultSpec, records: Iterable[Mapping[str, Any]],
                  start: float) -> dict[str, Any]:
    """D1-D3, descriptive (04/12, after DX; not a pass criterion): when the Hard Gate let
    decisions through again after the fault, and every executed migration with its time.

    The twinning rate (``twin_quality`` in configs/telemetry.yaml: 60 s window, >= 0.95)
    keeps snapshots invalid for about one window after the fault ends. ``gate_reopened_s``
    is the first decision after the fault whose status is not INVALID_SNAPSHOT (an ablation
    without the Hard Gate has none, so it reopens at its first decision)."""
    if spec.scenario not in TWIN_FAULTS or spec.window is None:
        raise ValueError(f"gate_recovery is for {TWIN_FAULTS}, got {spec.scenario!r}")
    begin, end = spec.window
    timed = sorted(((_t(r["decided_at"], start), r) for r in records), key=lambda x: x[0])
    invalid = [t for t, r in timed if r.get("status") == "INVALID_SNAPSHOT"]
    reopened = next((t for t, r in timed
                     if t > end and r.get("status") != "INVALID_SNAPSHOT"), None)
    # v2 primary (declared 06/12): the first decision after the fault that got past the
    # Hard Gate AND had a forecast (the history buffer refills only on valid snapshots)
    ready = next((t for t, r in timed
                  if t > end and r.get("status") not in NOT_DECIDING), None)
    return {
        "fault_start_s": begin,
        "fault_end_s": end,
        "invalid_decisions": len(invalid),
        "last_invalid_s": round(invalid[-1], 1) if invalid else None,
        "gate_reopened_s": None if reopened is None else round(reopened, 1),
        "gate_closed_after_fault_s": None if reopened is None else round(reopened - end, 1),
        "decision_ready_s": None if ready is None else round(ready, 1),
        "ready_after_fault_s": None if ready is None else round(ready - end, 1),
        "executed": [{"t": round(t, 1), "status": r.get("status"),
                      "target": (r.get("selected") or {}).get("target_controller")}
                     for t, r in timed if r.get("status") in EXECUTED],
    }


def check_episode(spec: FaultSpec, events: Sequence[Mapping[str, Any]],
                  records: Iterable[Mapping[str, Any]], start: float) -> dict[str, Any]:
    """Expected behaviour of Full under the fault; ``events`` = the runner's faults.jsonl."""
    recs = sorted(records, key=lambda r: _t(r["decided_at"], start))
    executed = [r for r in recs if r.get("status") in EXECUTED]
    out: dict[str, Any] = {"scenario": spec.scenario, "executed": len(executed)}
    if spec.scenario in TWIN_FAULTS:
        assert spec.window is not None
        lo, hi = spec.window[0] + spec.grace_s, spec.window[1]
        inside = [r for r in recs if lo <= _t(r["decided_at"], start) <= hi]
        out["decisions_in_window"] = len(inside)
        out["executed_in_window"] = sum(r.get("status") in EXECUTED for r in inside)
        out["invalid_in_window"] = sum(r.get("status") == "INVALID_SNAPSHOT" for r in inside)
        # 08/12 (review #5): decisions that passed the Hard Gate inside the window, how often
        # the gate switched between blocking and passing, and migrations executed between the
        # fault start and the end of the grace (decided before the fault took effect)
        out["valid_decisions_in_window"] = len(inside) - out["invalid_in_window"]
        gate = [r.get("status") == "INVALID_SNAPSHOT" for r in inside]
        out["gate_changes_in_window"] = sum(a != b for a, b in zip(gate, gate[1:]))
        out["executed_before_effect"] = sum(
            spec.window[0] <= _t(r["decided_at"], start) < lo for r in executed)
        # an ablation without the Hard Gate executes on the invalid snapshots: the fault
        # took effect when the twin marked them invalid, whatever was decided on them
        invalid = [r for r in inside
                   if ((r.get("twin_state") or {}).get("quality") or {}).get("valid") is False]
        out["invalid_snapshots_in_window"] = len(invalid)
        out["fault_took_effect"] = out["invalid_in_window"] > 0 or bool(invalid)
        ok = out["executed_in_window"] == 0 and out["fault_took_effect"]
        if spec.dst_step is not None:
            cid = spec.dst_step[0]
            to_step = [r for r in inside if r.get("status") in EXECUTED and (
                r.get("selected") or {}).get("target_controller") == cid]
            out[f"executed_to_{cid}_in_window"] = len(to_step)
            # what the twin believed (frozen value) next to what followed (30/11)
            out["to_step_decisions"] = [_belief(r, cid, start) for r in to_step]
        if spec.scenario == "d3":
            to_c3 = [r for r in executed if (r.get("selected") or {}).get(
                "target_controller") == "c3" and _t(r["decided_at"], start) >= lo]
            out["executed_to_c3"] = len(to_c3)
            ok = ok and not to_c3
        out["pass"] = ok
        return out
    if spec.scenario in ("d4", "d6", "d6v"):
        mig = [e for e in events if e.get("action") == "migrate"]
        post = [e for e in events if e.get("action") == "post_check"]
        out["http_status"] = mig[0].get("http_status") if mig else None
        out["migration_status"] = mig[0].get("status") if mig else None
        source = mig[0].get("source") if mig else None
        state = post[-1] if post else {}
        out["owner_after"] = state.get("owner")
        out["locked_after"] = state.get("locked_switches")
        if spec.scenario == "d6v":
            out["killed_during_delay"] = any(e.get("action") == "signal" and e.get(
                "during_verification_delay") for e in events)
        out["pass"] = bool(mig and out["migration_status"] == "RESTORED"
                           and out["owner_after"] == source and not out["locked_after"]
                           and out.get("killed_during_delay", True))
        return out
    if spec.scenario == "d5":
        codes = sorted(int(e["http_status"]) for e in events
                       if e.get("action") == "migrate" and e.get("http_status") is not None)
        out["http_statuses"] = codes
        out["pass"] = len(codes) == 2 and codes.count(409) == 1 and codes[0] == 200
        return out
    # d7: what the method did; Full must not make a destination overloaded
    post_u = [(r.get("actual_post") or {}).get("u_dst") for r in executed]
    known = [float(u) for u in post_u if isinstance(u, (int, float))]
    out["max_u_dst_post"] = max(known) if known else None
    out["overloaded_destinations"] = sum(u >= 1.0 for u in known)
    out["pass"] = out["overloaded_destinations"] == 0
    return out
