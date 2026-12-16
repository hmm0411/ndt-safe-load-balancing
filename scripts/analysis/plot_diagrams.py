#!/usr/bin/env python3
"""Explanatory diagrams of the evaluation chapter, same flat style as plot_chapter5.py.

    python3 scripts/analysis/plot_diagrams.py --out results/figures/chapter5

fig5_architecture      the closed loop: real SDN -> twin -> forecast -> candidates and outcome
                       model -> Safety Gate -> verified migration, with feedback on the margins
fig5_topology          the 4C40S testbed: chain of 40 switches, initial owner of each switch
                       (read from configs/controllers_4c40s.yaml)
fig5_episode_timeline  one episode: warm-up, decision phase, post window, fault window
                       (read from configs/experiments/campaign_4c_v1.yaml)
fig5_transaction       states of one migration transaction (src/common/enums.py)
Numbers in the diagrams come from the configs; nothing is measured here.
"""
from __future__ import annotations

import argparse
import sys
from collections.abc import Mapping, Sequence
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

import yaml  # noqa: E402
from matplotlib.patches import FancyArrowPatch, FancyBboxPatch  # noqa: E402

from scripts.analysis.plot_chapter5 import ACCENT, GRAYS, LOSS, PAL, STYLE, plt, save  # noqa: E402

from src.common.enums import TransactionState  # noqa: E402

LIGHT = "#e8eef5"   # light tint of the accent for the boxes of the decision path
CONTROLLER_COLORS = PAL[:4]   # one distinct colour per controller, as in every chart


# ---------------------------------------------------------------- drawing helpers
def box(ax: Any, x: float, y: float, w: float, h: float, title: str, body: str = "",
        fill: str = "white", edge: str = GRAYS[0]) -> None:
    """Rounded box centred at (x, y): bold title, smaller body under it."""
    ax.add_patch(FancyBboxPatch((x - w / 2, y - h / 2), w, h,
                                boxstyle="round,pad=0.0,rounding_size=0.06",
                                facecolor=fill, edgecolor=edge, linewidth=0.9))
    if body:
        ax.text(x, y + h * 0.2, title, ha="center", va="center", fontsize=8,
                fontweight="bold")
        ax.text(x, y - h * 0.17, body, ha="center", va="center", fontsize=6.6,
                linespacing=1.25)
    else:
        ax.text(x, y, title, ha="center", va="center", fontsize=8, fontweight="bold")


def arrow(ax: Any, start: tuple[float, float], end: tuple[float, float], text: str = "",
          color: str = "black", dashed: bool = False, rad: float = 0.0,
          offset: tuple[float, float] = (0.0, 0.08)) -> None:
    ax.add_patch(FancyArrowPatch(start, end, arrowstyle="-|>", mutation_scale=9,
                                 color=color, linewidth=0.9,
                                 linestyle="--" if dashed else "-",
                                 connectionstyle=f"arc3,rad={rad}"))
    if text:
        ax.text((start[0] + end[0]) / 2 + offset[0], (start[1] + end[1]) / 2 + offset[1],
                text, ha="center", va="bottom", fontsize=6.3, color=color)


def blank(ax: Any, width: float, height: float) -> None:
    ax.set_xlim(0, width)
    ax.set_ylim(0, height)
    ax.axis("off")


# ---------------------------------------------------------------- pure inputs
def ownership_groups(ownership: Mapping[str, str]) -> list[tuple[str, list[int]]]:
    """controller -> switch numbers it owns at start, controllers in order; ValueError when a
    switch name is not s<number>."""
    groups: dict[str, list[int]] = {}
    for switch, owner in ownership.items():
        if not switch.startswith("s") or not switch[1:].isdigit():
            raise ValueError(f"unexpected switch name {switch!r}")
        groups.setdefault(str(owner), []).append(int(switch[1:]))
    return [(c, sorted(groups[c])) for c in sorted(groups)]


