"""Runtime what-if predictor for the post-migration outcome (Week 12, Day 2-3).

TwinState (dict from GET /api/v1/twin/state) + MigrationAction
    -> PostMigrationOutcomePrediction

    observe the snapshot (last 5 consecutive valid snapshots, ``history.py``)
    -> fail-closed checks (reasons below)
    -> build_features (the training function) -> Analytical (load conservation)
    -> residual models -> Hybrid = max(0, Analytical + residual)
    -> r95_post and i_post derived -> uncertainty margins m_U, m_R attached

Every case that must stop the prediction returns NOT_READY with a reason and leaves
the numbers as None (a missing value is never replaced by 0). There is no ``safe``
field: the Safety Gate is Week 13.

Artifact contract read here (data/models/outcome/post-migration-v1/, plan section 46):
``feature_schema.json`` (``model_features``), ``model_card.json`` (``hybrid_family``:
random_forest or xgboost), ``residual_models/`` (files written by ``hybrid.save``),
``uncertainty_margin.json`` (``m_U``, ``m_R``), ``training_manifest.json``.
"""

from __future__ import annotations

import json
import math
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Mapping, Sequence

from sklearn.ensemble import RandomForestRegressor

from src.experiments.migration.schema import MigrationAction
from src.twin.outcome import analytical, hybrid, residual, trainer
from src.twin.outcome.features import (
    CANDIDATE_FEATURES,
    ActionSpec,
    build_features,
    is_forbidden,
)
from src.twin.outcome.history import OutcomeHistory
from src.twin.outcome.targets import BASE_TARGETS

READY = "READY"
NOT_READY = "NOT_READY"

MODEL_NAME = "post-migration-outcome"
MODEL_VERSION = "post-migration-v1"
# Artifacts this runtime accepts (same feature and target schemas, one per testbed):
# post-migration-v1 = 2C20S (capacity-v4), post-migration-v2 = 4C40S retrain (25/11,
# migration-outcome-4c-noprobe-v1, capacity v5_noprobe). Which one runs is set by the
# artifact_dir of the orchestrator's outcome runtime config (NDT_OUTCOME_CONFIG).
SUPPORTED_MODEL_VERSIONS: tuple[str, ...] = ("post-migration-v1", "post-migration-v2")
FEATURE_SCHEMA = "outcome-features-v1"
TARGET_SCHEMA = "outcome-targets-v1"

INVALID_SNAPSHOT = "INVALID_SNAPSHOT"
INVALID_ACTION = "INVALID_ACTION"
INSUFFICIENT_HISTORY = "INSUFFICIENT_HISTORY"
SWITCH_NOT_OWNED_BY_SOURCE = "SWITCH_NOT_OWNED_BY_SOURCE"
MISSING_SWITCH_TELEMETRY = "MISSING_SWITCH_TELEMETRY"
MISSING_CAPACITY = "MISSING_CAPACITY"
MISSING_FEATURE = "MISSING_FEATURE"
ARTIFACT_MISSING = "ARTIFACT_MISSING"
ARTIFACT_SCHEMA_MISMATCH = "ARTIFACT_SCHEMA_MISMATCH"
CAPACITY_VERSION_MISMATCH = "CAPACITY_VERSION_MISMATCH"

# Files and folders of data/models/outcome/post-migration-v1/ (plan section 46).
ARTIFACT_ENTRIES: tuple[str, ...] = (
    "analytical_config.json",
    "direct_model",
    "hybrid_model",
    "residual_models",
    "feature_schema.json",
    "target_schema.json",
    "hyperparameters.json",
    "validation_metrics.json",
    "test_metrics.json",
    "per_workload_metrics.json",
    "uncertainty_margin.json",
    "inference_latency.json",
    "training_manifest.json",
    "model_card.json",
)


