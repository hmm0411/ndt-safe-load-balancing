#!/usr/bin/env python3
"""Remaining figures of the evaluation chapter, same style as plot_chapter5.py.

From the committed results (run anywhere):
  fig5_M2_audit       M2 counted (1 s per snapshot) vs M2 over real intervals, per episode
  fig5_status_mix     share of decision outcomes per method (plan B) and per D7 level (Full)
  fig5_VX_d8          d8 flapping telemetry: Full vs Recovery Gate v2 (needs episodes_VX.csv)
  fig5_VX_cooldown    fixed / state-aware / no cooldown (needs episodes_V.csv, episodes_VX.csv)
  fig5_VL_feedback    m_f and M2 per phase of the 1200 s episodes (needs VL/vl_feedback.json)
From the raw episode folders (only on the VM, ``--runs``):
  fig5_workloads      U of every controller under Static, one panel per workload (seed 9801)
  fig5_data_age       CDF of the snapshot data age in the clean plan B, freshness limit marked

    python3 scripts/analysis/plot_final.py --out results/figures/chapter5 \
        [--runs data/experiment_runs/campaign_4c]
A figure whose input is missing is skipped with a note, never drawn from partial data.
"""
from __future__ import annotations

import argparse
import json
import sys
from collections import Counter
from collections.abc import Mapping, Sequence
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

import yaml  # noqa: E402

from scripts.analysis.plot_chapter5 import (  # noqa: E402
    ACCENT,
    METHOD_COLOR,
    PAL,
    bar_labels,
    LABELS,
    LOSS,
    STYLE,
    median,
    num,
    plt,
    read_csv,
    save,
)

RES = ROOT / "results"
CAMP = RES / "campaign"
WORKLOADS = ("stable", "gradual", "burst", "oscillating", "hot_switch")
B_METHODS = ("static", "threshold", "forecast_only", "ndt_no_feedback", "full")
# decision outcomes, in reading order; executed = COMMITTED + RESTORED
STATUS_GROUPS = (("executed", ("COMMITTED", "RESTORED")), ("no risk", ("NO_RISK",)),
                 ("not ready", ("NOT_READY",)), ("deferred (cooldown)", ("DEFERRED",)),
                 ("invalid snapshot", ("INVALID_SNAPSHOT",)),
                 ("no safe action", ("NO_SAFE_ACTION",)),
                 ("no beneficial action", ("NO_BENEFICIAL_ACTION",)),
                 ("stale decision aborted", ("ABORT_STALE_DECISION",)))
STATUS_COLORS = (PAL[0], "#d9d9d9", PAL[3], PAL[2], PAL[4], PAL[7], PAL[6], PAL[1])
V2_COLOR = {**METHOD_COLOR, "full_rk3": PAL[5], "full_cv2": PAL[6]}
EXTRA_LABELS = {**LABELS, "full_cv2": "State-aware cooldown", "full_rk3": "Recovery Gate"}
VX_NAMES = {"full": "Twinning-rate rule (60 s window)", "full_rk3": "Recovery Gate (k = 3)"}


def label(method: str) -> str:
    return EXTRA_LABELS.get(method, method)


# ---------------------------------------------------------------- data shaping (pure)
def status_shares(rows: Sequence[Mapping[str, str]], key: str, keys: Sequence[str]
                  ) -> dict[str, list[float]]:
    """key value (method or workload) -> share of each STATUS_GROUPS entry over all decisions
    of its episodes; statuses outside the groups are counted in no group (reported)."""
    out: dict[str, list[float]] = {}
    for k in keys:
        total: Counter[str] = Counter()
        for r in rows:
            if r[key] == k and r.get("statuses"):
                total.update(json.loads(r["statuses"]))
        n = sum(total.values())
        if n:
            out[k] = [sum(total[s] for s in members) / n for _, members in STATUS_GROUPS]
    return out


def unknown_statuses(rows: Sequence[Mapping[str, str]]) -> set[str]:
    known = {s for _, members in STATUS_GROUPS for s in members}
    seen: set[str] = set()
    for r in rows:
        if r.get("statuses"):
            seen.update(json.loads(r["statuses"]))
    return seen - known


