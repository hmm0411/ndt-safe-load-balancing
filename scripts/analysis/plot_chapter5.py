#!/usr/bin/env python3
"""Figures of thesis chapter 5, redrawn as bars and lines (03/12).

The per-seed dot plots of campaign_report.py / fault_report.py stay as they are (they show
every episode); these are the reading figures for the thesis: medians as bars with min-max
whiskers, paired outcomes as win / tie / loss bars, sweeps as lines. Every number is read
from the committed results (results/campaign, results/sensitivity); two optional figures
read the replay files exported from the VM (scripts/analysis/export_episodes.py).

    python3 scripts/analysis/plot_chapter5.py --out results/figures/chapter5
    python3 scripts/analysis/plot_chapter5.py --out results/figures/chapter5 \\
        --replay data/replay/replay_4c/index.json         # + the two replay figures
"""
from __future__ import annotations

import argparse
import csv
import json
import math
import sys
from collections import defaultdict
from collections.abc import Mapping, Sequence
from pathlib import Path
from typing import Any

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
RES = ROOT / "results"
WORKLOADS = ("stable", "gradual", "burst", "oscillating", "hot_switch")
WL_LABEL = {"hot_switch": "hot-switch"}
LABELS = {"full": "Full", "static": "Static", "threshold": "Threshold",
          "forecast_only": "Forecast-only", "ndt_no_feedback": "NDT no feedback",
          "full_analytical": "No learned outcome", "full_zero_margin": "Zero margin",
          "full_random_rank": "Random ranking", "full_no_cooldown": "No cooldown",
          "full_no_hard_gate": "No Hard Gate"}
# validated categorical palette (8 slots, light surface): blue, orange, aqua, yellow,
# magenta, green, violet, red. Colour follows the method, the same in every figure.
PAL = ("#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647")
ACCENT = PAL[0]
GRAYS = ("#4d4d4d", "#7f7f7f", "#a6a6a6", "#cccccc")   # neutral marks (diagrams, histograms)
LOSS = PAL[7]                                          # limits, faults, U = 1 lines
WIN, TIE, WORSE = PAL[0], "#d9d9d9", PAL[1]            # win / tie / loss bars
CONTROLLER_COLOR = {f"c{k + 1}": PAL[k] for k in range(4)}
METHOD_COLOR = {"full": PAL[0], "threshold": PAL[1], "forecast_only": PAL[2],
                "ndt_no_feedback": PAL[3], "static": PAL[4], "full_analytical": PAL[5],
                "full_zero_margin": PAL[6], "full_random_rank": PAL[7],
                "full_no_cooldown": PAL[3], "full_no_hard_gate": PAL[7]}


def bar_labels(ax: Any, xs: Sequence[float], vals: Sequence[float], tops: Sequence[float] | None = None,
               fmt: str = "{:g}", size: float = 7.0, rotate: bool = False, pad: float = 0.0) -> None:
    """Value above each bar (above the whisker when ``tops`` is given)."""
    for i, (x, v) in enumerate(zip(xs, vals)):
        if v is None or (isinstance(v, float) and math.isnan(v)):
            continue
        y = (tops[i] if tops is not None else v) + pad
        ax.text(x, y, fmt.format(v), ha="center", va="bottom", fontsize=size,
                rotation=90 if rotate else 0, zorder=4,
                bbox={"facecolor": "white", "edgecolor": "none", "pad": 0.4, "alpha": 0.85})
STYLE = {"font.size": 9, "axes.spines.top": False, "axes.spines.right": False,
         "axes.linewidth": 0.8, "axes.titlesize": 9.5, "legend.frameon": False,
         "savefig.dpi": 300, "savefig.bbox": "tight"}


def read_csv(path: Path) -> list[dict[str, str]]:
    with path.open(encoding="utf-8", newline="") as handle:
        return list(csv.DictReader(handle))


def num(cell: Any) -> float | None:
    try:
        v = float(cell)
    except (TypeError, ValueError):
        return None
    return v if math.isfinite(v) else None


def colors_for(methods: Sequence[str]) -> dict[str, str]:
    """Fixed colour per method (METHOD_COLOR); unknown methods take the free slots."""
    out, free = {}, [c for c in PAL if c not in METHOD_COLOR.values()] or list(PAL)
    for k, m in enumerate(methods):
        out[m] = METHOD_COLOR.get(m, free[k % len(free)])
    return out


def save(fig: Any, out: Path, name: str) -> list[Path]:
    out.mkdir(parents=True, exist_ok=True)
    paths = [out / f"{name}.pdf", out / f"{name}.png"]
    for p in paths:
        fig.savefig(p)
    plt.close(fig)
    return paths


# ---------------------------------------------------------------- data shaping (pure)
def summary_cells(rows: Sequence[Mapping[str, str]], metric: str
                  ) -> dict[tuple[str, str], tuple[float, float, float]]:
    """(method, workload) -> (median, min, max) of one metric from a summary.csv."""
    out = {}
    for r in rows:
        if r["metric"] == metric:
            med, lo, hi = num(r["median"]), num(r["min"]), num(r["max"])
            if med is not None and lo is not None and hi is not None:
                out[(r["method"], r["workload"])] = (med, lo, hi)
    return out


def win_tie_loss(rows: Sequence[Mapping[str, str]], full: str, other: str,
                 metric: str = "overload_time_s") -> tuple[int, int, int]:
    """Pairs (workload, seed): Full lower = win, equal = tie, higher = loss."""
    by = {(r["method"], r["workload"], r["seed"]): num(r[metric]) for r in rows}
    win = tie = loss = 0
    for (m, w, s), v in by.items():
        if m != full or v is None:
            continue
        o = by.get((other, w, s))
        if o is None:
            continue
        if v < o:
            win += 1
        elif v == o:
            tie += 1
        else:
            loss += 1
    return win, tie, loss


