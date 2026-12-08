"""Decision pipeline of the orchestrator (Week 13, Day 4-5).

POST /api/v1/twin/decision/evaluate: funnel raw -> eligible -> safe of the current
snapshot (read-only). POST /decision/plan adds ranking and returns the selected action
without executing it (dry run). POST /decision/execute revalidates the selected action
on the latest state and hands it to the migration executor (role request, barrier,
verification, rollback stay there). Every plan/execute writes one decision record.
"""

from __future__ import annotations

import dataclasses
import os
import random
import time
from collections import Counter, OrderedDict
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from threading import RLock
from typing import Any, Callable

from src.experiments.migration.schema import MigrationAction
from src.orchestrator.current_state import CurrentStateStore
from src.orchestrator.forecast_service import OK
from src.orchestrator.transaction_manager import TransactionManager
from src.schemas.decision import (
    ACTIVE_TRANSACTION_CONFLICT,
    COOLDOWN_ACTIVE,
    INVALID_SNAPSHOT,
    EvaluatedCandidate,
    MigrationCandidate,
    SafetyDecision,
)
from src.schemas.twin import TwinState
from src.twin.calibration.feedback import OutcomeMargin
from src.twin.calibration.online_margin import TrackerConfig
from src.twin.decision import closed_loop as cl
from src.twin.decision import heuristic
from src.twin.decision.candidate_generator import CandidateGeneration, generate_candidates
from src.twin.decision.candidate_precheck import PrecheckContext, PrecheckResult, precheck_all
from src.twin.decision.decision_context import DRY_RUN, EXECUTE, DecisionContext
from src.twin.decision.methods import MethodSpec, load_method
from src.twin.decision.ranking import (
    NO_SAFE_ACTION,
    RAW_NAMES,
    RankingContext,
    rank_candidates,
)
from src.twin.decision.ranking_policy import RankingPolicy, load_ranking_policy
from src.twin.decision.safety_gate import GateContext, SafetyGate
from src.twin.decision.safety_policy import SafetyPolicy, load_safety_policy


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


def _ms(started: float) -> float:
    return (time.perf_counter() - started) * 1000.0


@dataclass
class _Pipeline:
    """Everything one evaluation produced, before it is turned into a payload."""

    at_risk: list[str]
    risk: dict[str, bool | None]
    roles: Any
    now: datetime
    generated: CandidateGeneration
    precheck: list[PrecheckResult]
    eligible: list[MigrationCandidate]
    outcome: dict[str, Any]
    decisions: dict[str, SafetyDecision]
    t_candidate: float
    t_outcome: float
    t_safety: float


# Oracle F (methods.forced_rank): every decision after the one migration of the episode,
# and the first selection when fewer than k beneficial safe candidates exist.
ONE_SHOT_DONE = "ONE_SHOT_DONE"
RANK_UNAVAILABLE = "RANK_UNAVAILABLE"

# executor(switch_id, target_controller, simulate_failure) -> body of POST /migrations
Executor = Callable[[str, str, str], dict[str, Any]]