def gate_value(row: Mapping[str, str], key: str) -> float | None:
    raw = row.get("gate_recovery") or ""
    return num(json.loads(raw).get(key)) if raw else None


def gate_share(row: Mapping[str, str]) -> float | None:
    """Share of the decisions inside the fault window that passed the Hard Gate (08/12)."""
    raw = row.get("gate_window") or ""
    check = json.loads(raw) if raw else {}
    n, ok = num(check.get("decisions_in_window")), num(check.get("valid_decisions_in_window"))
    return None if not n or ok is None else ok / n


def spread(values: Sequence[float | None]) -> tuple[float, float, float] | None:
    xs = [v for v in values if v is not None]
    return (median(xs), min(xs), max(xs)) if xs else None


# ---------------------------------------------------------------- figures from results
def fig_m2_audit(episodes: Sequence[Mapping[str, Any]], out: Path) -> list[Path]:
    """Every episode: M2 counted vs M2 over real intervals; D3 (controller stopped, slower
    snapshots) in the loss color, its unobserved time as a vertical bar to the upper bound."""
    fig, ax = plt.subplots(figsize=(4.4, 4.0))
    d3 = [e for e in episodes if e["workload"] == "d3"]
    rest = [e for e in episodes if e["workload"] != "d3"]
    ax.scatter([e["m2_count_s"] for e in rest], [e["m2_dt_s"] for e in rest], s=9,
               color=PAL[0], alpha=0.5, linewidths=0, label=f"all other episodes ({len(rest)})",
               zorder=2)
    for e in d3:
        ax.plot([e["m2_count_s"]] * 2, [e["m2_dt_s"], e["m2_upper_s"]], color=PAL[7],
                linewidth=0.6, alpha=0.6, zorder=2)
    ax.scatter([e["m2_count_s"] for e in d3], [e["m2_dt_s"] for e in d3], s=14, color=PAL[7],
               linewidths=0, label=f"controller stopped fault ({len(d3)}), bar to upper bound",
               zorder=3)
    top = max([e["m2_upper_s"] for e in episodes] + [1.0]) * 1.04
    ax.plot([0, top], [0, top], color="black", linewidth=0.7, linestyle=":", label="y = x",
            zorder=1)
    ax.set_xlim(0, top)
    ax.set_ylim(0, top)
    ax.set_aspect("equal")
    ax.set_xlabel("overload time, 1 s per overloaded snapshot (s)")
    ax.set_ylabel("overload time over real snapshot intervals (s)")
    ax.legend(fontsize=7, loc="lower right")
    ax.set_title("Overload time: 1 s per snapshot vs. real snapshot intervals", loc="left")
    return save(fig, out, "fig5_M2_audit")


def _status_panel(data: Mapping[str, Sequence[float]], names: Sequence[str], title: str,
                  out: Path, name: str) -> list[Path]:
    """One stacked bar per row (share of decision outcomes), share written on each segment
    of at least 4 %."""
    fig, ax = plt.subplots(figsize=(7.0, 0.55 * len(data) + 1.6))
    fig.subplots_adjust(left=0.2, bottom=0.36 if len(data) < 5 else 0.3)
    left = [0.0] * len(data)
    for j, ((gname, _), color) in enumerate(zip(STATUS_GROUPS, STATUS_COLORS)):
        vals = [shares[j] for shares in data.values()]
        ax.barh(range(len(data)), vals, left=left, color=color, height=0.62,
                edgecolor="white", linewidth=0.6, label=gname)
        for i, (l0, v) in enumerate(zip(left, vals)):
            if v >= 0.04:
                dark = color in (PAL[0], PAL[6], PAL[7])
                ax.text(l0 + v / 2, i, f"{v * 100:.0f}%", ha="center", va="center", fontsize=7,
                        color="white" if dark else "black")
        left = [a + v for a, v in zip(left, vals)]
    ax.set_yticks(range(len(data)), names)
    ax.invert_yaxis()
    ax.set_xlim(0, 1)
    ax.set_title(title, loc="left")
    ax.set_xlabel("share of decisions")
    fig.legend(ncol=4, loc="lower left", bbox_to_anchor=(0.02, 0.0), fontsize=7)
    return save(fig, out, name)


