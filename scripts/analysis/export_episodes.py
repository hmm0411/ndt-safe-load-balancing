#!/usr/bin/env python3
"""Export campaign episodes as replay files (schema ndt-episode-replay-v1) for the dashboard
and for plotting on a laptop without the VM.

One JSON per episode plus index.json (what the dashboard's episode picker lists). The raw
episode directories stay on the VM; these files hold everything the replay and the plots
need (see src/experiments/final_evaluation/replay.py).

    # all 4-controller episodes -> one archive to download
    python3 scripts/analysis/export_episodes.py --runs data/experiment_runs/campaign_4c \\
        --out /tmp/replay_4c --tar /tmp/replay_4c.tar.gz
    # 2-controller campaign (its own capacity file)
    python3 scripts/analysis/export_episodes.py --config configs/experiments/campaign_2c_v1.yaml \\
        --runs data/experiment_runs/campaign_2c --prefix B2- --out /tmp/replay_2c
    # the few episodes the demo uses, committed with the dashboard
    python3 scripts/analysis/export_episodes.py --runs data/experiment_runs/campaign_4c \\
        --ids <id> <id> --out dashboard/data/replay --merge-index
"""
from __future__ import annotations

import argparse
import json
import sys
import tarfile
from collections.abc import Sequence
from pathlib import Path
from typing import Any

import yaml

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from src.experiments.final_evaluation import replay  # noqa: E402

CONFIG = ROOT / "configs/experiments/campaign_4c_v1.yaml"


def load_capacity(cfg: dict[str, Any]) -> dict[str, float]:
    data = json.loads((ROOT / str(cfg["capacity"])).read_text(encoding="utf-8"))
    return {str(k): float(v["c_safe_pps"]) for k, v in data["controllers"].items()}


def main(argv: Sequence[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=(__doc__ or "").splitlines()[0])
    ap.add_argument("--config", type=Path, default=CONFIG)
    ap.add_argument("--runs", type=Path, nargs="+", required=True)
    ap.add_argument("--prefix", nargs="*", default=[], help="episode id prefixes (default all)")
    ap.add_argument("--ids", nargs="*", default=[], help="only these episode ids")
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--merge-index", action="store_true",
                    help="keep the entries already in <out>/index.json")
    ap.add_argument("--tar", type=Path, help="also pack <out> into this .tar.gz")
    args = ap.parse_args(argv)
    cfg = yaml.safe_load(args.config.read_text(encoding="utf-8"))
    capacity = load_capacity(cfg)
    warmup = float(cfg["warmup_s"])
    (args.out / "episodes").mkdir(parents=True, exist_ok=True)
    index_path = args.out / "index.json"
    entries: dict[str, dict[str, Any]] = {}
    if args.merge_index and index_path.is_file():
        entries = {e["id"]: e for e in
                   json.loads(index_path.read_text(encoding="utf-8"))["episodes"]}
    wanted = set(args.ids)
    problems = []
    for root in args.runs:
        for run in replay.iter_episode_dirs(root, args.prefix):
            if wanted and run.name not in wanted:
                continue
            try:
                obj = replay.build(run, capacity, warmup)
            except (KeyError, ValueError, json.JSONDecodeError) as exc:
                problems.append(f"{run.name}: {exc!r}")
                continue
            rel = f"episodes/{obj['episode']['id']}.json"
            (args.out / rel).write_text(replay.dumps(obj), encoding="utf-8")
            entries[obj["episode"]["id"]] = replay.index_entry(obj, rel)
            wanted.discard(run.name)
    for missing in sorted(wanted):
        problems.append(f"{missing}: no such episode under {[str(r) for r in args.runs]}")
    ordered = sorted(entries.values(), key=lambda e: (e["scenario"], e["method"] or "",
                                                      e["workload"] or "", e["seed"] or 0))
    index_path.write_text(json.dumps({"schema": replay.SCHEMA, "episodes": ordered},
                                     indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    if args.tar:
        with tarfile.open(args.tar, "w:gz") as tar:
            tar.add(args.out, arcname=args.out.name)
    size = sum(p.stat().st_size for p in args.out.rglob("*.json")) / 1e6
    print(f"{len(ordered)} episodes in {index_path} ({size:.1f} MB)"
          + (f", archive {args.tar}" if args.tar else ""))
    for p in problems:
        print("PROBLEM", p, file=sys.stderr)
    return 1 if problems else 0


if __name__ == "__main__":
    raise SystemExit(main())
