#!/usr/bin/env python3
"""Capacity benchmark of 4C40S: flow-setup latency (probe on) and processed Packet-In
(probe off) against the new-flow rate, one distinct colour, line style and marker per
controller.

    python3 scripts/analysis/plot_capacity_4c.py --out results/figures/chapter5
"""
from __future__ import annotations

import argparse
import csv
import json
import statistics
import sys
from collections import defaultdict
from collections.abc import Mapping, Sequence
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from scripts.analysis.plot_chapter5 import PAL, STYLE, plt, save  # noqa: E402

MARKERS = ("o", "s", "^", "D")
STYLES = ("-", "--", "-.", ":")
REFERENCE_RATE = 90.0   # flows/s, the healthy level the safe capacity is measured at


def medians(rows: Sequence[Mapping[str, str]], experiment: str, column: str
            ) -> dict[tuple[str, float], float]:
    """(controller, rate) -> median over repeats. ``column`` may contain ``{c}``, replaced by
    the row's controller (per-controller columns such as ``setup_p95_ms_c1``)."""
    values: dict[tuple[str, float], list[float]] = defaultdict(list)
    for r in rows:
        col = column.format(c=r["controller"])
        if r["experiment"] == experiment and r.get("valid") == "True" and r.get(col):
            values[(r["controller"], float(r["target_new_flow_rate"]))].append(float(r[col]))
    if not values:
        raise ValueError(f"no valid row of {experiment} with {column}")
    return {k: statistics.median(v) for k, v in values.items()}


def fig_capacity(rows: Sequence[Mapping[str, str]], capacity: Mapping[str, Mapping[str, float]],
                 out: Path) -> list[Path]:
    latency = medians(rows, "capacity-4c40s-fine", "setup_p95_ms_{c}")
    processed = medians(rows, "capacity-4c40s-noprobe-fine", "processed_packet_in_rate_mean")
    fig, (a, b) = plt.subplots(1, 2, figsize=(8.2, 3.0), gridspec_kw={"wspace": 0.3})
    for k, c in enumerate(sorted(capacity)):
        for ax, data in ((a, latency), (b, processed)):
            xs = sorted(x for cc, x in data if cc == c)
            label = (f"{c}: knee {capacity[c]['setup_knee_rate_fps']:g} flows/s" if ax is a
                     else f"{c}: c_safe {capacity[c]['c_safe_pps']:.1f} pps")
            ax.plot(xs, [data[(c, x)] for x in xs], color=PAL[k % len(PAL)],
                    marker=MARKERS[k % 4], ms=3.5, linestyle=STYLES[k % 4], linewidth=1.5,
                    label=label)
    for ax, (y_text, loc) in ((a, (250.0, "upper left")), (b, (1900.0, "lower right"))):
        ax.axvline(REFERENCE_RATE, color="black", linewidth=0.8, linestyle=":")
        ax.text(REFERENCE_RATE + 3, y_text, "90 flows/s\n(reference)", fontsize=7)
        ax.grid(linewidth=0.4, color="#e3e3e3")
        ax.set_xlabel("new-flow rate (flows/s)")
        ax.legend(fontsize=7, loc=loc)
    a.set_ylabel("flow-setup latency P95 (ms)\n(1000 = probe timeout)")
    a.set_title("(a) Flow-setup latency, probe on (median of 5 runs)", loc="left", fontsize=9)
    b.set_ylabel("processed Packet-In (pps)")
    b.set_title("(b) Processed Packet-In, probe off (median of 5 runs)", loc="left", fontsize=9)
    return save(fig, out, "fig5_capacity_4c")


def main(argv: Sequence[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=(__doc__ or "").splitlines()[0])
    ap.add_argument("--runs", type=Path, default=ROOT / "data/benchmarks/capacity_runs_4c40s.csv")
    ap.add_argument("--capacity", type=Path,
                    default=ROOT / "data/benchmarks/controller_capacity_v5_noprobe.json")
    ap.add_argument("--out", type=Path, default=ROOT / "results/figures/chapter5")
    args = ap.parse_args(argv)
    plt.rcParams.update(STYLE)
    with args.runs.open(encoding="utf-8", newline="") as handle:
        rows = list(csv.DictReader(handle))
    capacity = json.loads(args.capacity.read_text(encoding="utf-8"))["controllers"]
    for p in fig_capacity(rows, capacity, args.out):
        print(p)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