def fig_status_mix(b_rows: Sequence[Mapping[str, str]], d_rows: Sequence[Mapping[str, str]],
                   out: Path) -> list[Path]:
    """Share of decision outcomes, as two separate figures: plan B per method (5 workloads
    pooled) and D7 per destination level (Full)."""
    b = status_shares(b_rows, "method", [m for m in B_METHODS if m != "static"])
    full_d7 = [r for r in d_rows if r["method"] == "full" and r["workload"].startswith("d7-")
               and r["episode_id"].startswith("D-")]
    levels = sorted({r["workload"] for r in full_d7})
    d7 = status_shares(full_d7, "workload", levels)
    paths = _status_panel(b, [label(m) for m in b],
                          "Decision outcomes in normal operation (5 workloads pooled, 50 runs each)",
                          out, "fig5_status_mix_methods")
    paths += _status_panel(d7, [f"destination load {lvl.split('-u')[1][0]}.{lvl.split('-u')[1][1:]}"
                                for lvl in d7],
                           "Decision outcomes of Full, destinations preloaded (10 runs each)",
                           out, "fig5_status_mix_d7")
    return paths


def _bars(ax: Any, groups: Sequence[str], series: Sequence[tuple[str, str, Sequence[Any]]]
          ) -> None:
    """series: (label, color, [(median, min, max) or None per group]); median bars with
    min-max whiskers, side by side."""
    width = 0.8 / len(series)
    for i, (lab, color, cells) in enumerate(series):
        xs = [j + (i - (len(series) - 1) / 2) * width for j in range(len(groups))]
        med = [c[0] if c else 0.0 for c in cells]
        lo = [c[0] - c[1] if c else 0.0 for c in cells]
        hi = [c[2] - c[0] if c else 0.0 for c in cells]
        ax.bar(xs, med, width * 0.92, color=color, label=lab, zorder=2)
        ax.errorbar(xs, med, yerr=[lo, hi], fmt="none", ecolor="#333333", elinewidth=0.6,
                    capsize=1.4, zorder=3)
        tops = [m + h for m, h in zip(med, hi)]
        span = max(tops + [1e-9])
        bar_labels(ax, xs, [round(v, 2) for v in med], tops=tops, fmt="{:g}", size=7, pad=span * 0.02)
    ax.set_xticks(range(len(groups)), groups)
    ax.grid(axis="y", linewidth=0.4, color="#e3e3e3", zorder=0)


def fig_vx_d8(rows: Sequence[Mapping[str, str]], out: Path) -> list[Path]:
    """d8: time from the last freeze to the first decision with a forecast, c2 overload after
    the fault, and M2, Full (v1) vs Recovery Gate v2 (median, min-max over 10 seeds)."""
    methods = (("full", V2_COLOR["full"]), ("full_rk3", V2_COLOR["full_rk3"]))
    metrics = (("passed the Hard Gate\nin the window (share)", gate_share),
               ("ready after the\nlast freeze (s)", lambda r: gate_value(r, "ready_after_fault_s")),
               ("c2 overload after\nthe fault (s)",
                lambda r: num(r.get("step_overload_after_fault_s"))),
               ("overload time (s)", lambda r: num(r.get("overload_time_s"))))
    fig, axes = plt.subplots(1, 4, figsize=(7.6, 2.5))
    fig.subplots_adjust(wspace=0.45)
    for ax, (name, get) in zip(axes, metrics):
        series = [(VX_NAMES.get(m, label(m)), c, [spread([get(r) for r in rows
                                         if r["method"] == m and r["workload"] == "d8"])])
                  for m, c in methods]
        _bars(ax, [""], series)
        ax.set_xticks([])
        ax.set_title(name, loc="left", fontsize=8)
    handles, names = axes[0].get_legend_handles_labels()
    fig.legend(handles, names, ncol=2, loc="upper left", bbox_to_anchor=(0.02, 0.02), fontsize=7.5)
    invalid = int(sum(num(r.get("executed_on_invalid")) or 0.0 for r in rows
                      if r["workload"] == "d8"))
    fig.suptitle("Flapping telemetry: c2 data freezes 5 s in every 10 s for 60 s; migrations "
                 f"executed on an invalid snapshot: {invalid}", x=0.01, y=1.08, ha="left",
                 fontsize=9)
    return save(fig, out, "fig5_VX_d8")


