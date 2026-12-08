"""Decision methods of the campaign: Full, its ablations and the baselines (protocol 3-4).

A method is data (configs/decision/methods.yaml): what triggers a decision, how the action
is chosen, which outcome predictions and margins the Safety Gate sees, how safe candidates
are ranked, and the cooldown. DecisionService reads one MethodSpec; everything else (the
executor, one migration at a time, telemetry, records) is shared, so the methods differ
only where the protocol says they do.
"""
from __future__ import annotations

import os
from collections.abc import Mapping
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Any

import yaml

REPO_ROOT = Path(__file__).resolve().parents[3]
CONFIG_PATH = REPO_ROOT / "configs" / "decision" / "methods.yaml"
DEFAULT_METHOD = "ndt_no_feedback"

TRIGGERS = ("none", "measured", "forecast")
SELECTORS = ("heuristic", "pipeline")
OUTCOMES = ("model", "analytical")
MARGINS = ("fixed", "adaptive", "zero")
RANKINGS = ("policy", "random")
COOLDOWN_MODES = ("time", "state")


@dataclass(frozen=True)
class FeedbackConfig:
    alpha: float
    gamma_forecast: float
    gamma_outcome: float


@dataclass(frozen=True)
class MethodSpec:
    name: str
    trigger: str
    selector: str
    outcome: str
    margins: str
    ranking: str
    cooldown_seconds: float | None
    trigger_utilization: float
    room_limit: float
    feedback: FeedbackConfig
    version: str
    # Fault ablations (protocol 4.C, added 29/11): False removes the part with a version
    # that still runs. hard_gate: decisions, the forecaster and revalidation also use an
    # invalid snapshot. verification: the executor commits right after the role change.
    hard_gate: bool = True
    verification: bool = True
    # Oracle F (added 29/11): at the first decision with a beneficial safe candidate, take
    # the k-th of them in ranking order (k = forced_rank), then never migrate again.
    forced_rank: int | None = None
    # v2 (06/12, docs/evaluation-protocol-v1.md "v2"), each off by default (= v1):
    # recovery_streak: the twin is valid again after k valid snapshots in a row instead of
    # a twinning rate >= 0.95 over 60 s (TwinQualityAssessor.configure_recovery).
    recovery_streak: int | None = None
    # cooldown_mode "state": no fixed global cooldown; the next migration waits until
    # post_valid_snapshots Hard-Gate-valid snapshots followed the last finished transaction,
    # and a switch moved less than switch_cooldown_seconds ago is not a candidate. An
    # outcome window that another migration interrupts gives no feedback to m_U.
    cooldown_mode: str = "time"
    post_valid_snapshots: int | None = None
    switch_cooldown_seconds: float | None = None
    # destination_risk False (ablation Gate-no-risk): no destination-at-risk check in the
    # Safety Gate nor in the revalidation; every other check stays.
    destination_risk: bool = True

    def __post_init__(self) -> None:
        for value, allowed, field_name in (
                (self.trigger, TRIGGERS, "trigger"), (self.selector, SELECTORS, "selector"),
                (self.outcome, OUTCOMES, "outcome"), (self.margins, MARGINS, "margins"),
                (self.ranking, RANKINGS, "ranking")):
            if value not in allowed:
                raise ValueError(f"method {self.name}: {field_name} {value!r} not in {allowed}")
        if self.selector == "heuristic" and (self.outcome, self.margins, self.ranking) != (
                "model", "fixed", "policy"):
            raise ValueError(f"method {self.name}: a heuristic method uses no outcome, margin "
                             "or ranking option; keep the defaults")
        if self.cooldown_seconds is not None and self.cooldown_seconds < 0:
            raise ValueError(f"method {self.name}: cooldown_seconds must be >= 0")
        if not 0 < self.trigger_utilization <= 2 or not 0 < self.room_limit <= 2:
            raise ValueError(f"method {self.name}: trigger_utilization / room_limit out of range")
        if self.forced_rank is not None and (self.forced_rank < 1 or self.selector != "pipeline"
                                             or self.ranking != "policy"):
            raise ValueError(f"method {self.name}: forced_rank needs k >= 1, the pipeline "
                             "selector and policy ranking")
        if self.recovery_streak is not None and (isinstance(self.recovery_streak, bool)
                                                 or self.recovery_streak < 1):
            raise ValueError(f"method {self.name}: recovery_streak must be >= 1")
        if self.cooldown_mode not in COOLDOWN_MODES:
            raise ValueError(f"method {self.name}: cooldown_mode {self.cooldown_mode!r} not in "
                             f"{COOLDOWN_MODES}")
        if self.cooldown_mode == "state":
            if self.cooldown_seconds is not None:
                raise ValueError(f"method {self.name}: a state cooldown has no cooldown_seconds")
            if self.post_valid_snapshots is None or self.post_valid_snapshots < 1:
                raise ValueError(f"method {self.name}: post_valid_snapshots must be >= 1")
            if self.switch_cooldown_seconds is None or self.switch_cooldown_seconds < 0:
                raise ValueError(f"method {self.name}: switch_cooldown_seconds must be >= 0")
        elif self.post_valid_snapshots is not None or self.switch_cooldown_seconds is not None:
            raise ValueError(f"method {self.name}: post_valid_snapshots and "
                             "switch_cooldown_seconds need cooldown_mode state")
        if not self.destination_risk and self.selector != "pipeline":
            raise ValueError(f"method {self.name}: destination_risk false needs the pipeline")

    @property
    def migrates(self) -> bool:
        return self.trigger != "none"

    @property
    def uses_forecast(self) -> bool:
        return self.trigger == "forecast"

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


