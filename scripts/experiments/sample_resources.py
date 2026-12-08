#!/usr/bin/env python3
"""CPU and RAM of the system's processes during a campaign queue (v2, declared 06/12).

  sample  every second, per process group: summed CPU % (of one core) and RSS (MB), plus the
          whole VM (CPU %, used RAM, load average), appended to a CSV until stopped:
            python3 scripts/experiments/sample_resources.py sample --out <csv>
  report  mean per method over each episode's decision phase (warm-up end -> loop end, from
          meta.json), episode = unit:
            python3 scripts/experiments/sample_resources.py report --samples <csv> \
                --runs data/experiment_runs/campaign_4c --prefix V- --out results/campaign/V

Groups by command line: controller (ryu-manager, c1-c4 by OpenFlow port), orchestrator
(uvicorn src.orchestrator.app: telemetry, twin, forecaster, outcome model and decision in ONE
process, so no per-module RAM is claimed), ovs (ovs-vswitchd), mininet (mininet: hosts).
Read-only: it never signals or changes a process.
"""
from __future__ import annotations

import argparse
import csv
import json
import os
import statistics
import time
from collections.abc import Mapping, Sequence
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

FIELDS = ("t_utc", "group", "processes", "cpu_percent", "rss_mb")
PORTS = {"6653": "c1", "6654": "c2", "6655": "c3", "6656": "c4"}


def group_of(cmdline: Sequence[str]) -> str | None:
    text = " ".join(cmdline)
    if "ryu-manager" in text:
        for i, part in enumerate(cmdline):
            if part == "--ofp-tcp-listen-port" and i + 1 < len(cmdline):
                return f"controller_{PORTS.get(cmdline[i + 1], cmdline[i + 1])}"
        return "controller"
    if "src.orchestrator.app" in text:
        return "orchestrator"
    if "ovs-vswitchd" in text:
        return "ovs"
    if text.startswith("mininet:") or " mininet:" in text:
        return "mininet"
    return None


def sample(out: Path, interval: float, seconds: float | None) -> int:
    import psutil

    out.parent.mkdir(parents=True, exist_ok=True)
    new = not out.exists()
    procs: dict[int, Any] = {}
    psutil.cpu_percent(None)
    stop = None if seconds is None else time.monotonic() + seconds
    with out.open("a", newline="", encoding="utf-8") as handle:
        writer = csv.writer(handle)
        if new:
            writer.writerow(FIELDS)
        while stop is None or time.monotonic() < stop:
            time.sleep(interval)
            now = datetime.now(timezone.utc).isoformat()
            groups: dict[str, list[float]] = {}
            alive = set()
            for p in psutil.process_iter(["pid", "cmdline"]):
                try:
                    g = group_of(p.info["cmdline"] or [])
                    if g is None:
                        continue
                    alive.add(p.pid)
                    proc = procs.setdefault(p.pid, p)
                    cpu = proc.cpu_percent(None)       # first call per process is 0
                    rss = proc.memory_info().rss / 2 ** 20
                except (psutil.NoSuchProcess, psutil.AccessDenied, psutil.ZombieProcess):
                    continue
                item = groups.setdefault(g, [0.0, 0.0, 0.0])
                item[0] += 1
                item[1] += cpu
                item[2] += rss
            for pid in set(procs) - alive:
                procs.pop(pid, None)
            for g, (n, cpu, rss) in sorted(groups.items()):
                writer.writerow([now, g, int(n), round(cpu, 2), round(rss, 1)])
            mem = psutil.virtual_memory()
            writer.writerow([now, "vm", os.cpu_count(), psutil.cpu_percent(None),
                             round((mem.total - mem.available) / 2 ** 20, 1)])
            writer.writerow([now, "vm_load1", 0, os.getloadavg()[0], 0])
            handle.flush()
    return 0


def _t(value: str) -> float:
    return datetime.fromisoformat(value.replace("Z", "+00:00")).timestamp()