class DecisionService:
    def __init__(
        self,
        store: CurrentStateStore,
        forecast_payload: Callable[[], dict[str, Any]],
        predictor: Any,
        transactions: TransactionManager,
        policy: SafetyPolicy | None = None,
        clock: Callable[[], datetime] = _utc_now,
        ranking_policy: RankingPolicy | None = None,
        loop_config: cl.ClosedLoopConfig | None = None,
        executor: Executor | None = None,
        record_root: Path | None = None,
        method: MethodSpec | None = None,
        seed: int | None = None,
    ) -> None:
        self.store = store
        self.forecast_payload = forecast_payload
        self.transactions = transactions
        # Campaign method (configs/decision/methods.yaml); default = the pipeline as before.
        self.method = method or load_method()
        self.policy = policy or load_safety_policy()
        if self.method.cooldown_seconds is not None:  # ablation: cooldown = 0
            self.policy = dataclasses.replace(self.policy, cooldown_seconds=dataclasses.replace(
                self.policy.cooldown_seconds, value=self.method.cooldown_seconds,
                source=f"method {self.method.name}"))
        if self.method.cooldown_mode == "state":  # v2: readiness replaces the fixed 37 s
            self.policy = dataclasses.replace(self.policy, cooldown_seconds=dataclasses.replace(
                self.policy.cooldown_seconds, value=0.0,
                source=f"method {self.method.name}: state-aware cooldown"))
        if not self.method.destination_risk:  # ablation Gate-no-risk
            self.policy = dataclasses.replace(self.policy, reject_if_destination_at_risk=False)
        fb = self.method.feedback
        self.outcome_margin = OutcomeMargin(predictor, self.method.margins,
                                            TrackerConfig(fb.alpha, fb.gamma_outcome))
        self.predictor: Any = self.outcome_margin
        # Random ranking (ablation) is seeded per episode: NDT_EPISODE_SEED or ``seed``.
        self.rng = random.Random(seed if seed is not None
                                 else int(os.environ.get("NDT_EPISODE_SEED") or 0))
        self.gate = SafetyGate(self.policy)
        self.clock = clock
        self.ranking_policy = ranking_policy or load_ranking_policy()
        self.loop_config = loop_config or cl.load_config()
        self.executor = executor
        self.enabled = self.loop_config.enabled
        self.record_root = record_root  # None = records stay in memory (tests)
        self._lock = RLock()  # serializes decisions (a migration may run inside it)
        self._state_lock = RLock()  # cache and pending windows; never held during I/O waits
        self._cache: OrderedDict[str, dict[str, Any]] = OrderedDict()
        self._pending: list[cl.PostWindow] = []
        self._one_shot_done = False  # oracle F: the episode's one migration happened
        # State-aware cooldown (v2): Hard-Gate-valid snapshots since the transaction that
        # finished at _post_since, and when each switch was last moved.
        self._post_since: datetime | None = None
        self._post_valid = 0
        self._moved_at: dict[str, datetime] = {}
        self._confounded: set[str] = set()  # decision ids whose outcome window was disturbed

    @staticmethod
    def _not_ready(reason: str, detail: Any = None) -> dict[str, Any]:
        return {"status": "NOT_READY", "reason": reason, "detail": detail}

    @staticmethod
    def _risk(forecast: dict[str, Any]) -> dict[str, bool | None]:
        """Risk per controller; a controller without a READY forecast is unknown (None)."""
        return {
            str(item["controller_id"]): (
                item.get("overload_risk") if item.get("status") == "READY" else None
            )
            for item in forecast.get("controllers", [])
        }

    def _pipeline(self, twin: TwinState, forecast: dict[str, Any]) -> _Pipeline:
        """Candidates, pre-check, outcome and Safety Gate on ONE pinned snapshot."""
        risk = self._risk(forecast)
        at_risk = sorted(cid for cid, value in risk.items() if value is True)
        now = self.clock()
        roles = self.store.role_matrix()
        last = self.transactions.last_finished_at()

        started = time.perf_counter()
        generated = generate_candidates(twin, at_risk, now)
        precheck = precheck_all(
            generated.candidates,
            twin,
            PrecheckContext(
                at_risk=frozenset(at_risk),
                role_matrix=roles,
                locked_switches=frozenset(self.transactions.locked_switches()),
                last_migration_finished_at=last,
                cooldown_seconds=self.policy.cooldown_seconds.value,
                now=now,
                cooling_switches=self._cooling(now),
            ),
        )
        t_candidate = _ms(started)
        eligible = [c for c, r in zip(generated.candidates, precheck) if r.eligible]

        started = time.perf_counter()
        actions = [
            MigrationAction("MIGRATE", c.source_controller, c.target_controller, c.switch_id)
            for c in eligible
        ]
        predictions = (
            self.predictor.predict_batch(twin.to_dict(), actions, observe=False)
            if actions
            else []
        )
        t_outcome = _ms(started)
        outcome = {c.candidate_id: p for c, p in zip(eligible, predictions)}

        started = time.perf_counter()
        elapsed = None if last is None else max(0.0, (now - last).total_seconds())
        active = self.transactions.active_count() >= 1  # policy: one transaction per cycle
        decisions: dict[str, SafetyDecision] = {}
        for cand in eligible:
            dst_role = roles.get((cand.switch_id, cand.target_controller)) or {}
            decisions[cand.candidate_id] = self.gate.evaluate(
                cand,
                outcome[cand.candidate_id],
                GateContext(
                    # ablation full_no_hard_gate: the check sees every snapshot as valid
                    snapshot_valid=twin.quality.valid or not self.method.hard_gate,
                    destination_connected=dst_role.get("connected") is True,
                    active_transaction=active,
                    seconds_since_last_migration=elapsed,
                    destination_forecast_risk=risk.get(cand.target_controller),
                    quality_score=twin.quality.quality_score,
                    consistency_score=twin.quality.consistency_score,
                ),
            )
        t_safety = _ms(started)
        return _Pipeline(at_risk, risk, roles, now, generated, precheck, eligible, outcome,
                         decisions, t_candidate, t_outcome, t_safety)

    @staticmethod
    def _entries(run: _Pipeline) -> list[dict[str, Any]]:
        entries = []
        for cand, pre in zip(run.generated.candidates, run.precheck):
            decision = run.decisions.get(cand.candidate_id)
            result = run.outcome.get(cand.candidate_id)
            entries.append(
                {
                    "candidate": cand.to_dict(),
                    "precheck": pre.to_dict(),
                    "outcome_status": getattr(result, "status", None),
                    "outcome_reason": getattr(result, "reason", None),
                    "safety": decision.to_dict() if decision is not None else None,
                    "safe": decision is not None and decision.safe,
                }
            )
        return entries

    @staticmethod
    def _rejections(run: _Pipeline) -> dict[str, dict[str, int]]:
        return {
            "precheck": dict(Counter(x for r in run.precheck for x in r.reasons)),
            "safety": dict(Counter(x for d in run.decisions.values() for x in d.failed_checks)),
        }

    def evaluate(self) -> dict[str, Any]:
        """Body of POST /api/v1/twin/decision/evaluate. Read-only."""
        twin = self.store.twin_state()
        if twin is None:
            return self._not_ready("NO_TWIN_STATE")
        forecast = self.forecast_payload()
        if forecast.get("status") != OK:
            return self._not_ready("FORECAST_NOT_READY", forecast.get("status"))
        if forecast.get("snapshot_id") != twin.snapshot_id:
            return self._not_ready("FORECAST_SNAPSHOT_MISMATCH", forecast.get("snapshot_id"))
        run = self._pipeline(twin, forecast)
        return {
            "status": "OK",
            "snapshot_id": twin.snapshot_id,
            "policy_version": self.policy.version,
            "forecast_model_version": forecast.get("model_version"),
            "at_risk": run.at_risk,
            "funnel": {
                "raw": len(run.generated.candidates),
                "eligible": len(run.eligible),
                "safe": sum(1 for d in run.decisions.values() if d.safe),
                "dropped": len(run.generated.dropped),
            },
            "dropped": [list(item) for item in run.generated.dropped],
            "rejections": self._rejections(run),
            "candidates": self._entries(run),
            "timings_ms": {"t_candidate": run.t_candidate, "t_outcome": run.t_outcome,
                           "t_safety": run.t_safety},
        }

    # ------------------------------------------------------------------ closed loop
    def set_enabled(self, enabled: bool) -> dict[str, Any]:
        """Kill switch: False stops every plan/execute before any work."""
        self.enabled = bool(enabled)
        return {"enabled": self.enabled}

    def plan(self, scenario: str = "unlabelled") -> dict[str, Any]:
        """Body of POST /decision/plan: the selected action, nothing executed."""
        return self._decide(DRY_RUN, scenario, "none")

    def execute(self, scenario: str = "unlabelled", simulate_failure: str = "none") -> dict[str, Any]:
        """Body of POST /decision/execute: plan, revalidate, then the migration executor."""
        return self._decide(EXECUTE, scenario, simulate_failure)

    def on_twin_state(self, twin_state: dict[str, Any]) -> None:
        """Telemetry hook: completes the observed outcome of committed migrations."""
        with self._state_lock:
            self._count_post_state(twin_state)
            for window in list(self._pending):
                actual = window.observe(twin_state)
                if actual is None:
                    continue
                self._pending.remove(window)
                record = self._cache.get(window.decision_id)
                if record is not None:
                    record["actual_post"] = actual
                    selected = record.get("selected") or {}
                    confounded = window.decision_id in self._confounded
                    if confounded:  # v2: another migration moved src/dst inside the window
                        self._confounded.discard(window.decision_id)
                        record["actual_post"] = {**actual, "confounded": True}
                    elif selected.get("selector") != "heuristic":  # feedback: m_U
                        covered = self.outcome_margin.observe_outcome(
                            selected.get("predicted_dst_utilization"), actual.get("u_dst"))
                        record["margin_feedback"] = {
                            "covered": covered, **self.outcome_margin.to_dict()}
                    self._save(record)

    # ------------------------------------------------------------- v2 cooldown (06/12)
    def _count_post_state(self, twin_state: dict[str, Any]) -> None:
        """Valid snapshots created after the last finished transaction (state cooldown)."""
        if self.method.cooldown_mode != "state":
            return
        last = self.transactions.last_finished_at()
        if last != self._post_since:
            self._post_since, self._post_valid = last, 0
        if last is None or (twin_state.get("quality") or {}).get("valid") is not True:
            return
        if cl._time(twin_state["created_at"]) >= last:
            self._post_valid += 1

    def _post_state_wait(self) -> str | None:
        """Why the next migration must wait (state cooldown), or None when it may go."""
        if self.method.cooldown_mode != "state":
            return None
        need = int(self.method.post_valid_snapshots or 0)
        with self._state_lock:
            last = self.transactions.last_finished_at()
            if last is None:
                return None
            seen = self._post_valid if last == self._post_since else 0
        return None if seen >= need else f"post-state {seen}/{need} valid snapshots"

    def _cooling(self, now: datetime) -> frozenset[str]:
        """Switches moved less than switch_cooldown_seconds ago (state cooldown)."""
        limit = self.method.switch_cooldown_seconds
        if self.method.cooldown_mode != "state" or not limit:
            return frozenset()
        with self._state_lock:
            return frozenset(s for s, at in self._moved_at.items()
                             if (now - at).total_seconds() < limit)

    def _save(self, record: dict[str, Any]) -> None:
        with self._state_lock:
            self._cache[record["decision_id"]] = record
            self._cache.move_to_end(record["decision_id"])
            while len(self._cache) > self.loop_config.max_cached_decisions:
                self._cache.popitem(last=False)
            if self.record_root is not None:
                cl.write_record(self.record_root, record)

    def _decide(self, mode: str, scenario: str, simulate_failure: str) -> dict[str, Any]:
        with self._lock:  # one decision at a time: a second request waits, then replays
            twin = self.store.twin_state()
            if twin is None:
                return self._not_ready("NO_TWIN_STATE")
            ctx = DecisionContext.pin(mode, scenario, twin.snapshot_id, twin.created_at,
                                      self.clock())
            with self._state_lock:
                cached = self._cache.get(ctx.decision_id)
            if cached is not None:
                return {**cached, "idempotent_replay": True}
            record = self._run_decision(ctx, twin, simulate_failure)
            self._save(record)
            return record

    def _base_record(self, ctx: DecisionContext, twin: TwinState) -> dict[str, Any]:
        return {
            **ctx.to_dict(),
            "loop_version": self.loop_config.version,
            "method": self.method.name,
            "methods_version": self.method.version,
            "safety_policy_version": self.policy.version,
            "ranking_policy_version": self.ranking_policy.version,
            "status": cl.NOT_READY,
            "detail": None,
            "timings_ms": {},
            "collection_latency_ms": max(
                (c.collection_latency_ms for c in twin.controllers), default=None
            ),
            "funnel": {"raw": 0, "eligible": 0, "evaluated": 0, "safe": 0},
            "reasons": {},
            "at_risk": [],
            "selected": None,
            "ranking": None,
            "candidates": [],
            "revalidation": None,
            "transaction": None,
            "actual_post": None,
            "twin_state": twin.to_dict(),
        }

    def _run_decision(self, ctx: DecisionContext, twin: TwinState,
                      simulate_failure: str) -> dict[str, Any]:
        record = self._base_record(ctx, twin)

        def stop(status: str, detail: Any = None, reasons: dict[str, int] | None = None) -> dict[str, Any]:
            record.update(status=status, detail=detail)
            if reasons:
                record["reasons"] = reasons
            return record

        if not self.enabled:
            return stop(cl.KILL_SWITCH)
        # A transaction in flight is the most specific reason to do nothing: checked before
        # the Hard Gate, because the snapshots taken during a role change are often invalid.
        if self.transactions.active_count() >= 1:
            return stop(cl.DEFERRED, reasons={ACTIVE_TRANSACTION_CONFLICT: 1})
        if self.method.forced_rank is not None and self._one_shot_done:
            return stop(ONE_SHOT_DONE, f"method {self.method.name}: one migration per episode")
        # Hard Gate: nothing runs on an invalid snapshot (ablation full_no_hard_gate: off)
        if not twin.quality.valid and self.method.hard_gate:
            return stop(INVALID_SNAPSHOT, reasons={INVALID_SNAPSHOT: 1})
        if not self.method.migrates:  # Static baseline: same records, never an action
            return stop(cl.NO_RISK, f"method {self.method.name}: never migrates")
        forecast: dict[str, Any] = {}
        if self.method.trigger == "measured":  # Threshold baseline: measured U, no forecast
            started = time.perf_counter()
            level = self.method.trigger_utilization
            risk: dict[str, bool | None] = {c.controller_id: c.utilization >= level
                                            for c in twin.controllers}
        else:
            forecast = self.forecast_payload()
            record["forecast_snapshot_id"] = forecast.get("snapshot_id")
            record["forecast_model_version"] = forecast.get("model_version")
            if forecast.get("status") != OK:
                return stop(cl.NOT_READY, f"FORECAST_NOT_READY:{forecast.get('status')}")
            if forecast.get("snapshot_id") != twin.snapshot_id:
                return stop(cl.NOT_READY, "FORECAST_SNAPSHOT_MISMATCH")
            record["timings_ms"]["forecast"] = float(forecast.get("service_time_ms") or 0.0)
            started = time.perf_counter()
            risk = self._risk(forecast)
        at_risk = sorted(cid for cid, value in risk.items() if value is True)
        record["timings_ms"]["risk"] = _ms(started)
        record["at_risk"] = at_risk
        if not at_risk:
            return stop(cl.NO_RISK)
        last = self.transactions.last_finished_at()
        elapsed = None if last is None else max(0.0, (ctx.decided_at - last).total_seconds())
        cooldown = self.policy.cooldown_seconds.value
        if cooldown is not None and elapsed is not None and elapsed < cooldown:
            return stop(cl.DEFERRED, f"cooldown {elapsed:.1f}/{cooldown:.0f} s",
                        {COOLDOWN_ACTIVE: 1})
        wait = self._post_state_wait()
        if wait is not None:
            return stop(cl.DEFERRED, wait, {COOLDOWN_ACTIVE: 1})

        if self.method.selector == "heuristic":
            return self._heuristic(record, ctx, twin, at_risk, simulate_failure, stop)
        run = self._pipeline(twin, forecast)
        items: list[tuple[SafetyDecision, EvaluatedCandidate | None]] = []
        for cand in run.eligible:
            prediction = run.outcome[cand.candidate_id]
            evaluated = None
            if getattr(prediction, "status", None) == "READY":
                try:
                    evaluated = EvaluatedCandidate.from_prediction(cand, prediction)
                except ValueError:
                    evaluated = None
            items.append((run.decisions[cand.candidate_id], evaluated))
        started = time.perf_counter()
        limit = self.policy.utilization_safe_limit.value
        ranking = rank_candidates(
            items,
            RankingContext(
                controller_utilization={c.controller_id: c.utilization for c in twin.controllers},
                utilization_limit=float(limit if limit is not None else 1.0),
            ),
            self.ranking_policy,
        )
        if self.method.ranking == "random" and ranking.selected_candidate_id is not None:
            # Ablation: any beneficial safe candidate, uniformly (seeded per episode); the
            # NO_MIGRATION rule (nothing safe / nothing beneficial) is kept as it is.
            pool = [r for r in ranking.ranked if all(
                getattr(r, RAW_NAMES[m]) > 0 for m in self.ranking_policy.require_positive)]
            ranking = dataclasses.replace(ranking,
                                          selected_candidate_id=self.rng.choice(pool).candidate_id)
        rejections = self._rejections(run)
        reasons = Counter(rejections["precheck"])
        reasons.update(rejections["safety"])
        record["timings_ms"].update(candidate=run.t_candidate, outcome=run.t_outcome,
                                    safety=run.t_safety, ranking=_ms(started))
        record.update(
            funnel={"raw": len(run.generated.candidates), "eligible": len(run.eligible),
                    "evaluated": sum(1 for _, e in items if e is not None),
                    "safe": ranking.n_safe},
            reasons=dict(reasons),
            candidates=self._entries(run),
            ranking=ranking.to_dict(),
        )
        k = self.method.forced_rank
        if k is not None and ranking.selected_candidate_id is not None:
            # Oracle F: the k-th beneficial safe candidate, in ranking order (k = 1 is the
            # policy's own choice); fewer than k ends the episode's one shot without a move.
            pool = [r for r in ranking.ranked if all(
                getattr(r, RAW_NAMES[m]) > 0 for m in self.ranking_policy.require_positive)]
            record["oracle"] = {"forced_rank": k, "pool_size": len(pool),
                                "pool": [r.candidate_id for r in pool]}
            if len(pool) < k:
                if ctx.mode == EXECUTE:
                    self._one_shot_done = True
                return stop(RANK_UNAVAILABLE, f"{len(pool)} beneficial safe candidates < {k}")
            ranking = dataclasses.replace(ranking, selected_candidate_id=pool[k - 1].candidate_id)
            record["ranking"] = ranking.to_dict()
        if ranking.selected_candidate_id is None:
            return stop(ranking.status)
        chosen = next(r for r in ranking.ranked if r.candidate_id == ranking.selected_candidate_id)
        candidate = next(c for c in run.eligible if c.candidate_id == chosen.candidate_id)
        decision = run.decisions[chosen.candidate_id]
        record["selected"] = {
            "candidate_id": chosen.candidate_id, "switch_id": chosen.switch_id,
            "source_controller": chosen.source_controller,
            "target_controller": chosen.target_controller,
            "total_score": chosen.total_score,
            "predicted_src_utilization": chosen.predicted_src_utilization,
            "predicted_dst_utilization": chosen.predicted_dst_utilization,
            "predicted_imbalance": chosen.predicted_imbalance,
            "utilization_margin": decision.utilization_margin,
        }
        if ctx.mode == DRY_RUN:
            return stop(cl.SELECTED)
        result = self._execute_selected(record, candidate, simulate_failure, stop)
        if k is not None and result["status"] in (cl.COMMITTED, cl.RESTORED, cl.FAILED):
            self._one_shot_done = True
        return result

    def _heuristic(self, record: dict[str, Any], ctx: DecisionContext, twin: TwinState,
                   at_risk: list[str], simulate_failure: str,
                   stop: Callable[..., dict[str, Any]]) -> dict[str, Any]:
        """Threshold / Forecast-only: same candidates and pre-check as the pipeline, then
        the heaviest switch to the least loaded destination with a room check (heuristic.py);
        no outcome model, no Safety Gate, no ranking."""
        started = time.perf_counter()
        now = self.clock()
        generated = generate_candidates(twin, at_risk, now)
        precheck = precheck_all(generated.candidates, twin, PrecheckContext(
            at_risk=frozenset(at_risk), role_matrix=self.store.role_matrix(),
            locked_switches=frozenset(self.transactions.locked_switches()),
            last_migration_finished_at=self.transactions.last_finished_at(),
            cooldown_seconds=self.policy.cooldown_seconds.value, now=now,
            cooling_switches=self._cooling(now)))
        eligible = [c for c, r in zip(generated.candidates, precheck) if r.eligible]
        capacity = {c.controller_id: c.safe_capacity_pps for c in twin.controllers}
        choice = heuristic.choose(eligible, capacity, self.method.room_limit)
        record["timings_ms"]["candidate"] = _ms(started)
        record["funnel"] = {"raw": len(generated.candidates), "eligible": len(eligible),
                            "evaluated": 0, "safe": 0}
        record["reasons"] = dict(Counter(x for r in precheck for x in r.reasons))
        if choice.candidate is None:
            return stop(NO_SAFE_ACTION, f"heuristic: {choice.reason}",
                        {**record["reasons"], str(choice.reason): 1})
        cand = choice.candidate
        record["selected"] = {
            "candidate_id": cand.candidate_id, "switch_id": cand.switch_id,
            "source_controller": cand.source_controller,
            "target_controller": cand.target_controller, "total_score": None,
            "predicted_src_utilization": choice.predicted_src_utilization,
            "predicted_dst_utilization": choice.predicted_dst_utilization,
            "predicted_imbalance": None, "utilization_margin": None,
            "selector": "heuristic",
        }
        if ctx.mode == DRY_RUN:
            return stop(cl.SELECTED)
        return self._execute_selected(record, cand, simulate_failure, stop)

    def _mark_confounded(self, candidate: MigrationCandidate) -> None:
        """Outcome windows still open on the controllers this migration moves load between
        are no clean label any more: they keep their actual_post, without m_U feedback."""
        moved = {candidate.source_controller, candidate.target_controller}
        with self._state_lock:
            for window in self._pending:
                if moved & {window.source, window.target}:
                    self._confounded.add(window.decision_id)

    def _execute_selected(self, record: dict[str, Any], candidate: MigrationCandidate,
                          simulate_failure: str, stop: Callable[..., dict[str, Any]]) -> dict[str, Any]:
        """Revalidate on the latest state, then run the migration executor once."""
        started = time.perf_counter()
        latest = self.store.twin_state() or None
        forecast = self.forecast_payload()
        dst_risk: bool | None = None
        if latest is not None and forecast.get("status") == OK and (
            forecast.get("snapshot_id") == latest.snapshot_id
        ):
            dst_risk = self._risk(forecast).get(candidate.target_controller)
        if not self.method.destination_risk:  # ablation Gate-no-risk
            dst_risk = None
        last = self.transactions.last_finished_at()
        now = self.clock()
        elapsed = None if last is None else max(0.0, (now - last).total_seconds())
        problems: tuple[str, ...] = (INVALID_SNAPSHOT,)
        if latest is not None:
            problems = cl.revalidate(
                candidate, latest, self.store.role_matrix(), dst_risk,
                self.transactions.active_count() >= 1, elapsed,
                self.policy.cooldown_seconds.value,
            )
            if not self.method.hard_gate:  # ablation: an invalid snapshot is no reason
                problems = tuple(p for p in problems if p != INVALID_SNAPSHOT)
            if COOLDOWN_ACTIVE not in problems and (
                    self._post_state_wait() is not None
                    or candidate.switch_id in self._cooling(now)):
                problems = (*problems, COOLDOWN_ACTIVE)
        record["timings_ms"]["revalidation"] = _ms(started)
        record["revalidation"] = {
            "snapshot_id": latest.snapshot_id if latest is not None else None,
            "passed": not problems, "reasons": list(problems),
        }
        if problems:
            return stop(cl.ABORT_STALE_DECISION, reasons={**record["reasons"],
                                                         **{p: 1 for p in problems}})
        if self.executor is None:
            return stop(cl.FAILED, "no migration executor configured")
        if self.method.cooldown_mode == "state":
            self._mark_confounded(candidate)
        try:
            result = self.executor(candidate.switch_id, candidate.target_controller,
                                   simulate_failure)
        except Exception as exc:  # executor errors are recorded, never raised to the loop
            return stop(cl.FAILED, f"{type(exc).__name__}: {getattr(exc, 'detail', exc)}")
        tx = result.get("transaction") or {}
        duration = None
        if tx.get("started_at") and tx.get("finished_at"):
            finished = datetime.fromisoformat(tx["finished_at"])
            duration = (finished - datetime.fromisoformat(tx["started_at"])).total_seconds()
        status = str(result.get("status"))
        record["transaction"] = {
            "transaction_id": tx.get("transaction_id"), "status": status,
            "duration_s": duration, "failure_reason": result.get("failure_reason"),
            "simulate_failure": simulate_failure,
        }
        if status == cl.COMMITTED and tx.get("finished_at"):
            with self._state_lock:
                self._moved_at[candidate.switch_id] = datetime.fromisoformat(tx["finished_at"])
                self._pending.append(cl.PostWindow(
                    record["decision_id"], candidate.source_controller,
                    candidate.target_controller, datetime.fromisoformat(tx["finished_at"]),
                    self.loop_config.post_settle_seconds,
                    self.loop_config.post_window_valid_snapshots,
                ))
        return stop(status if status in (cl.COMMITTED, cl.RESTORED) else cl.FAILED)