def _flag(spec: Mapping[str, Any], name: str) -> bool:
    value = spec.get(name, True)
    if not isinstance(value, bool):
        raise ValueError(f"{name} must be true or false, got {value!r}")
    return value


def _int_or_none(spec: Mapping[str, Any], name: str) -> int | None:
    value = spec.get(name)
    if value is None:
        return None
    if isinstance(value, bool) or not isinstance(value, int):
        raise ValueError(f"{name} must be an integer, got {value!r}")
    return value


def parse_methods(data: Mapping[str, Any]) -> dict[str, MethodSpec]:
    version = str(data.get("version") or "").strip()
    if not version:
        raise ValueError("methods config needs a version")
    fb = data.get("feedback") or {}
    feedback = FeedbackConfig(float(fb["alpha"]), float(fb["gamma_forecast"]),
                              float(fb["gamma_outcome"]))
    defaults = data.get("defaults") or {}
    out = {}
    for name, spec in (data.get("methods") or {}).items():
        cooldown = spec.get("cooldown_seconds")
        out[str(name)] = MethodSpec(
            name=str(name), trigger=str(spec["trigger"]), selector=str(spec["selector"]),
            outcome=str(spec["outcome"]), margins=str(spec["margins"]),
            ranking=str(spec["ranking"]),
            cooldown_seconds=None if cooldown is None else float(cooldown),
            trigger_utilization=float(spec.get("trigger_utilization",
                                               defaults["trigger_utilization"])),
            room_limit=float(spec.get("room_limit", defaults["room_limit"])),
            feedback=feedback, version=version,
            hard_gate=_flag(spec, "hard_gate"), verification=_flag(spec, "verification"),
            forced_rank=None if spec.get("forced_rank") is None else int(spec["forced_rank"]),
            recovery_streak=_int_or_none(spec, "recovery_streak"),
            cooldown_mode=str(spec.get("cooldown_mode", "time")),
            post_valid_snapshots=_int_or_none(spec, "post_valid_snapshots"),
            switch_cooldown_seconds=(None if spec.get("switch_cooldown_seconds") is None
                                     else float(spec["switch_cooldown_seconds"])),
            destination_risk=_flag(spec, "destination_risk"))
    if DEFAULT_METHOD not in out:
        raise ValueError(f"methods config must define {DEFAULT_METHOD}")
    return out


def load_method(name: str | None = None, path: Path = CONFIG_PATH) -> MethodSpec:
    """The method named by ``name``, else NDT_DECISION_METHOD, else ndt_no_feedback."""
    methods = parse_methods(yaml.safe_load(path.read_text(encoding="utf-8")) or {})
    chosen = name or os.environ.get("NDT_DECISION_METHOD") or DEFAULT_METHOD
    if chosen not in methods:
        raise ValueError(f"unknown decision method {chosen!r}; one of {sorted(methods)}")
    return methods[chosen]
