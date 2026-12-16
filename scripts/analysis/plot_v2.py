#!/usr/bin/env python3
"""Figures of v2 (plans V and VG, protocol entry 06/12), same style as plot_chapter5.py.

    python3 scripts/analysis/plot_v2.py --out results/figures/chapter5

fig5_V_recovery  R: time from the end of the fault to the first decision past the Hard Gate
                 with a forecast, Full (v1) vs Recovery Gate v2, per fault (median, min-max)
fig5_V_cooldown  K: overload time M2, Full (v1) vs state-aware cooldown, per workload
fig5_VG_gate     VG: committed migrations and M2 per D7 level, Full vs Gate-no-risk
Every number is read from results/campaign/episodes_V.csv and episodes_VG.csv.
"""
from __future__ import annotations

import argparse
import json
import sys
from collections.abc import Mapping, Sequence
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from scripts.analysis.plot_chapter5 import (  # noqa: E402
    METHOD_COLOR,
    PAL,
    STYLE,
    bar_labels,
    median,
    num,
    plt,
    read_csv,
    save,
)

RES = ROOT / "results" / "campaign"
COLOR = {**METHOD_COLOR, "full_rk3": PAL[5], "full_cv2": PAL[6], "full_no_dst_risk": PAL[2]}
FAULTS = ("d1", "d2", "d3")
COOL_WL = ("gradual", "oscillating", "hot_switch")
LEVELS = ("d7-u070", "d7-u080", "d7-u090")
FAULT_LABEL = {"d1": "stale\ntelemetry", "d2": "missing\ntelemetry",
               "d3": "controller\nstopped"}


def ready(row: Mapping[str, str]) -> float | None:
    raw = row.get("gate_recovery") or ""
    return num(json.loads(raw).get("ready_after_fault_s")) if raw else None


def cells(rows: Sequence[Mapping[str, str]], methods: Sequence[str], groups: Sequence[str],
          value: str) -> dict[tuple[str, str], tuple[float, float, float]]:
    """(method, group) -> (median, min, max) of ``value`` ('ready' or a column)."""
    out = {}
    for m in methods:
        for g in groups:
            vals = [v for v in ((ready(r) if value == "ready" else num(r.get(value)))
                                for r in rows if r["method"] == m and r["workload"] == g)
                    if v is not None]
            if vals:
                out[(m, g)] = (median(vals), min(vals), max(vals))
    return out


def bars(ax: Any, data: Mapping[tuple[str, str], tuple[float, float, float]],
         methods: Sequence[str], groups: Sequence[str], colors: Sequence[str],
         labels: Sequence[str], whiskers: bool = True) -> None:
    width = 0.8 / len(methods)
    for i, (m, c, lab) in enumerate(zip(methods, colors, labels)):
        xs = [j + (i - (len(methods) - 1) / 2) * width for j in range(len(groups))]
        med = [data.get((m, g), (0.0, 0.0, 0.0))[0] for g in groups]
        lo = [med[k] - data.get((m, g), (0.0, 0.0, 0.0))[1] for k, g in enumerate(groups)]
        hi = [data.get((m, g), (0.0, 0.0, 0.0))[2] - med[k] for k, g in enumerate(groups)]
        ax.bar(xs, med, width * 0.92, color=c, label=lab, zorder=2)
        if whiskers:
            ax.errorbar(xs, med, yerr=[lo, hi], fmt="none", ecolor="#333333",
                        elinewidth=0.6, capsize=1.4, zorder=3)
        tops = [m + (h if whiskers else 0.0) for m, h in zip(med, hi)]
        span = max(tops + [1e-9])
        bar_labels(ax, xs, [round(v, 2) for v in med], tops=tops, fmt="{:g}", size=7,
                   pad=span * 0.02)
    ax.set_ylim(0, ax.get_ylim()[1] * 1.12)
    ax.grid(axis="y", linewidth=0.4, color="#e3e3e3", zorder=0)