def fig_vx_cooldown(rows: Sequence[Mapping[str, str]], out: Path) -> list[Path]:
    """M2 (median, min-max) and total migrations per workload for fixed, state-aware and no
    cooldown on the same seeds; ping-pongs written above the migration bars."""
    methods = (("full", V2_COLOR["full"]), ("full_cv2", V2_COLOR["full_cv2"]),
               ("full_no_cooldown", V2_COLOR["full_no_cooldown"]))
    wls = ("gradual", "oscillating", "hot_switch")
    names = [w.replace("_", "-") for w in wls]
    fig, (a1, a2) = plt.subplots(1, 2, figsize=(7.4, 2.7))
    _bars(a1, names, [(label(m) if m != "full" else "Fixed cooldown 37 s (Full)", c,
                       [spread([num(r["overload_time_s"]) for r in rows
                                if r["method"] == m and r["workload"] == w]) for w in wls])
                      for m, c in methods])
    a1.set_ylabel("overload time (s)")
    width = 0.8 / len(methods)
    for i, (m, c) in enumerate(methods):
        for j, w in enumerate(wls):
            mine = [r for r in rows if r["method"] == m and r["workload"] == w]
            mig = sum(num(r["migrations"]) or 0.0 for r in mine)
            pp = int(sum(num(r["ping_pongs"]) or 0.0 for r in mine))
            x = j + (i - (len(methods) - 1) / 2) * width
            a2.bar(x, mig, width * 0.92, color=c, zorder=2)
            a2.text(x, mig + 0.8, f"{mig:g}" + (f"\n({pp} ping-pong)" if pp else ""),
                    ha="center", va="bottom", fontsize=6.5)
    a2.set_xticks(range(len(wls)), names)
    a2.set_ylabel("migrations (10 episodes)")
    a2.set_ylim(0, a2.get_ylim()[1] * 1.2)
    a2.grid(axis="y", linewidth=0.4, color="#e3e3e3", zorder=0)
    handles, names_ = a1.get_legend_handles_labels()
    fig.legend(handles, names_, ncol=3, loc="upper left", bbox_to_anchor=(0.02, 0.02),
               fontsize=7.5)
    fig.suptitle("Fixed, state-aware and no cooldown between migrations (same 10 seeds)", x=0.01, y=1.02, ha="left",
                 fontsize=9)
    return save(fig, out, "fig5_VX_cooldown")