def episode_means(samples: Sequence[Mapping[str, Any]], start: float, end: float
                  ) -> dict[str, dict[str, float]]:
    """Mean CPU % and RSS per group over [start, end] (seconds since epoch)."""
    acc: dict[str, list[tuple[float, float]]] = {}
    for s in samples:
        t = _t(str(s["t_utc"]))
        if start <= t <= end:
            acc.setdefault(str(s["group"]), []).append((float(s["cpu_percent"]),
                                                        float(s["rss_mb"])))
    return {g: {"cpu_percent": statistics.fmean(c for c, _ in v),
                "rss_mb": statistics.fmean(r for _, r in v), "samples": float(len(v))}
            for g, v in acc.items()}


def report(samples_path: Path, runs: Path, prefix: str, warmup_s: float,
           out: Path) -> dict[str, Any]:
    with samples_path.open(newline="", encoding="utf-8") as handle:
        samples = list(csv.DictReader(handle))
    per_episode = []
    for meta_path in sorted(runs.glob(f"{prefix}*/meta.json")):
        meta = json.loads(meta_path.read_text(encoding="utf-8"))
        if meta.get("status", "OK") != "OK" or not meta.get("workload_started_at"):
            continue
        start = _t(str(meta["workload_started_at"])) + warmup_s
        end = _t(str(meta["workload_started_at"])) + float(meta["loop_s"])
        means = episode_means(samples, start, end)
        if means:
            per_episode.append({"episode_id": meta["episode_id"], "method": meta["method"],
                                "workload": meta["workload"], "groups": means})
    by_method: dict[str, dict[str, dict[str, float]]] = {}
    for method in sorted({e["method"] for e in per_episode}):
        mine = [e for e in per_episode if e["method"] == method]
        groups = sorted({g for e in mine for g in e["groups"]})
        by_method[method] = {g: {k: statistics.median(e["groups"][g][k] for e in mine
                                                      if g in e["groups"])
                                 for k in ("cpu_percent", "rss_mb")} | {
                                 "episodes": float(sum(g in e["groups"] for e in mine))}
                             for g in groups}
    res = {"episodes": per_episode, "by_method_median": by_method,
           "note": "CPU % of one core; median over episodes of the per-episode mean"}
    out.mkdir(parents=True, exist_ok=True)
    (out / "resources.json").write_text(json.dumps(res, indent=2, sort_keys=True) + "\n",
                                        encoding="utf-8")
    lines = ["# CPU and RAM per method (decision phase, median over episodes)", "",
             "| method | group | episodes | CPU % (one core) | RSS / used RAM (MB) |",
             "|---|---|---|---|---|"]
    for method, method_groups in by_method.items():
        for g, v in method_groups.items():
            lines.append(f"| {method} | {g} | {int(v['episodes'])} | {v['cpu_percent']:.1f} | "
                         f"{v['rss_mb']:.0f} |")
    (out / "resources.md").write_text("\n".join(lines) + "\n", encoding="utf-8")
    print("\n".join(lines))
    return res


def main(argv: Sequence[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=(__doc__ or "").splitlines()[0])
    sub = ap.add_subparsers(dest="cmd", required=True)
    s = sub.add_parser("sample")
    s.add_argument("--out", type=Path, required=True)
    s.add_argument("--interval", type=float, default=1.0)
    s.add_argument("--seconds", type=float)
    r = sub.add_parser("report")
    r.add_argument("--samples", type=Path, required=True)
    r.add_argument("--runs", type=Path, required=True)
    r.add_argument("--prefix", default="")
    r.add_argument("--warmup-s", type=float, default=30.0)
    r.add_argument("--out", type=Path, required=True)
    args = ap.parse_args(argv)
    if args.cmd == "sample":
        return sample(args.out, args.interval, args.seconds)
    report(args.samples, args.runs, args.prefix, args.warmup_s, args.out)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