def d7_levels(rows: Sequence[Mapping[str, str]]) -> dict[str, dict[str, dict[str, float]]]:
    """level -> method -> {unsafe (sum), unsafe_episodes, m2_med, m2_lo, m2_hi, n}."""
    acc: dict[str, dict[str, list[Mapping[str, str]]]] = defaultdict(lambda: defaultdict(list))
    for r in rows:
        if r["workload"].startswith("d7-") and r["episode_id"].startswith("D-"):
            acc[r["workload"]][r["method"]].append(r)
    out: dict[str, dict[str, dict[str, float]]] = {}
    for lvl, by in sorted(acc.items()):
        out[lvl] = {}
        for m, rs in by.items():
            m2 = sorted(v for v in (num(r["overload_time_s"]) for r in rs) if v is not None)
            unsafe = [num(r["unsafe_migrations"]) or 0.0 for r in rs]
            out[lvl][m] = {"unsafe": sum(unsafe), "unsafe_episodes": float(sum(u > 0 for u in unsafe)),
                           "m2_med": median(m2), "m2_lo": m2[0] if m2 else math.nan,
                           "m2_hi": m2[-1] if m2 else math.nan, "n": float(len(rs))}
    return out


def median(xs: Sequence[float]) -> float:
    if not xs:
        return math.nan
    s, n = sorted(xs), len(xs)
    return s[n // 2] if n % 2 else (s[n // 2 - 1] + s[n // 2]) / 2


def oracle_by_rank(rows: Sequence[Mapping[str, str]], column: str
                   ) -> dict[str, dict[int, float]]:
    """workload -> rank -> median over seeds of one column, for full_rank1..5."""
    acc: dict[str, dict[int, list[float]]] = defaultdict(lambda: defaultdict(list))
    for r in rows:
        if r["method"].startswith("full_rank"):
            v = num(r.get(column))
            if v is not None:
                acc[r["workload"]][int(r["method"].removeprefix("full_rank"))].append(v)
    return {w: {k: median(v) for k, v in sorted(by.items())} for w, by in sorted(acc.items())}


# ---------------------------------------------------------------- figures
def fig_workload_bars(cells: Mapping[tuple[str, str], tuple[float, float, float]],
                      methods: Sequence[str], ylabel: str, title: str, cap: float | None,
                      out: Path, name: str) -> list[Path]:
    """Grouped bars per workload: median, whisker = min-max over seeds; bars above ``cap``
    are cut at the cap and carry their value."""
    cap_value = cap if cap is not None else 0.0
    col = colors_for(methods)
    fig, ax = plt.subplots(figsize=(7.2, 3.0))
    width = 0.8 / len(methods)
    for k, m in enumerate(methods):
        for i, w in enumerate(WORKLOADS):
            if (m, w) not in cells:
                continue
            med, lo, hi = cells[(m, w)]
            x = i + (k - (len(methods) - 1) / 2) * width
            shown = min(med, cap_value) if cap_value else med
            ax.bar(x, shown, width * 0.92, color=col[m], zorder=2,
                   label=LABELS.get(m, m) if i == 0 else None)
            if cap_value and med > cap_value:
                ax.text(x, cap_value * 1.015, f"{round(med, 2):g}", ha="center", va="bottom", fontsize=7,
                        rotation=90)
                continue
            clipped = bool(cap_value) and hi > cap_value
            ax.errorbar(x, med, yerr=[[med - lo], [min(hi, cap_value or hi) - med]], fmt="none",
                        ecolor="#333333", elinewidth=0.6, capsize=0 if clipped else 1.4, zorder=3)
            if clipped:
                ax.plot(x, cap_value, marker="^", ms=3.5, color="#333333", zorder=3)
            top = min(hi, cap_value or hi)
            if clipped:  # whisker runs off the axis: write the value inside the bar, near its top
                ax.text(x, med - (cap_value or 1) * 0.02, f"{round(med, 2):g}", ha="center", va="top",
                        fontsize=7, rotation=90, zorder=4,
                        bbox={"facecolor": "white", "edgecolor": "none", "pad": 0.3, "alpha": 0.85})
                continue
            ax.text(x, top + (cap_value or max(hi, 1)) * 0.015, f"{round(med, 2):g}", ha="center", va="bottom",
                    fontsize=7, rotation=90, zorder=4,
                    bbox={"facecolor": "white", "edgecolor": "none", "pad": 0.3, "alpha": 0.85})
    ax.set_xticks(range(len(WORKLOADS)), [WL_LABEL.get(w, w) for w in WORKLOADS])
    ax.set_ylabel(ylabel)
    if cap_value:
        ax.set_ylim(0, cap_value * 1.25)
        if any(c[0] > cap_value for c in cells.values()):
            ax.text(0.99, 0.97, "bar cut at the axis limit, its value written above it",
                    transform=ax.transAxes, ha="right", va="top", fontsize=7, color="#555555")
    ax.set_title(title, loc="left")
    ax.grid(axis="y", linewidth=0.4, color="#e3e3e3", zorder=0)
    ax.legend(ncol=len(methods), loc="upper left", bbox_to_anchor=(0, -0.12), fontsize=8)
    return save(fig, out, name)


def fig_win_tie_loss(rows: Sequence[Mapping[str, str]], others: Sequence[str],
                     pvals: Mapping[str, str], title: str, out: Path, name: str) -> list[Path]:
    """Horizontal stacked bars: of the paired (workload, seed) episodes, how often Full had
    less / equal / more overload time than each other method."""
    height = 0.55 * len(others) + 1.4
    fig, ax = plt.subplots(figsize=(7.2, height))
    # room under the axis for ticks and the x label, so the legend below never covers them
    fig.subplots_adjust(bottom=0.8 / height, top=1 - 0.35 / height)
    for i, o in enumerate(others):
        w, t, lo = win_tie_loss(rows, "full", o)
        n = w + t + lo
        y = len(others) - 1 - i
        ax.barh(y, w, color=WIN, label="Full better" if i == 0 else None)
        ax.barh(y, t, left=w, color=TIE, label="tie" if i == 0 else None)
        ax.barh(y, lo, left=w + t, color=WORSE, label="Full worse" if i == 0 else None)
        for start, size, c in ((0, w, "white"), (w, t, "black"), (w + t, lo, "black")):
            if size >= 3:
                ax.text(start + size / 2, y, str(size), ha="center", va="center", color=c,
                        fontsize=8)
        ax.text(n + 0.8, y, pvals.get(o, ""), va="center", fontsize=8)
    ax.set_yticks(range(len(others)), [f"vs {LABELS.get(o, o)}" for o in reversed(others)])
    ax.set_xlim(0, 62)
    ax.set_xlabel("paired episodes (workload x seed)")
    ax.set_title(title, loc="left")
    fig.legend(ncol=3, loc="upper left", bbox_to_anchor=(0.12, 0.0), fontsize=8)
    return save(fig, out, name)


def fig_d7(levels: Mapping[str, Mapping[str, Mapping[str, float]]], out: Path) -> list[Path]:
    """D7: left, unsafe migrations per level; right, overload time per level."""
    methods = ("full", "threshold")
    col = {m: METHOD_COLOR[m] for m in methods}
    names = list(levels)
    xs = [float(n.removeprefix("d7-u")) / 100 for n in names]
    fig, (a, b) = plt.subplots(1, 2, figsize=(7.6, 2.8), gridspec_kw={"wspace": 0.35})
    width = 0.022
    for k, m in enumerate(methods):
        off = (k - 0.5) * width
        uns = [levels[n].get(m, {}).get("unsafe", 0.0) for n in names]
        a.bar([x + off for x in xs], uns, width * 0.92, color=col[m], label=LABELS[m], zorder=2)
        for x, u in zip(xs, uns):
            a.text(x + off, u + 0.15, f"{u:g}", ha="center", va="bottom", fontsize=7)
        med = [levels[n].get(m, {}).get("m2_med", math.nan) for n in names]
        lo = [levels[n].get(m, {}).get("m2_lo", math.nan) for n in names]
        hi = [levels[n].get(m, {}).get("m2_hi", math.nan) for n in names]
        b.bar([x + off for x in xs], med, width * 0.92, color=col[m], label=LABELS[m], zorder=2)
        b.errorbar([x + off for x in xs], med, yerr=[[md - lw for md, lw in zip(med, lo)],
                                                       [h - md for md, h in zip(med, hi)]],
                   fmt="none", ecolor="#333333", elinewidth=0.6, capsize=1.4, zorder=3)
        bar_labels(b, [x + off for x in xs], med, tops=hi, rotate=True, pad=3)
    for ax in (a, b):
        ax.set_xticks(xs, [f"{x:.1f}" for x in xs])
        ax.set_xlabel("destination load level (U of c2-c4)")
        ax.grid(axis="y", linewidth=0.4, color="#e3e3e3", zorder=0)
    a.set_ylabel("unsafe migrations (sum of 10 seeds)")
    a.set_title("(a) Migrations that overloaded the destination", loc="left")
    b.set_ylabel("overload time M2 (s)")
    b.set_ylim(0, 265)
    b.set_title("(b) Overload time while no safe destination exists", loc="left")
    a.legend(loc="upper left", fontsize=8)
    return save(fig, out, "fig5_D7_safety_vs_cost")


def fig_alpha(rows: Sequence[Mapping[str, Any]], out: Path) -> list[Path]:
    """G: coverage, false alarm and missed overload of the runtime rule against alpha."""
    rs = sorted((r for r in rows if r["kind"] == "abs"), key=lambda r: r["alpha"])
    a = [r["alpha"] for r in rs]
    fig, ax = plt.subplots(figsize=(5.2, 3.0))
    ax.plot(a, [r["test"]["coverage_one_sided"] for r in rs], "-o", color=ACCENT, ms=4,
            label="coverage (test)")
    ax.plot(a, [r["test"]["runtime_rule"]["false_alarm_rate"] for r in rs], "-s", color=PAL[1], lw=1.6,
            ms=4, label="false alarm rate (test)")
    ax.plot(a, [r["test"]["runtime_rule"]["missed_overload_rate"] for r in rs], "-^",
            color=PAL[5], ms=4, lw=1.6, label="missed overload rate (test)")
    ax.plot(a, [r["unseen"]["runtime_rule"]["missed_overload_rate"] for r in rs], "--^",
            color=PAL[6], ms=4, lw=1.6, label="missed overload rate (hot-switch)")
    ax.axvline(0.05, color="black", linewidth=0.7, linestyle=":")
    ax.text(0.052, 0.5, "deployed\nα = 0.05", fontsize=7.5, va="center")
    ax.set_xlabel("α of the forecast margin m_f")
    ax.set_ylabel("rate")
    ax.set_ylim(0, 1.02)
    ax.set_xticks(a, [f"{x:g}" for x in a])
    ax.grid(linewidth=0.4, color="#e3e3e3")
    ax.legend(fontsize=7.5, loc="upper left", bbox_to_anchor=(1.01, 1))
    ax.set_title("Effect of the forecast margin level α on overload alarms", loc="left")
    return save(fig, out, "fig5_G_alpha")


def fig_horizon(rows: Sequence[Mapping[str, Any]], out: Path) -> list[Path]:
    """G: false alarm and missed overload (test, hot-switch) per horizon h, as bars."""
    rs = sorted(rows, key=lambda r: r["h"])
    series = [("false alarm (test)", PAL[1], lambda r: r["test"]["runtime_rule"]["false_alarm_rate"]),
              ("missed overload (test)", PAL[0], lambda r: r["test"]["runtime_rule"]["missed_overload_rate"]),
              ("missed overload (hot-switch)", PAL[6],
               lambda r: r["unseen"]["runtime_rule"]["missed_overload_rate"])]
    fig, ax = plt.subplots(figsize=(5.2, 2.9))
    width = 0.26
    for k, (label, c, get) in enumerate(series):
        xs = [i + (k - 1) * width for i in range(len(rs))]
        vals = [get(r) for r in rs]
        ax.bar(xs, vals, width * 0.92, color=c, label=label, zorder=2)
        for x, v in zip(xs, vals):
            ax.text(x, v + 0.01, f"{v:.2f}", ha="center", va="bottom", fontsize=7.5)
    ax.set_xticks(range(len(rs)), [f"h = {r['h']} s" + (" (deployed)" if r["h"] == 3 else "")
                                   for r in rs])
    ax.set_ylabel("rate")
    ax.set_ylim(0, 0.75)
    ax.grid(axis="y", linewidth=0.4, color="#e3e3e3", zorder=0)
    ax.legend(fontsize=7.5, loc="upper left", bbox_to_anchor=(1.01, 1))
    ax.set_title("Effect of the forecast horizon h on overload alarms", loc="left")
    return save(fig, out, "fig5_G_horizon")


def fig_oracle(rows: Sequence[Mapping[str, str]], out: Path) -> list[Path]:
    """F: outcome per forced rank (median of seeds), one group of bars per workload."""
    imb = oracle_by_rank(rows, "oracle_actual_i")
    m2 = oracle_by_rank(rows, "overload_time_s")
    fig, (a, b) = plt.subplots(1, 2, figsize=(7.2, 2.7))
    for ax, data, ylabel, title in ((a, imb, "imbalance i after the move", "(a) Imbalance after the migration"),
                                    (b, m2, "overload time M2 (s)", "(b) Overload time of the run")):
        ws = list(data)
        ranks = sorted({k for by in data.values() for k in by})
        width = 0.8 / max(1, len(ranks))
        for j, k in enumerate(ranks):
            xs = [i + (j - (len(ranks) - 1) / 2) * width for i in range(len(ws))]
            vals = [data[w].get(k, math.nan) for w in ws]
            ax.bar(xs, vals, width * 0.92, color=PAL[j % len(PAL)],
                   label=f"rank {k}" + (" (Full's choice)" if k == 1 else ""), zorder=2)
            bar_labels(ax, xs, vals, fmt="{:.3f}" if ax is a else "{:g}", size=6.5, rotate=True,
                       pad=0.002 if ax is a else 0.5)
        ax.set_xticks(range(len(ws)), [WL_LABEL.get(w, w) for w in ws])
        ax.set_ylim(0, ax.get_ylim()[1] * 1.18)
        ax.set_ylabel(ylabel)
        ax.set_title(title, loc="left")
        ax.grid(axis="y", linewidth=0.4, color="#e3e3e3", zorder=0)
    b.legend(fontsize=7.5, loc="upper left", bbox_to_anchor=(1.01, 1))
    return save(fig, out, "fig5_F_oracle_ranks")


# ---------------------------------------------------------------- replay figures
def fig_mu_errors(errors: Sequence[float], m_u: float, out: Path) -> list[Path]:
    """Histogram of e = observed - predicted U_dst of executed migrations, with q95 and m_U."""
    q = sorted(errors)[min(len(errors), math.ceil((len(errors) + 1) * 0.95)) - 1]
    fig, ax = plt.subplots(figsize=(5.6, 2.8))
    ax.hist(errors, bins=30, color="#9dc3ee", edgecolor="white", linewidth=0.4, zorder=2)
    ax.axvline(0, color="black", linewidth=0.7)
    ax.axvline(q, color=ACCENT, linewidth=1.4, label=f"95th percentile of e = {q:.3f}")
    ax.axvline(m_u, color=LOSS, linewidth=1.4, linestyle="--", label=f"deployed margin m_U = {m_u:.3f}")
    ax.set_xlabel("e = observed - predicted U_dst after the migration")
    ax.set_ylabel("migrations")
    ax.grid(axis="y", linewidth=0.4, color="#e3e3e3", zorder=0)
    ax.legend(fontsize=7.5, loc="upper left")
    ax.set_title(f"Prediction error of U_dst after migration vs. the margin m_U (n = {len(errors)})",
                 loc="left")
    return save(fig, out, "fig5_mU_errors")


def fig_d1_timeline(eps: Sequence[Mapping[str, Any]], controller: str, out: Path) -> list[Path]:
    """U of one controller over time in two episodes (Full vs an ablation), fault shaded,
    executed migrations as vertical lines."""
    fig, axes = plt.subplots(len(eps), 1, figsize=(7.2, 2.1 * len(eps)), sharex=True)
    for ax, ep in zip(axes, eps):
        end = float(ep["episode"].get("duration_s") or ep["frames"]["t"][-1])
        keep = [i for i, x in enumerate(ep["frames"]["t"]) if 0 <= x <= end]   # workload clock only
        t = [ep["frames"]["t"][i] for i in keep]
        for cid in ep["controllers"]:
            u = [ep["frames"]["u"][cid][i] for i in keep]
            is_c = cid == controller
            ax.plot(t, u, color=CONTROLLER_COLOR.get(cid, GRAYS[1]), linewidth=1.6 if is_c else 0.9,
                    label=f"{cid} (twin view)" if is_c else cid, zorder=3 if is_c else 2)
        f = (ep.get("faults") or {}).get("spec") or {}
        if f.get("window"):
            ax.axvspan(*f["window"], color="#f2d7d5", zorder=0, label="fault window (telemetry frozen)")
        for d in ep["decisions"]:
            if d.get("status") == "COMMITTED" and d.get("selected"):
                s = d["selected"]
                ax.axvline(d["t"], color="black", linewidth=0.6, linestyle="--", zorder=1)
                ax.text(d["t"] + 1.2, 0.42, f"{s['switch']} {s['src']}->{s['dst']}", fontsize=6.5,
                        rotation=90, va="bottom", color="#333333",
                        bbox={"facecolor": "white", "edgecolor": "none", "pad": 0.6, "alpha": 0.8})
        ax.axhline(1.0, color=LOSS, linewidth=0.7, linestyle=":")
        ax.set_ylim(0.4, 1.35)
        ax.set_ylabel("U")
        what = {"full": "Hard Gate blocks every decision while the twin is frozen",
                "full_no_hard_gate": "without the Hard Gate, migrations use the frozen twin"}
        m = str(ep["episode"]["method"])
        ax.set_title(f"{LABELS.get(m, m)}, seed {ep['episode']['seed']}: {what.get(m, '')}", loc="left")
        ax.grid(axis="y", linewidth=0.4, color="#e3e3e3", zorder=0)
    axes[-1].set_xlim(0, end)
    handles, labels = axes[0].get_legend_handles_labels()
    handles.append(plt.Line2D([], [], color="black", linewidth=0.6, linestyle="--"))
    labels.append("committed migration (switch source->target)")
    fig.legend(handles, labels, ncol=2, loc="upper left", bbox_to_anchor=(0.08, 0.0), fontsize=7.5)
    axes[-1].set_xlabel("time since workload start (s)")
    return save(fig, out, "fig5_D1_timeline")


def replay_figures(index: Path, out: Path, d1_ids: Sequence[str], m_u: float) -> list[Path]:
    idx = json.loads(index.read_text(encoding="utf-8"))
    errors: list[float] = []
    chosen: dict[str, dict[str, Any]] = {}
    for e in idx["episodes"]:
        wl = str(e["workload"])
        if e["id"] in d1_ids or e["scenario"] in ("B", "C") or wl.startswith("d7"):
            ep = json.loads((index.parent / e["path"]).read_text(encoding="utf-8"))
            if e["id"] in d1_ids:
                chosen[e["id"]] = ep
            if e["scenario"] in ("B", "C") or wl.startswith("d7"):
                for d in ep["decisions"]:
                    sel, post = d.get("selected") or {}, d.get("actual_post") or {}
                    if d.get("status") == "COMMITTED" and sel.get("pred_dst") is not None \
                            and post.get("u_dst") is not None:
                        errors.append(float(post["u_dst"]) - float(sel["pred_dst"]))
    paths: list[Path] = []
    if errors:
        paths += fig_mu_errors(errors, m_u, out)
    if len(chosen) == len(d1_ids):
        paths += fig_d1_timeline([chosen[i] for i in d1_ids], "c2", out)
    return paths


# ---------------------------------------------------------------- component figures (5.3)
MODEL_LABEL = {"linear_regression": "Linear regression", "random_forest": "Random forest",
               "xgboost": "XGBoost (deployed)", "moving_average_w3": "Moving average (3)",
               "analytical": "Analytical formula", "direct_rf": "Direct RF (deployed)",
               "hybrid_rf": "Hybrid RF"}


def fig_forecast_skill(skill: Mapping[str, Any], out: Path) -> list[Path]:
    """RMSE / persistence per workload and model (test; hot-switch = unseen)."""
    cats = list(skill["test"]) + list(skill["unseen"])
    data = {**skill["test"], **skill["unseen"]}
    models = ["xgboost", "random_forest", "linear_regression", "moving_average_w3"]
    col = {"xgboost": PAL[0], "random_forest": PAL[1], "linear_regression": PAL[2],
           "moving_average_w3": PAL[4]}
    fig, ax = plt.subplots(figsize=(7.2, 3.0))
    width = 0.8 / len(models)
    for k, m in enumerate(models):
        xs = [i + (k - (len(models) - 1) / 2) * width for i in range(len(cats))]
        vals = [data[c][m] for c in cats]
        ax.bar(xs, vals, width * 0.92, color=col[m], label=MODEL_LABEL[m], zorder=2)
        bar_labels(ax, xs, vals, fmt="{:.2f}", size=6.8, rotate=True, pad=0.02)
    ax.axhline(1.0, color="black", linewidth=0.8, linestyle="--", zorder=1, label="Persistence = 1")
    ax.set_ylim(0, 1.8)
    ax.axvspan(len(skill["test"]) - 0.5, len(cats) - 0.5, color="#f2f2f2", zorder=0)
    ax.set_xticks(range(len(cats)), [c + (" (unseen)" if c in skill["unseen"] else "") for c in cats])
    ax.set_ylabel("RMSE / RMSE of persistence")
    ax.set_title("Forecast error relative to persistence, per workload (lower is better)", loc="left")
    ax.grid(axis="y", linewidth=0.4, color="#e3e3e3", zorder=0)
    ax.legend(ncol=5, loc="upper left", bbox_to_anchor=(0, -0.12), fontsize=7.5)
    return save(fig, out, "fig5_forecast_skill")


def fig_forecast_coverage(cov: Mapping[str, Any], out: Path) -> list[Path]:
    """One-sided coverage of U <= U_hat + m_f at run time (OOD gate on), per workload."""
    sp = cov["splits"]
    cats = [("validation", "all", "validation\n(all)")]
    cats += [("test", w, w) for w in ("stable", "gradual", "burst", "oscillating")]
    cats += [("unseen", "hot-switch", "hot-switch\n(unseen)")]
    vals = [sp[s]["runtime"][w]["coverage_one_sided"] for s, w, _ in cats]
    fig, ax = plt.subplots(figsize=(7.0, 2.9))
    bars = ax.bar(range(len(cats)), vals, 0.6, color=[PAL[6]] + [PAL[0]] * 4 + [PAL[1]], zorder=2)
    for b, v in zip(bars, vals):
        ax.text(b.get_x() + b.get_width() / 2, v + 0.006, f"{v:.3f}", ha="center", va="bottom",
                fontsize=8, zorder=4,
                bbox={"facecolor": "white", "edgecolor": "none", "pad": 0.4, "alpha": 0.9})
    ax.axhline(0.95, color="black", linewidth=0.8, linestyle="--", zorder=3)
    ax.text(len(cats) - 0.55, 0.953, "target 0.95", ha="right", va="bottom", fontsize=7.5)
    ax.set_xticks(range(len(cats)), [c[2] for c in cats])
    ax.set_ylim(0.6, 1.04)
    ax.set_ylabel("coverage P(U <= U_hat + m_f)")
    ax.set_title(f"Coverage of the forecast margin m_f = {cov['m_f_global']:.3f} at run time", loc="left")
    ax.grid(axis="y", linewidth=0.4, color="#e3e3e3", zorder=0)
    return save(fig, out, "fig5_forecast_coverage")


def fig_feature_importance(fi: Mapping[str, float], out: Path, top: int = 10) -> list[Path]:
    items = sorted(fi.items(), key=lambda kv: kv[1], reverse=True)[:top][::-1]
    fig, ax = plt.subplots(figsize=(5.6, 0.28 * top + 0.8))
    ax.barh([k for k, _ in items], [v for _, v in items], color=ACCENT, zorder=2)
    for i, (k, v) in enumerate(items):
        ax.text(v, i, f" {v:.3f}", va="center", fontsize=6.5)
    ax.set_xlabel("importance (XGBoost gain, normalised)")
    ax.set_title(f"Top {top} features of the load forecaster", loc="left")
    ax.grid(axis="x", linewidth=0.4, color="#e3e3e3", zorder=0)
    return save(fig, out, "fig5_feature_importance")


def fig_outcome_models(test: Mapping[str, Any], margin: Mapping[str, Any], out: Path) -> list[Path]:
    """Test RMSE of the predicted destination utilization after migration, per model."""
    models = [m for m in ("analytical", "hybrid_rf", "direct_rf") if m in test["metrics"]]
    vals = [test["metrics"][m]["u_dst_post"]["rmse"] for m in models]
    fig, ax = plt.subplots(figsize=(5.2, 2.6))
    bars = ax.bar(range(len(models)), vals, 0.55,
                  color=[{"analytical": PAL[5], "hybrid_rf": PAL[1], "direct_rf": PAL[0]}.get(m, PAL[2])
                         for m in models], zorder=2)
    for b, v in zip(bars, vals):
        ax.text(b.get_x() + b.get_width() / 2, v + 0.002, f"{v:.3f}", ha="center", va="bottom", fontsize=8)
    ax.set_xticks(range(len(models)), [MODEL_LABEL.get(m, m) for m in models])
    ax.set_ylabel("RMSE of U_dst after migration")
    ax.set_ylim(0, max(vals) * 1.15)
    ax.set_title(f"Post-migration outcome model, test set (n = {test['n']} migrations)", loc="left")
    ax.grid(axis="y", linewidth=0.4, color="#e3e3e3", zorder=0)
    return save(fig, out, "fig5_outcome_models")


def fig_decision_time(rows: Sequence[Mapping[str, str]], out: Path) -> list[Path]:
    """Median over episodes of the per-episode P95 decision time, per method (scenario B)."""
    methods = ["full", "ndt_no_feedback", "forecast_only", "threshold", "static"]
    vals = [median([v for v in (num(r["decision_p95_ms"]) for r in rows if r["method"] == m)
                    if v is not None]) for m in methods]
    fig, ax = plt.subplots(figsize=(6.6, 2.7))
    bars = ax.bar(range(len(methods)), vals, 0.55, color=[colors_for(methods)[m] for m in methods], zorder=2)
    for b, v in zip(bars, vals):
        ax.text(b.get_x() + b.get_width() / 2, v + 0.15, f"{v:.2f}", ha="center", va="bottom", fontsize=8)
    ax.set_xticks(range(len(methods)), [LABELS[m].replace("NDT no ", "NDT no\n") for m in methods])
    ax.set_ylabel("P95 decision time (ms)")
    ax.set_ylim(0, max(vals) * 1.18)
    ax.set_title("Time to decide one control cycle (period 1000 ms), median of 50 runs", loc="left")
    ax.grid(axis="y", linewidth=0.4, color="#e3e3e3", zorder=0)
    return save(fig, out, "fig5_decision_time")


# ------------------------------------------------- 05/12 analyses (results/sensitivity)
def horizon_budget(fid: Mapping[str, Any]) -> tuple[float, float, float, int]:
    """(collection, decision, transaction) P95 in seconds and h, from runtime_fidelity_*.json."""
    h = fid["horizon"]
    return (h["collection_p95_ms"] / 1000.0, h["decision_p95_ms"] / 1000.0,
            h["transaction_p95_ms"] / 1000.0, int(h["horizon"]["horizon_steps"]))


def fig_horizon_budget(fids: Mapping[str, Mapping[str, Any]], deployed_h: int,
                       out: Path) -> list[Path]:
    """Lead time a forecast must cover (P95 parts, stacked) against the deployed horizon."""
    names = list(fids)
    parts = [horizon_budget(fids[n]) for n in names]
    fig, ax = plt.subplots(figsize=(6.4, 1.2 + 0.45 * len(names)))
    labels = ("collection", "decision (under 11 ms, too thin to see)", "transaction")
    colors = (PAL[2], PAL[7], PAL[0])
    for i, p in enumerate(parts):
        left = 0.0
        for k in range(3):
            ax.barh(i, p[k], 0.5, left=left, color=colors[k], label=labels[k] if i == 0 else None,
                    zorder=2)
            if p[k] >= 0.3:
                ax.text(left + p[k] / 2, i, f"{p[k]:.2f} s", ha="center", va="center", fontsize=7.5,
                        color="white" if k == 2 else "black")
            left += p[k]
        ax.text(left + 0.04, i, f"{left:.2f} s -> h = {p[3]}", va="center", fontsize=7.5)
    ax.axvline(deployed_h, color="black", linewidth=0.8, linestyle="--", zorder=3)
    ax.text(deployed_h - 0.04, (len(names) - 1) / 2, f"deployed h = {deployed_h} s", ha="right",
            va="center", fontsize=7.5)
    ax.set_yticks(range(len(names)), names)
    ax.set_xlim(0, deployed_h + 1.6)
    ax.set_xlabel("time (s), P95 of each part")
    ax.set_title("Lead time a forecast must cover before a migration takes effect", loc="left")
    ax.grid(axis="x", linewidth=0.4, color="#e3e3e3", zorder=0)
    ax.legend(ncol=3, fontsize=7.5, loc="upper left", bbox_to_anchor=(0, -0.32))
    return save(fig, out, "fig5_horizon_budget")


def fig_r95_proxy(fids: Mapping[str, Mapping[str, Any]], out: Path) -> list[Path]:
    """Controller response_p95_ms (median per U bin) per configuration, with its P95."""
    names = list(fids)
    bins = fids[names[0]]["r95_proxy"]["by_u_bin"]
    cats = [f"{b['u_from']:g}-{b['u_to']:g}" if b["u_to"] is not None else f">= {b['u_from']:g}"
            for b in bins]
    fig, ax = plt.subplots(figsize=(6.4, 2.8))
    width = 0.8 / len(names)
    for k, n in enumerate(names):
        rows = fids[n]["r95_proxy"]["by_u_bin"]
        xs = [i + (k - (len(names) - 1) / 2) * width for i in range(len(rows))]
        med = [r["median_ms"] or 0.0 for r in rows]
        hi = [max(0.0, (r["p95_ms"] or 0.0) - (r["median_ms"] or 0.0)) for r in rows]
        rho = fids[n]["r95_proxy"]["spearman_u_vs_response_p95"]
        ax.bar(xs, med, width * 0.9, yerr=[[0.0] * len(rows), hi], capsize=2,
               color=PAL[k], error_kw={"linewidth": 0.7},
               label=f"{n} (Spearman rho = {rho:.2f})", zorder=2)
        bar_labels(ax, xs, med, tops=[m + h for m, h in zip(med, hi)], fmt="{:.2f}", size=6.5,
                   pad=0.02)
    ax.set_xticks(range(len(cats)), cats)
    ax.set_xlabel("controller utilization U")
    ax.set_ylabel("response_p95_ms (ms)")
    ax.set_ylim(0, 1.5)
    ax.set_title("Controller response time does not grow with utilization (bar = median, "
                 "whisker = P95)", loc="left")
    ax.grid(axis="y", linewidth=0.4, color="#e3e3e3", zorder=0)
    ax.legend(fontsize=7.5, loc="upper left", bbox_to_anchor=(0, -0.2), ncol=2)
    return save(fig, out, "fig5_r95_proxy")


def seed_ranges(stab: Mapping[str, Any], model: str) -> dict[str, tuple[float, float, float]]:
    """Per test workload and hot-switch: (deployed seed 42, min, max) of the RMSE ratio."""
    rows = stab["per_seed"][model]
    first = next(r for r in rows if r["seed"] == 42)["metrics"]
    out = {w: (first["test_by_workload"][w], stab["summary"][model]["test_by_workload"][w]["min"],
               stab["summary"][model]["test_by_workload"][w]["max"])
           for w in first["test_by_workload"]}
    s = stab["summary"][model]["unseen"]
    out["hot-switch"] = (first["unseen"]["ratio"], s["min"], s["max"])
    return out


def fig_seed_stability(stab: Mapping[str, Any], out: Path) -> list[Path]:
    """RMSE / persistence of RF and XGBoost refitted with 5 random_state values."""
    models = [("xgboost", PAL[0], "XGBoost (deployed)"), ("random_forest", PAL[1], "Random forest")]
    data = {m: seed_ranges(stab, m) for m, _, _ in models}
    cats = [w for w in WORKLOADS if w in data["xgboost"]] + ["hot-switch"]
    fig, ax = plt.subplots(figsize=(6.6, 2.9))
    width = 0.36
    for k, (m, c, label) in enumerate(models):
        xs = [i + (k - 0.5) * width for i in range(len(cats))]
        vals = [data[m][w][0] for w in cats]
        err = [[data[m][w][0] - data[m][w][1] for w in cats],
               [data[m][w][2] - data[m][w][0] for w in cats]]
        ax.bar(xs, vals, width * 0.92, yerr=err, capsize=2, color=c, label=label,
               error_kw={"linewidth": 0.7}, zorder=2)
        bar_labels(ax, xs, vals, tops=[data[m][w][2] for w in cats], fmt="{:.2f}", size=6.5, pad=0.02)
    ax.axhline(1.0, color="black", linewidth=0.8, linestyle="--", zorder=3)
    ax.axvspan(len(cats) - 1.5, len(cats) - 0.5, color="#f2f2f2", zorder=0)
    ax.set_xticks(range(len(cats)), [c + (" (unseen)" if c == "hot-switch" else "") for c in cats])
    ax.set_ylabel("RMSE / RMSE of persistence")
    ax.set_title(f"Forecast error across {len(stab['meta']['seeds'])} random seeds "
                 "(bar = deployed seed, whisker = min-max)", loc="left")
    ax.grid(axis="y", linewidth=0.4, color="#e3e3e3", zorder=0)
    ax.legend(fontsize=7.5, loc="upper left")
    return save(fig, out, "fig5_seed_stability")


def p_labels(stats_path: Path, holm: bool) -> dict[str, str]:
    """``p_Holm = ...`` for the confirmatory comparisons (B), the unadjusted ``p = ...`` for
    descriptive ones (B2, C), as the reports print them."""
    comp = json.loads(stats_path.read_text(encoding="utf-8"))["comparisons"]
    out = {}
    for m, c in comp.items():
        p = c.get("p_holm") if holm else (c.get("test") or {}).get("p_value")
        if p is not None:
            out[m] = f"{'p_Holm' if holm else 'p'} = {p:.2g}"
    return out


def main(argv: Sequence[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=(__doc__ or "").splitlines()[0])
    ap.add_argument("--out", type=Path, default=RES / "figures/chapter5")
    ap.add_argument("--replay", type=Path, help="replay index.json (optional, from the VM export)")
    ap.add_argument("--d1", nargs=2, default=["D-full-d1-s9802", "DA-full_no_hard_gate-d1-s9802"])
    ap.add_argument("--m-u", type=float, default=0.1386)
    args = ap.parse_args(argv)
    plt.style.use(STYLE)
    paths: list[Path] = []
    camp = RES / "campaign"
    b_methods = ["full", "threshold", "forecast_only", "ndt_no_feedback", "static"]
    b_sum = read_csv(camp / "B/summary.csv")
    paths += fig_workload_bars(summary_cells(b_sum, "overload_time_s"), b_methods,
                               "overload time M2 (s)", "Overload time per workload, Full vs. baselines (4 controllers, 40 switches)",
                               50, args.out, "fig5_B_overload_by_workload")
    paths += fig_workload_bars(summary_cells(b_sum, "overload_exposure_us"), b_methods,
                               "overload exposure (U-s above 1)",
                               "Overload severity per workload, Full vs. baselines (4 controllers, 40 switches)", 4, args.out,
                               "fig5_B_exposure_by_workload")
    b_eps = read_csv(camp / "episodes_B.csv")
    paths += fig_win_tie_loss(b_eps, ["static", "forecast_only", "threshold", "ndt_no_feedback"],
                              p_labels(camp / "B/stats_overload_time_s.json", True),
                              "Full vs. each baseline: which had less overload time in the same run (50 pairs)",
                              args.out, "fig5_B_win_tie_loss")
    b2_methods = ["full", "threshold", "static"]
    paths += fig_workload_bars(summary_cells(read_csv(camp / "B2/summary.csv"), "overload_time_s"),
                               b2_methods, "overload time M2 (s)",
                               "Overload time per workload, Full vs. baselines (2 controllers, 20 switches)", 50, args.out,
                               "fig5_B2_overload_by_workload")
    paths += fig_win_tie_loss(read_csv(camp / "episodes_B2.csv"), ["static", "threshold"],
                              p_labels(camp / "B2/stats_overload_time_s.json", False),
                              "Full vs. each baseline, 2 controllers: less overload time in the same run (50 pairs)",
                              args.out, "fig5_B2_win_tie_loss")
    c_methods = ["full", "full_analytical", "full_zero_margin", "full_random_rank", "full_no_cooldown"]
    c_sum = read_csv(camp / "C/summary.csv") + b_sum
    paths += fig_workload_bars(summary_cells(c_sum, "overload_time_s"), c_methods,
                               "overload time M2 (s)", "Overload time when one component of Full is removed or replaced",
                               25, args.out, "fig5_C_overload_by_workload")
    paths += fig_win_tie_loss(read_csv(camp / "episodes_C.csv") + b_eps, c_methods[1:],
                              p_labels(camp / "C/stats_overload_time_s.json", False),
                              "Full vs. each ablated variant: less overload time in the same run (50 pairs)",
                              args.out, "fig5_C_win_tie_loss")
    paths += fig_d7(d7_levels(read_csv(camp / "episodes_D.csv")), args.out)
    sens = RES / "sensitivity"
    paths += fig_alpha(json.loads((sens / "margin_alpha.json").read_text())["rows"], args.out)
    paths += fig_horizon(json.loads((sens / "horizon.json").read_text())["rows"], args.out)
    paths += fig_oracle(read_csv(camp / "episodes_F.csv"), args.out)
    fdir = ROOT / "data/models/forecasting/forecast-models-v4"
    odir = ROOT / "data/models/outcome/post-migration-v2"
    paths += fig_forecast_skill(json.loads((fdir / "skill_vs_persistence.json").read_text()), args.out)
    paths += fig_forecast_coverage(json.loads((RES / "coverage/forecast_v4_coverage.json").read_text()),
                                   args.out)
    paths += fig_feature_importance(json.loads((fdir / "feature_importance.json").read_text())["xgboost"],
                                    args.out)
    paths += fig_outcome_models(json.loads((odir / "test_metrics.json").read_text()),
                                json.loads((odir / "uncertainty_margin.json").read_text()), args.out)
    paths += fig_decision_time(b_eps, args.out)
    fids = {"4 controllers": json.loads((sens / "runtime_fidelity_4c.json").read_text()),
            "2 controllers": json.loads((sens / "runtime_fidelity_2c.json").read_text())}
    paths += fig_horizon_budget(fids, int(fids["4 controllers"]["meta"]["provisional_h"]), args.out)
    paths += fig_r95_proxy(fids, args.out)
    paths += fig_seed_stability(json.loads((sens / "forecast_seed_stability_4c.json").read_text()),
                                args.out)
    if args.replay:
        paths += replay_figures(args.replay, args.out, args.d1, args.m_u)
    for p in paths:
        if p.suffix == ".png":
            print(p.relative_to(ROOT) if p.is_relative_to(ROOT) else p)
    return 0


if __name__ == "__main__":
    sys.exit(main())