def fig_vl_feedback(groups: Mapping[str, Mapping[str, Any]], out: Path) -> list[Path]:
    """VL: the largest m_f at each phase end and M2 per phase (medians over 10 seeds),
    fixed (NDT no feedback) vs adaptive (Full), per workload."""
    phases = ("30-300", "300-600", "600-900", "900-end")
    wls = ("oscillating", "hot_switch")
    methods = (("ndt_no_feedback", PAL[1]), ("full", PAL[0]))
    fig, axes = plt.subplots(2, 2, figsize=(7.4, 4.4), sharex=True)
    for col, w in enumerate(wls):
        for m, c in methods:
            g = groups.get(f"{m} {w}")
            if not g:
                continue
            axes[0][col].plot(phases, [v if v is not None else float("nan")
                                       for v in g["mf_by_phase"]], marker="o" if m == "full" else "s",
                              markersize=4, color=c, linewidth=1.6,
                              linestyle="-" if m == "full" else "--",
                              label=label(m) + (" (fixed margins)" if m != "full" else " (adaptive)"))
            axes[1][col].plot(phases, g["m2_by_phase"], marker="o" if m == "full" else "s",
                              markersize=4, color=c, linewidth=1.6,
                              linestyle="-" if m == "full" else "--")
            for x, v in enumerate(g["m2_by_phase"]):
                if not v:
                    continue
                axes[1][col].annotate(f"{v:g}", (x, v), textcoords="offset points",
                                      xytext=(6 if m == "full" else -6, 4), ha="left" if m == "full" else "right", fontsize=6.5)
        axes[0][col].set_title(w.replace("_", "-"), loc="left")
        for row in (0, 1):
            axes[row][col].grid(axis="y", linewidth=0.4, color="#e3e3e3", zorder=0)
        axes[1][col].set_xlabel("phase (s since workload start)")
        for row in (0, 1):
            axes[row][col].margins(x=0.12)
    axes[0][0].set_ylabel("forecast margin m_f\n(largest controller)")
    axes[1][0].set_ylabel("overload time in phase (s)")
    axes[0][0].legend(fontsize=7)
    fig.suptitle("20-minute runs: fixed vs. online-calibrated margins (median of 10 seeds)",
                 x=0.01, ha="left", fontsize=9)
    return save(fig, out, "fig5_VL_feedback")


# ---------------------------------------------------------------- figures from raw episodes
def fig_workloads(runs: Path, capacity: Mapping[str, float], out: Path,
                  seed: int = 9801) -> list[Path]:
    """U of every controller under Static (no migration, so the offered load is visible)."""
    from src.experiments.final_evaluation import campaign as cp

    fig, axes = plt.subplots(1, len(WORKLOADS), figsize=(7.6, 1.9), sharey=True)
    for ax, w in zip(axes, WORKLOADS):
        run = runs / f"B-static-{w.replace('_', '-')}-s{seed}"
        meta = json.loads((run / "meta.json").read_text(encoding="utf-8"))
        start = cp._time(meta["workload_started_at"])
        samples, _ = cp.utilization_samples(cp.read_jsonl(run / "snapshots.jsonl"), capacity,
                                            start, 0.0)
        # drop the teardown after the workload ends (U falls to 0 there)
        end = float(meta.get("duration_s") or 240.0) - 2.0
        samples = [(t, u) for t, u in samples if t <= end]
        for k, cid in enumerate(sorted(capacity)):
            ax.plot([t for t, _ in samples], [u.get(cid, float("nan")) for _, u in samples],
                    color=PAL[k % len(PAL)], linewidth=1.1, label=cid)
        ax.axhline(1.0, color=LOSS, linewidth=0.6, linestyle=":")
        ax.axvspan(0, 30, color="#eeeeee", zorder=0)
        ax.set_title(w.replace("_", "-"), loc="left")
        ax.set_xlabel("time (s)")
    axes[0].set_ylabel("U under Static")
    axes[0].legend(fontsize=6.5, ncol=2, loc="upper left")
    fig.suptitle(f"Load of each controller without migration (Static), seed {seed}; "
                 "warm-up shaded", x=0.01,
                 y=1.1, ha="left", fontsize=9)
    return save(fig, out, "fig5_workloads")