def fig_recovery(rows: Sequence[Mapping[str, str]], method: str, out: Path) -> list[Path]:
    data = cells(rows, ("full", method), FAULTS, "ready")
    with plt.rc_context(STYLE):
        fig, ax = plt.subplots(figsize=(3.4, 2.4))
        bars(ax, data, ("full", method), FAULTS, (COLOR["full"], COLOR.get(method, PAL[5])),
             ("Original rule (twinning rate)", "Recovery Gate v2 (k = 3)"))
        ax.set_xticks(range(len(FAULTS)), [FAULT_LABEL[f] for f in FAULTS], fontsize=7)
        ax.set_ylabel("time to first decision after fault (s)")
        ax.legend(loc="upper left", bbox_to_anchor=(0.0, -0.24), ncol=2, fontsize=7)
        ax.set_title("Time until the twin is trusted again after a data fault", loc="left",
                     fontsize=8)
        return save(fig, out, "fig5_V_recovery")


def fig_cooldown(rows: Sequence[Mapping[str, str]], out: Path) -> list[Path]:
    data = cells(rows, ("full", "full_cv2"), COOL_WL, "overload_time_s")
    with plt.rc_context(STYLE):
        fig, ax = plt.subplots(figsize=(3.4, 2.4))
        bars(ax, data, ("full", "full_cv2"), COOL_WL, (COLOR["full"], COLOR["full_cv2"]),
             ("Full (v1, 37 s cooldown)", "State-aware cooldown"))
        ax.set_xticks(range(len(COOL_WL)), [w.replace("_", "-") for w in COOL_WL])
        ax.set_ylabel("overload time M2 (s)")
        ax.legend(loc="lower center", bbox_to_anchor=(0.5, 1.0), ncol=2, fontsize=7)
        ax.set_title("Fixed vs. state-aware cooldown", loc="left", fontsize=8, pad=18)
        return save(fig, out, "fig5_V_cooldown")


def fig_gate(rows: Sequence[Mapping[str, str]], out: Path) -> list[Path]:
    methods = ("full", "full_no_dst_risk")
    labels = ("Full", "Full without the destination-risk check")
    committed = {(m, g): (sum(num(r.get("committed")) or 0.0 for r in rows
                              if r["method"] == m and r["workload"] == g),) * 3
                 for m in methods for g in LEVELS}
    m2 = cells(rows, methods, LEVELS, "overload_time_s")
    ticks = [f"{int(g[-3:]) / 100:.1f}" for g in LEVELS]
    with plt.rc_context(STYLE):
        fig, (a, b) = plt.subplots(1, 2, figsize=(6.4, 2.4))
        fig.subplots_adjust(wspace=0.45)
        bars(a, committed, methods, LEVELS, (COLOR["full"], COLOR["full_no_dst_risk"]), labels, whiskers=False)
        a.set_ylabel("committed migrations (10 episodes)")
        bars(b, m2, methods, LEVELS, (COLOR["full"], COLOR["full_no_dst_risk"]), labels)
        b.set_ylabel("overload time M2 (s)")
        for ax in (a, b):
            ax.set_xticks(range(len(LEVELS)), ticks)
            ax.set_xlabel("destination load level")
        a.legend(loc="upper left", bbox_to_anchor=(0.0, -0.25), ncol=2, fontsize=7)
        fig.suptitle("Destinations preloaded to 0.7-0.9: effect of the destination-risk check",
                     x=0.01, y=1.02, ha="left", fontsize=9)
        return save(fig, out, "fig5_VG_gate")


def main(argv: Sequence[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=(__doc__ or "").splitlines()[0])
    ap.add_argument("--episodes-v", type=Path, default=RES / "episodes_V.csv")
    ap.add_argument("--episodes-vg", type=Path, default=RES / "episodes_VG.csv")
    ap.add_argument("--recovery-method", default="full_rk3")
    ap.add_argument("--out", type=Path, required=True)
    args = ap.parse_args(argv)
    v = read_csv(args.episodes_v)
    paths = fig_recovery(v, args.recovery_method, args.out) + fig_cooldown(v, args.out)
    if args.episodes_vg.is_file():
        paths += fig_gate(read_csv(args.episodes_vg), args.out)
    for p in paths:
        print(p)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