def episode_phases(cfg: Mapping[str, Any]) -> dict[str, float]:
    """Phase boundaries (s) of one episode from the campaign config; the decision loop stops
    ``post_s`` before the end (45 s, protocol 26/11)."""
    warmup, duration = float(cfg["warmup_s"]), float(cfg["duration_s"])
    faults = cfg["faults"]
    phases = {"warmup": warmup, "decisions_end": duration - 45.0, "duration": duration,
              "fault_start": float(faults["start_s"]),
              "fault_end": float(faults["start_s"]) + float(faults["window_s"]),
              "migrate_at": float(faults["migrate_at_s"])}
    if not 0 < phases["warmup"] < phases["decisions_end"] < phases["duration"]:
        raise ValueError(f"inconsistent episode phases: {phases}")
    return phases


# ---------------------------------------------------------------- figures
def fig_architecture(out: Path) -> list[Path]:
    fig, ax = plt.subplots(figsize=(7.6, 4.0))
    blank(ax, 10.0, 5.4)
    w, h = 2.15, 1.05
    top, bottom = 4.45, 1.35
    xs = (1.3, 3.75, 6.2, 8.65)
    box(ax, xs[0], top, w, h, "Real SDN",
        "Ryu controllers c1-c4\n40 OVS switches (Mininet)")
    box(ax, xs[1], top, w, h, "State Synchronizer",
        "telemetry every 1 s\nTwinState X_t", fill=LIGHT)
    box(ax, xs[2], top, w, h, "Hard Gate",
        "Valid = Fresh and Complete\nand Consistent (+ recovery)", fill=LIGHT)
    box(ax, xs[3], top, w, h, "Load Predictor",
        "U_hat(t+h) + m_f >= 1 ?\n(overload risk, h = 3 s)", fill=LIGHT)
    box(ax, xs[3], bottom, w, h, "Candidate Generator",
        "a = (switch, c_src, c_dst)\nplus NO_MIGRATION", fill=LIGHT)
    box(ax, xs[2], bottom, w, h, "Outcome Model",
        "predicted U_src, U_dst\nafter each a, margin m_U", fill=LIGHT)
    box(ax, xs[1], bottom, w, h, "Safety Gate + Ranking",
        "U_dst + m_U <= 1\ncooldown, min. relief", fill=LIGHT)
    box(ax, xs[0], bottom, w, h, "Migration Executor",
        "Role Request + Barrier,\nverify; commit or rollback")
    half = w / 2
    arrow(ax, (xs[0] + half, top), (xs[1] - half, top))
    arrow(ax, (xs[1] + half, top), (xs[2] - half, top))
    arrow(ax, (xs[2] + half, top), (xs[3] - half, top))
    arrow(ax, (xs[3], top - h / 2), (xs[3], bottom + h / 2), "risk", offset=(0.25, -0.05))
    arrow(ax, (xs[3] - half, bottom), (xs[2] + half, bottom))
    arrow(ax, (xs[2] - half, bottom), (xs[1] + half, bottom))
    arrow(ax, (xs[1] - half, bottom), (xs[0] + half, bottom))
    arrow(ax, (xs[0], bottom + h / 2), (xs[0], top - h / 2), "role change",
          offset=(-0.6, -0.05))
    # feedback: observed outcome vs prediction -> margins
    fx, fy = (xs[1] + xs[2]) / 2, (top + bottom) / 2
    ax.add_patch(FancyBboxPatch((fx - 1.85, fy - 0.33), 3.7, 0.66,
                                boxstyle="round,pad=0.0,rounding_size=0.06",
                                facecolor="white", edgecolor=LOSS, linewidth=0.9,
                                linestyle="--"))
    ax.text(fx, fy + 0.1, "Feedback & Calibration", ha="center", va="center", fontsize=8,
            fontweight="bold", color=LOSS)
    ax.text(fx, fy - 0.15, "observed vs predicted -> update m_f, m_U (ACI)", ha="center",
            va="center", fontsize=6.4, color=LOSS)
    arrow(ax, (xs[1], top - h / 2), (fx - 1.2, fy + 0.33), color=LOSS, dashed=True)
    arrow(ax, (fx + 1.85, fy + 0.1), (xs[3] - half, top - 0.3), color=LOSS, dashed=True)
    arrow(ax, (fx + 0.6, fy - 0.33), (xs[2], bottom + h / 2), color=LOSS, dashed=True)
    ax.set_title("Closed loop of the twin-assisted load balancer (one decision per second)",
                 loc="left")
    return save(fig, out, "fig5_architecture")


