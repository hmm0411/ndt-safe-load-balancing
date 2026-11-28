from __future__ import annotations

import math
from collections.abc import Iterable, Mapping

from .constant import ConstantProfile


def parse_profile_specs(specs: Iterable[str] | None) -> dict[str, str]:
    """["c1=stable", "c2=constant:0.45"] -> {"c1": "stable", "c2": "constant:0.45"}."""
    result: dict[str, str] = {}
    for spec in specs or []:
        controller_id, separator, value = spec.partition("=")
        controller_id = controller_id.strip()
        value = value.strip()
        if not separator or not controller_id or not value:
            raise ValueError(
                f"invalid --profile {spec!r}; expected <controller>=<profile>"
            )
        if controller_id in result:
            raise ValueError(f"duplicate --profile for controller {controller_id!r}")
        result[controller_id] = value
    return result


def parse_step(spec: str) -> tuple[float, float, float] | None:
    """'step:<U0>:<U1>@<t>' -> (U0, U1, t): hold U0, then U1 from t seconds on (fault D1,
    29/11: c2's real load rises while its telemetry is frozen). None for any other spec."""
    if not spec.startswith("step:"):
        return None
    try:
        levels, _, at = spec[len("step:"):].partition("@")
        low, _, high = levels.partition(":")
        u0, u1, t = float(low), float(high), float(at)
    except ValueError as exc:
        raise ValueError(f"invalid step profile {spec!r}; expected step:<U0>:<U1>@<t>") from exc
    if not (math.isfinite(u0) and math.isfinite(u1) and math.isfinite(t)) or not (
            0.0 <= u0 < u1 and t > 0):
        raise ValueError(f"invalid step profile {spec!r}: need 0 <= U0 < U1 and t > 0")
    return u0, u1, t


def stable_steps(profiles: Mapping[str, str]) -> dict[str, tuple[float, float]]:
    """{controller: (U1, t)} of the step profiles (the stable runner adds a generator)."""
    out = {}
    for cid, spec in profiles.items():
        step = parse_step(spec)
        if step is not None:
            out[cid] = (step[1], step[2])
    return out


def stable_utilizations(
    profiles: Mapping[str, str],
    default_target: float,
    controller_ids: Iterable[str],
) -> dict[str, float]:
    """Target utilization per controller for the stable workload script."""
    ids = tuple(controller_ids)
    unknown = sorted(set(profiles) - set(ids))
    if unknown:
        raise ValueError(f"unknown controller in --profile: {unknown}")

    result: dict[str, float] = {}
    for controller_id in ids:
        spec = profiles.get(controller_id, "stable")
        if spec == "stable":
            result[controller_id] = default_target
        elif spec.startswith("constant:"):
            try:
                level = float(spec.split(":", 1)[1])
            except ValueError as exc:
                raise ValueError(f"invalid constant level in {spec!r}") from exc
            result[controller_id] = ConstantProfile(level).target_at(0.0).target_utilization
        elif spec.startswith("step:"):  # the level before the step
            step = parse_step(spec)
            assert step is not None
            result[controller_id] = ConstantProfile(step[0]).target_at(0.0).target_utilization
        else:
            raise ValueError(
                "stable workload supports 'stable', 'constant:<U>' or "
                f"'step:<U0>:<U1>@<t>', got {spec!r}"
            )
    return result


def controller_modes(
    profiles: Mapping[str, str],
    scenario: str,
    controller_ids: Iterable[str],
) -> dict[str, float | None]:
    """Per controller: None = runs the scenario, a float = constant utilization."""
    ids = tuple(controller_ids)
    unknown = sorted(set(profiles) - set(ids))
    if unknown:
        raise ValueError(f"unknown controller in --profile: {unknown}")

    result: dict[str, float | None] = {}
    for controller_id in ids:
        spec = profiles.get(controller_id, scenario)
        if spec == scenario:
            result[controller_id] = None
        elif spec.startswith("constant:"):
            try:
                level = float(spec.split(":", 1)[1])
            except ValueError as exc:
                raise ValueError(f"invalid constant level in {spec!r}") from exc
            result[controller_id] = ConstantProfile(level).target_at(0.0).target_utilization
        else:
            raise ValueError(
                f"{scenario} workload supports {scenario!r} or 'constant:<U>', got {spec!r}"
            )
    return result