@dataclass(frozen=True)
class PostMigrationOutcomePrediction:
    """Plan section 50. Numbers are None (never 0) when status is NOT_READY."""

    snapshot_id: str
    switch_id: str
    source_controller: str
    target_controller: str
    model_name: str
    model_version: str
    predicted_src_utilization: float | None = None
    predicted_dst_utilization: float | None = None
    predicted_src_response_p95_ms: float | None = None
    predicted_dst_response_p95_ms: float | None = None
    predicted_worst_response_p95_ms: float | None = None
    predicted_imbalance: float | None = None
    dst_utilization_margin: float | None = None
    response_margin_ms: float | None = None
    inference_time_ms: float | None = None
    quality_score: float | None = None
    consistency_score: float | None = None
    status: str = NOT_READY
    reason: str | None = None


def _positive(value: Any) -> bool:
    return (
        isinstance(value, (int, float))
        and not isinstance(value, bool)
        and math.isfinite(value)
        and value > 0
    )


def _non_negative(value: Any) -> bool:
    return (
        isinstance(value, (int, float))
        and not isinstance(value, bool)
        and math.isfinite(value)
        and value >= 0
    )


def artifact_problem(
    artifact_dir: Path | str | None, running_capacity_version: str | None
) -> str | None:
    """None when the artifact is usable, otherwise the NOT_READY reason."""
    if artifact_dir is None or not Path(artifact_dir).is_dir():
        return ARTIFACT_MISSING
    root = Path(artifact_dir)
    if any(not (root / entry).exists() for entry in ARTIFACT_ENTRIES):
        return ARTIFACT_SCHEMA_MISMATCH
    try:
        manifest = json.loads((root / "training_manifest.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return ARTIFACT_SCHEMA_MISMATCH
    if (
        not isinstance(manifest, dict)
        or manifest.get("model_version") not in SUPPORTED_MODEL_VERSIONS
        or manifest.get("feature_schema") != FEATURE_SCHEMA
        or manifest.get("target_schema") != TARGET_SCHEMA
    ):
        return ARTIFACT_SCHEMA_MISMATCH
    recorded = manifest.get("capacity_version")
    if running_capacity_version is None or recorded != running_capacity_version:
        return CAPACITY_VERSION_MISMATCH
    return None


@dataclass(frozen=True)
class _Runtime:
    model_version: str
    deployed_model: str          # hybrid_<rf|xgb> or direct_<rf|xgb> (model_card)
    models: dict[str, Any]
    features: tuple[str, ...]    # Hybrid features, or the model features for Direct
    m_u: float
    m_r: float

    def predict(self, rows: Sequence[Mapping[str, Any]]) -> dict[str, list[float]]:
        if self.deployed_model == ANALYTICAL:
            return trainer.with_derived(hybrid.analytical_base(rows))
        if self.deployed_model.startswith("direct_"):
            return trainer.predict_targets(self.models, rows, list(self.features))
        return hybrid.predict(self.models, rows, list(self.features))


def _read_json(path: Path) -> dict[str, Any]:
    data = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(data, dict):
        raise ValueError(f"{path.name} is not a JSON object")
    return data


def _margin(data: Mapping[str, Any], key: str) -> float:
    value = data[key]
    if not _non_negative(value):
        raise ValueError(f"uncertainty_margin.{key} must be a finite number >= 0, got {value!r}")
    return float(value)


ANALYTICAL = "analytical"


def _load_runtime(root: Path, override: str | None = None) -> _Runtime:
    """Models and margins of a usable artifact; ValueError/OSError/KeyError when broken.
    ``override="analytical"`` (campaign ablation "no learned part"): the Analytical model of
    the same artifact, with the margins calibrated for it on validation (by_model)."""
    schema = _read_json(root / "feature_schema.json")
    if schema.get("feature_schema") != FEATURE_SCHEMA:
        raise ValueError("feature_schema.json has another feature schema")
    model_features = [str(name) for name in schema["model_features"]]
    bad = [n for n in model_features if n not in CANDIDATE_FEATURES or is_forbidden(n)]
    if bad:
        raise ValueError(f"model features that build_features does not produce: {bad}")
    card = _read_json(root / "model_card.json")
    family = card.get("hybrid_family")
    if family not in trainer.FAMILIES:
        raise ValueError(f"model_card.hybrid_family must be one of {list(trainer.FAMILIES)}")
    # v1 artifacts deploy the Hybrid; post-migration-v2 (4C) deploys direct_rf, the lowest
    # validation S under the rule fixed before the test (25/11).
    deployed = str(card.get("deployed_model") or f"hybrid_{trainer.SHORT_NAMES[family]}")
    margin = _read_json(root / "uncertainty_margin.json")
    if override is not None:
        if override != ANALYTICAL:
            raise ValueError(f"unknown outcome override {override!r}")
        deployed = ANALYTICAL
        margin = {key: margin["by_model"][ANALYTICAL][key]["value"] for key in ("m_U", "m_R")}
    version = str(_read_json(root / "training_manifest.json")["model_version"])
    if version not in SUPPORTED_MODEL_VERSIONS:
        raise ValueError(f"training_manifest.model_version {version!r} is not supported")
    models: dict[str, Any] = {}
    features: tuple[str, ...] = ()
    if deployed == ANALYTICAL:
        pass
    elif deployed.startswith("direct_"):
        direct_family = card.get("direct_family")
        if direct_family not in trainer.FAMILIES:
            raise ValueError("model_card.direct_family must be one of "
                             f"{list(trainer.FAMILIES)} for a Direct artifact")
        models = trainer.load_models(root / "direct_model", str(direct_family), BASE_TARGETS,
                                     prefix="direct")
        features = tuple(model_features)
    elif deployed.startswith("hybrid_"):
        models = hybrid.load(root / "residual_models", str(family))
        features = tuple(residual.hybrid_features(model_features))
    else:
        raise ValueError(f"model_card.deployed_model {deployed!r}: Hybrid or Direct only")
    # Runtime predicts one row at a time: a forest saved with n_jobs=-1 would start a thread
    # pool on every call (25/11, VM: ~40 ms per forest, 169 ms per candidate for direct_rf).
    # Serial prediction gives the same values up to float rounding (~1e-16).
    for model in models.values():
        if isinstance(model, RandomForestRegressor):
            model.n_jobs = 1
    return _Runtime(
        model_version=version,
        deployed_model=deployed,
        models=models,
        features=features,
        m_u=_margin(margin, "m_U"),
        m_r=_margin(margin, "m_R"),
    )


class PostMigrationOutcomePredictor:
    def __init__(
        self,
        artifact_dir: Path | str | None = None,
        running_capacity_version: str | None = None,
        history: OutcomeHistory | None = None,
        override: str | None = None,
    ) -> None:
        self.override = override  # "analytical" = campaign ablation (methods.yaml)
        self.artifact_dir = artifact_dir
        self.running_capacity_version = running_capacity_version
        self.history = history if history is not None else OutcomeHistory()
        self.last_error: str | None = None  # detail of the last MISSING_FEATURE, for logs
        self._runtime: _Runtime | None = None

    @property
    def accept_invalid(self) -> bool:
        """Ablation full_no_hard_gate (30/11): predict on invalid snapshots too."""
        return self.history.accept_invalid

    @accept_invalid.setter
    def accept_invalid(self, value: bool) -> None:
        self.history.accept_invalid = bool(value)

    def observe(self, twin_state: Mapping[str, Any]) -> None:
        """Feed one TwinState to the history (call once per snapshot; duplicates are ignored)."""
        try:
            self.history.observe(twin_state)
        except ValueError:
            pass  # malformed snapshot: not stored; predict() reports INVALID_SNAPSHOT

    def predict(
        self, twin_state: Mapping[str, Any], action: MigrationAction, *, observe: bool = True
    ) -> PostMigrationOutcomePrediction:
        """What-if outcome of ``action`` on the state. Only the in-memory history changes.

        ``observe=False`` leaves the history alone: the orchestrator feeds it from the
        telemetry loop, and an older state read by a request must never be appended
        after a newer one (that would clear the history).
        """
        if observe:
            try:
                self.history.observe(twin_state)
            except ValueError:
                return self._not_ready(twin_state, action, INVALID_SNAPSHOT)
        reason = self._first_problem(twin_state, action)
        if reason is not None:
            return self._not_ready(twin_state, action, reason)
        runtime, reason = self._runtime_or_reason()
        if runtime is None:
            return self._not_ready(twin_state, action, reason or ARTIFACT_MISSING)
        assert action.switch_id is not None  # _first_problem rejected the other case
        return self._predict(twin_state, action, action.switch_id, runtime)

    def _first_problem(self, twin_state: Mapping[str, Any], action: MigrationAction) -> str | None:
        quality = twin_state.get("quality") or {}
        if quality.get("valid") is not True and not self.accept_invalid:
            return INVALID_SNAPSHOT
        if action.action_type != "MIGRATE" or not action.switch_id:
            return INVALID_ACTION
        if not self.history.ready():
            return INSUFFICIENT_HISTORY
        switch_id = action.switch_id
        owner = {
            str(item.get("switch_id")): str(item.get("owner_controller_id"))
            for item in twin_state.get("ownership") or []
        }
        if owner.get(switch_id) != action.source_controller:
            return SWITCH_NOT_OWNED_BY_SOURCE
        has_telemetry = any(
            str(row.get("switch_id")) == switch_id
            and str(row.get("controller_id")) == action.source_controller
            and _non_negative(row.get("control_load_share"))
            for row in twin_state.get("switches") or []
        )
        if not has_telemetry:
            return MISSING_SWITCH_TELEMETRY
        capacity_ok = {
            str(row.get("controller_id")): _positive(row.get("safe_capacity_pps"))
            for row in twin_state.get("controllers") or []
        }
        if not (
            capacity_ok.get(action.source_controller) and capacity_ok.get(action.target_controller)
        ):
            return MISSING_CAPACITY
        return None

    def _runtime_or_reason(self) -> tuple[_Runtime | None, str | None]:
        if self._runtime is not None:
            return self._runtime, None
        reason = artifact_problem(self.artifact_dir, self.running_capacity_version)
        if reason is not None:
            return None, reason
        try:
            self._runtime = _load_runtime(Path(str(self.artifact_dir)), self.override)
        except (OSError, ValueError, KeyError, TypeError):
            return None, ARTIFACT_SCHEMA_MISMATCH
        return self._runtime, None

    def predict_batch(
        self,
        twin_state: Mapping[str, Any],
        actions: Sequence[MigrationAction],
        *,
        observe: bool = True,
    ) -> list[PostMigrationOutcomePrediction]:
        """predict() for every action on one snapshot, with one model call per target.

        Same values and the same NOT_READY reasons as predict(state, a, observe=False) for
        each action after one observe. The inference_time_ms of a READY prediction is the
        batch wall time divided by the number of READY rows (Week 13, Day 2).
        """
        if observe:
            try:
                self.history.observe(twin_state)
            except ValueError:
                return [self._not_ready(twin_state, a, INVALID_SNAPSHOT) for a in actions]
        results: list[PostMigrationOutcomePrediction | None] = [None] * len(actions)
        pending: list[int] = []
        for i, action in enumerate(actions):
            reason = self._first_problem(twin_state, action)
            if reason is not None:
                results[i] = self._not_ready(twin_state, action, reason)
            else:
                pending.append(i)
        runtime, reason = self._runtime_or_reason() if pending else (None, None)
        if pending and runtime is None:
            for i in pending:
                results[i] = self._not_ready(twin_state, actions[i], reason or ARTIFACT_MISSING)
            pending = []
        start = time.perf_counter_ns()
        rows: list[dict[str, float]] = []
        ready: list[int] = []
        for i in pending:
            action = actions[i]
            assert action.switch_id is not None  # _first_problem rejected the other case
            try:
                rows.append(self._row(self.history.window(), action, action.switch_id))
                ready.append(i)
            except (ValueError, KeyError) as exc:
                self.last_error = str(exc)
                results[i] = self._not_ready(twin_state, action, MISSING_FEATURE)
        if ready and runtime is not None:
            try:
                out = runtime.predict(rows)
            except (ValueError, KeyError) as exc:
                self.last_error = str(exc)
                out = None
            elapsed_ms = (time.perf_counter_ns() - start) / 1e6 / len(ready)
            for k, i in enumerate(ready):
                action = actions[i]
                assert action.switch_id is not None
                if out is None:
                    results[i] = self._not_ready(twin_state, action, MISSING_FEATURE)
                    continue
                values = {name: float(series[k]) for name, series in out.items()}
                results[i] = self._from_values(
                    twin_state, action, action.switch_id, runtime, values, elapsed_ms
                )
        return [r for r in results if r is not None]

    @staticmethod
    def _row(window: Any, action: MigrationAction, switch_id: str) -> dict[str, float]:
        """Model features plus the four Analytical predictions of one action."""
        source, target = action.source_controller, action.target_controller
        spec = ActionSpec(switch_id, source, target)
        row: dict[str, float] = dict(build_features(window, spec))
        base = analytical.predict(analytical.inputs_from_window(window, spec, source, target))
        for name in BASE_TARGETS:
            row[f"{residual.ANALYTICAL_PREFIX}{name}"] = float(getattr(base, name))
        return row

    def _predict(
        self,
        twin_state: Mapping[str, Any],
        action: MigrationAction,
        switch_id: str,
        runtime: _Runtime,
    ) -> PostMigrationOutcomePrediction:
        start = time.perf_counter_ns()
        try:
            row = self._row(self.history.window(), action, switch_id)
            out = runtime.predict([row])
            values = {name: float(series[0]) for name, series in out.items()}
        except (ValueError, KeyError) as exc:
            self.last_error = str(exc)
            return self._not_ready(twin_state, action, MISSING_FEATURE)
        elapsed_ms = (time.perf_counter_ns() - start) / 1e6
        return self._from_values(twin_state, action, switch_id, runtime, values, elapsed_ms)

    def _from_values(
        self,
        twin_state: Mapping[str, Any],
        action: MigrationAction,
        switch_id: str,
        runtime: _Runtime,
        values: Mapping[str, float],
        elapsed_ms: float,
    ) -> PostMigrationOutcomePrediction:
        if not all(math.isfinite(v) for v in values.values()):
            self.last_error = "non-finite prediction"
            return self._not_ready(twin_state, action, MISSING_FEATURE)
        quality = twin_state.get("quality") or {}
        return PostMigrationOutcomePrediction(
            snapshot_id=str(twin_state.get("snapshot_id", "")),
            switch_id=switch_id,
            source_controller=action.source_controller,
            target_controller=action.target_controller,
            model_name=MODEL_NAME,
            model_version=runtime.model_version,
            predicted_src_utilization=values["u_src_post"],
            predicted_dst_utilization=values["u_dst_post"],
            predicted_src_response_p95_ms=values["r_src95_post"],
            predicted_dst_response_p95_ms=values["r_dst95_post"],
            predicted_worst_response_p95_ms=values["r95_post"],
            predicted_imbalance=values["i_post"],
            dst_utilization_margin=runtime.m_u,
            response_margin_ms=runtime.m_r,
            inference_time_ms=elapsed_ms,
            quality_score=quality.get("quality_score"),
            consistency_score=quality.get("consistency_score"),
            status=READY,
            reason=None,
        )

    @staticmethod
    def _not_ready(
        twin_state: Mapping[str, Any], action: MigrationAction, reason: str
    ) -> PostMigrationOutcomePrediction:
        quality = twin_state.get("quality") or {}
        return PostMigrationOutcomePrediction(
            snapshot_id=str(twin_state.get("snapshot_id", "")),
            switch_id=action.switch_id or "",
            source_controller=action.source_controller,
            target_controller=action.target_controller,
            model_name=MODEL_NAME,
            model_version=MODEL_VERSION,
            quality_score=quality.get("quality_score"),
            consistency_score=quality.get("consistency_score"),
            status=NOT_READY,
            reason=reason,
        )