def fig_topology(ownership: Mapping[str, str], out: Path) -> list[Path]:
    groups = ownership_groups(ownership)
    n = sum(len(s) for _, s in groups)
    fig, ax = plt.subplots(figsize=(7.6, 2.3))
    blank(ax, n + 1.0, 3.2)
    ax.plot([1, n], [1.2, 1.2], color=GRAYS[2], linewidth=0.8, zorder=1)
    for k, (cid, switches) in enumerate(groups):
        color = CONTROLLER_COLORS[k % len(CONTROLLER_COLORS)]
        for s in switches:
            ax.add_patch(FancyBboxPatch((s - 0.32, 0.92), 0.64, 0.56,
                                        boxstyle="round,pad=0.0,rounding_size=0.08",
                                        facecolor=color, edgecolor="white", linewidth=0.5,
                                        zorder=2))
        lo, hi = min(switches), max(switches)
        cx = (lo + hi) / 2
        box(ax, cx, 2.6, 4.2, 0.6, cid, fill="white", edge=color)
        for s in (lo, hi):
            ax.plot([cx, s], [2.3, 1.48], color=color, linewidth=0.6, linestyle=":", zorder=1)
        ax.text(cx, 0.55, f"s{lo}-s{hi}", ha="center", va="center", fontsize=7)
    ax.text(0.5, 0.05, f"Chain s1-s{n}; every switch also has one workload host h_i and one "
            "probe host p_i. Dotted: control channel of the initial owner (OpenFlow 1.3).",
            fontsize=6.6, va="bottom")
    ax.set_title(f"Testbed: {len(groups)} controllers, {n} switches, initial ownership",
                 loc="left")
    return save(fig, out, "fig5_topology")


def fig_episode_timeline(phases: Mapping[str, float], out: Path) -> list[Path]:
    end = phases["duration"]
    fig, ax = plt.subplots(figsize=(7.6, 1.9))
    ax.set_xlim(0, end)
    ax.set_ylim(0, 2.2)
    for side in ("left", "top", "right"):
        ax.spines[side].set_visible(False)
    ax.set_yticks([])
    spans = ((0.0, phases["warmup"], GRAYS[3], "warm-up\n(decisions logged,\nnot executed)"),
             (phases["warmup"], phases["decisions_end"], LIGHT, "decisions executed"),
             (phases["decisions_end"], end, GRAYS[3], "post window\n(load runs, no decision)"))
    for a, b, color, text in spans:
        ax.barh(1.45, b - a, left=a, height=0.6, color=color, edgecolor="white")
        ax.text((a + b) / 2, 1.45, text, ha="center", va="center", fontsize=6.6)
    fa, fb = phases["fault_start"], phases["fault_end"]
    ax.barh(0.55, fb - fa, left=fa, height=0.45, color=LOSS, alpha=0.25, edgecolor=LOSS)
    ax.text((phases["migrate_at"] + fb) / 2 + 2, 0.55, "twin-data fault window",
            ha="center", va="center", fontsize=6.6)
    ax.axvline(phases["migrate_at"], ymin=0.05, ymax=0.4, color=LOSS, linewidth=0.9)
    ax.text(phases["migrate_at"] + 2, 0.18, "injected migration (execution faults)",
            fontsize=6.4, color=LOSS)
    ticks = sorted({0.0, phases["warmup"], fa, fb, phases["decisions_end"], end})
    ax.set_xticks(ticks, [f"{t:g}" for t in ticks])
    ax.set_xlabel("time since the workload starts (s)")
    ax.set_title("One episode: phases and where faults are injected", loc="left")
    return save(fig, out, "fig5_episode_timeline")