def fig_data_age(runs: Path, warmup_s: float, limit_ms: float, out: Path) -> list[Path]:
    """CDF of max_data_age_ms over every snapshot after the warm-up of the clean plan B."""
    from src.experiments.final_evaluation import campaign as cp

    ages: list[float] = []
    for meta_path in sorted(runs.glob("B-*/meta.json")):
        meta = json.loads(meta_path.read_text(encoding="utf-8"))
        start = cp._time(meta["workload_started_at"])
        for snap in cp.read_jsonl(meta_path.parent / "snapshots.jsonl"):
            age = num((snap.get("quality") or {}).get("max_data_age_ms"))
            if age is not None and cp._time(snap["created_at"]) - start >= warmup_s:
                ages.append(age)
    if not ages:
        raise ValueError("no data age in plan B snapshots")
    ages.sort()
    p95 = ages[min(len(ages) - 1, int(0.95 * len(ages)))]
    fig, ax = plt.subplots(figsize=(5.0, 2.8))
    ax.plot(ages, [(i + 1) / len(ages) for i in range(len(ages))], color=ACCENT, linewidth=1.3)
    ax.axvline(limit_ms, color=LOSS, linewidth=1.0, linestyle="--",
               label=f"freshness limit {limit_ms:.0f} ms")
    ax.axvline(p95, color=PAL[6], linewidth=1.0, linestyle=":", label=f"P95 {p95:.0f} ms")
    ax.set_xlabel("data age of the snapshot (ms)")
    ax.set_ylabel("cumulative share")
    ax.set_xlim(0, max(limit_ms * 1.1, ages[-1]))
    ax.grid(linewidth=0.4, color="#e3e3e3", zorder=0)
    ax.legend(fontsize=7, loc="lower right")
    ax.set_title(f"Snapshot data age in normal operation ({len(ages)} snapshots)", loc="left")
    return save(fig, out, "fig5_data_age")


def main(argv: Sequence[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=(__doc__ or "").splitlines()[0])
    ap.add_argument("--out", type=Path, default=RES / "figures/chapter5")
    ap.add_argument("--runs", type=Path, help="raw episode folders (VM): workloads, data age")
    ap.add_argument("--config", type=Path, default=ROOT / "configs/experiments/campaign_4c_v1.yaml")
    args = ap.parse_args(argv)
    plt.rcParams.update(STYLE)
    paths: list[Path] = []
    notes: list[str] = []

    audit = [RES / "sensitivity/m2_dt_audit/m2_dt_audit.json",
             RES / "sensitivity/m2_dt_audit_2c/m2_dt_audit.json"]
    episodes = [e for p in audit if p.exists()
                for e in json.loads(p.read_text(encoding="utf-8"))["episodes"]]
    paths += fig_m2_audit(episodes, args.out) if episodes else []
    b = read_csv(CAMP / "episodes_B.csv")
    d = read_csv(CAMP / "episodes_D10.csv")
    unknown = unknown_statuses(b + d)
    if unknown:
        notes.append(f"statuses in no group of fig5_status_mix: {sorted(unknown)}")
    paths += fig_status_mix(b, d, args.out)
    vx, v = CAMP / "episodes_VX.csv", CAMP / "episodes_V.csv"
    if vx.exists() and v.exists():
        vx_rows = read_csv(vx)
        paths += fig_vx_d8(vx_rows, args.out)
        paths += fig_vx_cooldown([*read_csv(v), *vx_rows], args.out)
    else:
        notes.append("episodes_VX.csv missing: fig5_VX_d8, fig5_VX_cooldown skipped")
    vl = CAMP / "VL/vl_feedback.json"
    if vl.exists():
        paths += fig_vl_feedback(json.loads(vl.read_text(encoding="utf-8"))["groups"], args.out)
    else:
        notes.append("VL/vl_feedback.json missing: fig5_VL_feedback skipped")
    if args.runs:
        cfg = yaml.safe_load(args.config.read_text(encoding="utf-8"))
        capacity = {str(k): float(x["c_safe_pps"]) for k, x in json.loads(
            (ROOT / str(cfg["capacity"])).read_text(encoding="utf-8"))["controllers"].items()}
        telemetry = yaml.safe_load((ROOT / "configs/telemetry.yaml").read_text(encoding="utf-8"))
        paths += fig_workloads(args.runs, capacity, args.out)
        paths += fig_data_age(args.runs, float(cfg["warmup_s"]),
                              float(telemetry["freshness_max_age_ms"]), args.out)
    else:
        notes.append("no --runs: fig5_workloads, fig5_data_age skipped (raw data on the VM)")
    for p in paths:
        print(p.relative_to(ROOT) if p.is_relative_to(ROOT) else p)
    for n in notes:
        print("note: " + n)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