def fig_transaction(out: Path) -> list[Path]:
    s = TransactionState
    pos = {s.PREPARING: (1.1, 2.3), s.ROLE_SWITCHING: (3.4, 2.3), s.VERIFYING: (5.7, 2.3),
           s.COMMITTED: (8.0, 2.3), s.FAILED: (3.4, 0.7), s.ROLLING_BACK: (5.7, 0.7),
           s.RESTORED: (8.0, 0.7)}
    missing = set(TransactionState) - set(pos)
    if missing:  # a new state in enums.py must be placed in the diagram
        raise ValueError(f"states not drawn: {sorted(m.value for m in missing)}")
    body = {s.PREPARING: "lock switch,\nreject a conflict",
            s.ROLE_SWITCHING: "new generation_id,\ntarget MASTER + Barrier",
            s.VERIFYING: "new Packet-In\nat the target",
            s.COMMITTED: "ownership updated", s.FAILED: "reason logged",
            s.ROLLING_BACK: "source MASTER again,\nverify the source",
            s.RESTORED: "old owner kept"}
    fig, ax = plt.subplots(figsize=(7.6, 2.6))
    blank(ax, 9.2, 3.2)
    w, h = 1.9, 0.9
    for st, (x, y) in pos.items():
        good = st in (s.COMMITTED, s.RESTORED)
        box(ax, x, y, w, h, st.value, body[st], fill=LIGHT if good else "white",
            edge=ACCENT if good else (LOSS if st == s.FAILED else GRAYS[0]))
    half = w / 2
    for a, b in ((s.PREPARING, s.ROLE_SWITCHING), (s.ROLE_SWITCHING, s.VERIFYING),
                 (s.VERIFYING, s.COMMITTED), (s.FAILED, s.ROLLING_BACK),
                 (s.ROLLING_BACK, s.RESTORED)):
        (x1, y1), (x2, y2) = pos[a], pos[b]
        arrow(ax, (x1 + half, y1), (x2 - half, y2))
    for src in (s.ROLE_SWITCHING, s.VERIFYING):
        x, y = pos[src]
        arrow(ax, (x - 0.2, y - h / 2), (pos[s.FAILED][0] + 0.2 * (x > 4), 0.7 + h / 2),
              color=LOSS, text="timeout or check fails" if src == s.VERIFYING else "",
              offset=(1.25, 0.02))
    ax.text(0.15, -0.05, "A rollback that cannot be verified ends in FAILED with the lock "
            "released;\nthe role mismatch then makes the twin invalid, so the Hard Gate stops "
            "later decisions.", ha="left", va="top", fontsize=6.2, color=GRAYS[0])
    ax.set_title("Migration transaction: commit only after verification, otherwise roll back",
                 loc="left")
    return save(fig, out, "fig5_transaction")


def main(argv: Sequence[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=(__doc__ or "").splitlines()[0])
    ap.add_argument("--out", type=Path, default=ROOT / "results/figures/chapter5")
    ap.add_argument("--topology", type=Path, default=ROOT / "configs/controllers_4c40s.yaml")
    ap.add_argument("--campaign", type=Path,
                    default=ROOT / "configs/experiments/campaign_4c_v1.yaml")
    args = ap.parse_args(argv)
    plt.rcParams.update(STYLE)
    topo = yaml.safe_load(args.topology.read_text(encoding="utf-8"))
    cfg = yaml.safe_load(args.campaign.read_text(encoding="utf-8"))
    paths = (fig_architecture(args.out) + fig_topology(topo["initial_ownership"], args.out)
             + fig_episode_timeline(episode_phases(cfg), args.out) + fig_transaction(args.out))
    for p in paths:
        print(p.relative_to(ROOT) if p.is_relative_to(ROOT) else p)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
