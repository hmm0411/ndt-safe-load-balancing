#!/usr/bin/env python3
"""Clean closed-loop episodes: twin fidelity, the measured forecast horizon, an R95 proxy.

  python3 scripts/analysis/runtime_fidelity.py --runs data/experiment_runs/campaign_4c \
      --prefix B- C- F- --out results/sensitivity/runtime_fidelity_4c.json

Declared 05/12 (docs/evaluation-protocol-v1.md) before running; descriptive, no test.

1. Twin fidelity: after the warm-up, the share of valid snapshots as stored by the runner
   (``NetworkSnapshot.quality``: fresh, complete, consistent; the twinning rate is applied
   later by the twin and is not stored, so the Hard Gate itself is read from the decisions:
   share of INVALID_SNAPSHOT), why the others failed (one snapshot can fail several), the
   conflict kinds, the role consistency score, the data age, and when the invalid ones happen
   (during a migration's transaction, within ``--transient-s`` after it, other). Snapshots
   more than 1 s after the episode's last decision are left out of the window: the decision
   loop stops before the post window (campaign: 30 s warm-up + 165 s execute + 45 s post) and
   the last snapshots fall into the teardown; both are counted separately (tail).
   (Revised twice on 05/12 after running: the declared definition assumed twin-state fields
   that the stored snapshots do not have, then teardown snapshots were found in the window.)
2. Horizon: pooled P95 of the collection latency recorded with each decision, decision time
   (summed stage timings of EXECUTE decisions, method ``full``) and transaction time, fed to
   ``estimate_horizon`` (src/twin/forecasting/horizon.py) with the sampling step.
3. R95 proxy: the controllers' own ``response_p95_ms`` against U = processed Packet-In rate
   / c_safe of the campaign config (binned medians and a Spearman rank correlation), and per method x workload the median over
   episodes of each episode's P95 of the busiest controller's value.
Writes <out>.json and <out>.md.
"""
from __future__ import annotations

import argparse
import json
import math
import sys
from collections import defaultdict
from collections.abc import Iterable, Mapping, Sequence
from pathlib import Path
from typing import Any

import yaml

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from src.experiments.final_evaluation import campaign as cp  # noqa: E402
from src.twin.forecasting.horizon import RuntimeLatency, estimate_horizon  # noqa: E402

EXECUTED = ("COMMITTED", "RESTORED", "FAILED")
U_BINS = (0.0, 0.5, 0.8, 1.0, 1.2)
REASONS = ("stale", "incomplete", "inconsistent", "other")
TX_PAD = (0.5, 1.0)   # seconds before the decision / after the transaction ends


def pct(values: Iterable[float], q: float) -> float | None:
    """Nearest-rank percentile (the ceil(q n)-th smallest); None when empty."""
    xs = sorted(values)
    if not xs:
        return None
    return xs[max(0, math.ceil(q * len(xs)) - 1)]


def median(values: Iterable[float]) -> float | None:
    xs = sorted(values)
    if not xs:
        return None
    mid = len(xs) // 2
    return xs[mid] if len(xs) % 2 else (xs[mid - 1] + xs[mid]) / 2


def _num(value: Any) -> float | None:
    if isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value):
        return float(value)
    return None


def snapshot_rows(snapshots: Iterable[Mapping[str, Any]], start: float, warmup_s: float,
                  capacity: Mapping[str, float]) -> list[dict[str, Any]]:
    """One row per stored snapshot after the warm-up, with the quality flags that failed."""
    rows = []
    for snap in snapshots:
        t = cp._time(snap["created_at"]) - start
        if t < warmup_s:
            continue
        q = snap.get("quality") or {}
        valid = q.get("valid") is True
        reasons = [name for name, flag in (("stale", "fresh"), ("incomplete", "complete"),
                                           ("inconsistent", "consistent"))
                   if q.get(flag) is False]
        if not valid and not reasons:
            reasons.append("other")
        pairs = []
        for c in snap.get("controllers") or []:
            pps, rt = _num(c.get("processed_packet_in_rate")), _num(c.get("response_p95_ms"))
            cap = capacity.get(str(c.get("controller_id")))
            if pps is not None and rt is not None and cap:
                pairs.append((pps / float(cap), rt))
        rows.append({"t": t, "valid": valid, "reasons": reasons if not valid else [],
                     "consistency": _num(q.get("consistency_score")),
                     "conflicts": sorted({str(c).split(":")[0] for c in q.get("conflicts") or []}),
                     "age_ms": _num(q.get("max_data_age_ms")), "pairs": pairs})
    return sorted(rows, key=lambda r: r["t"])


def executed_windows(records: Iterable[Mapping[str, Any]],
                     start: float) -> list[tuple[float, float]]:
    """[decided, decided + transaction duration] per executed migration."""
    out = []
    for r in records:
        tx = r.get("transaction")
        if r.get("status") not in EXECUTED or not isinstance(tx, Mapping):
            continue
        t0 = cp._time(r["decided_at"]) - start
        out.append((t0, t0 + (_num(tx.get("duration_s")) or 0.0)))
    return out


def episode_fidelity(rows: Sequence[Mapping[str, Any]], windows: Sequence[tuple[float, float]],
                     transient_s: float) -> dict[str, Any]:
    """Invalid snapshots split by when they happen: during a transaction (from 0.5 s before
    the decision to 1 s after the transaction ends, TX_PAD), within ``transient_s`` after it,
    or at any other time."""
    reasons = {k: 0 for k in REASONS}
    conflicts: dict[str, int] = defaultdict(int)
    longest = run = during = after = 0
    for r in rows:
        if r["valid"]:
            run = 0
            continue
        run += 1
        longest = max(longest, run)
        if any(a - TX_PAD[0] <= r["t"] <= b + TX_PAD[1] for a, b in windows):
            during += 1
        elif any(b + TX_PAD[1] < r["t"] <= b + transient_s for _, b in windows):
            after += 1
        for k in r["reasons"]:
            reasons[k] += 1
        for k in r["conflicts"]:
            conflicts[k] += 1
    invalid = sum(not r["valid"] for r in rows)
    scores = [r["consistency"] for r in rows if r["consistency"] is not None]
    return {"snapshots": len(rows), "invalid": invalid, "invalid_during_transaction": during,
            "invalid_after_migration": after, "invalid_other": invalid - during - after,
            "longest_invalid_run": longest, "reasons": reasons, "conflicts": dict(conflicts),
            "consistency_min": min(scores, default=None),
            "consistency_mean": sum(scores) / len(scores) if scores else None}


def decision_times(records: Iterable[Mapping[str, Any]], start: float,
                   warmup_s: float) -> dict[str, Any]:
    """After the warm-up: summed stage timings of EXECUTE decisions, transaction seconds,
    collection latency recorded with each decision, decisions and INVALID_SNAPSHOT counts."""
    totals: list[float] = []
    tx: list[float] = []
    collection: list[float] = []
    invalid = decisions = 0
    for r in records:
        if cp._time(r["decided_at"]) - start < warmup_s:
            continue
        decisions += 1
        invalid += r.get("status") == "INVALID_SNAPSHOT"
        c = _num(r.get("collection_latency_ms"))
        if c is not None:
            collection.append(c)
        if r.get("mode") != "DRY_RUN":
            totals.append(sum(v for v in (_num(x) for x in (r.get("timings_ms") or {}).values())
                              if v is not None))
        t = r.get("transaction")
        if r.get("status") in EXECUTED and isinstance(t, Mapping):
            d = _num(t.get("duration_s"))
            if d is not None:
                tx.append(d)
    return {"decision_ms": totals, "transaction_s": tx, "collection_ms": collection,
            "decisions": decisions, "invalid_decisions": invalid}


def spearman(xs: Sequence[float], ys: Sequence[float]) -> float | None:
    """Spearman rank correlation with average ranks for ties; None if undefined."""
    if len(xs) != len(ys) or len(xs) < 3:
        return None

    def ranks(v: Sequence[float]) -> list[float]:
        order = sorted(range(len(v)), key=lambda i: v[i])
        out = [0.0] * len(v)
        i = 0
        while i < len(order):
            j = i
            while j + 1 < len(order) and v[order[j + 1]] == v[order[i]]:
                j += 1
            for k in range(i, j + 1):
                out[order[k]] = (i + j) / 2 + 1
            i = j + 1
        return out

    rx, ry = ranks(xs), ranks(ys)
    mx, my = sum(rx) / len(rx), sum(ry) / len(ry)
    sxy = sum((a - mx) * (b - my) for a, b in zip(rx, ry, strict=True))
    sxx = sum((a - mx) ** 2 for a in rx)
    syy = sum((b - my) ** 2 for b in ry)
    return None if sxx == 0 or syy == 0 else sxy / math.sqrt(sxx * syy)


def rt_bins(pairs: Sequence[tuple[float, float]]) -> list[dict[str, Any]]:
    out = []
    for i, lo in enumerate(U_BINS):
        hi = U_BINS[i + 1] if i + 1 < len(U_BINS) else math.inf
        r = [b for a, b in pairs if lo <= a < hi]
        out.append({"u_from": lo, "u_to": None if hi == math.inf else hi, "n": len(r),
                    "median_ms": median(r), "p95_ms": pct(r, 0.95)})
    return out


def horizon_block(collection: Sequence[float], age: Sequence[float], decision: Sequence[float],
                  transaction_s: Sequence[float], step_s: float) -> dict[str, Any]:
    c95, a95, d95 = pct(collection, 0.95), pct(age, 0.95), pct(decision, 0.95)
    m95 = pct(transaction_s, 0.95)
    out: dict[str, Any] = {
        "step_s": step_s,
        "n": {"collection": len(collection), "age": len(age), "decision": len(decision),
              "transaction": len(transaction_s)},
        "collection_p95_ms": c95, "age_of_twin_p95_ms": a95, "decision_p95_ms": d95,
        "transaction_p95_ms": None if m95 is None else m95 * 1000.0}
    if None in (c95, d95, m95):
        out["horizon"] = None
        return out
    assert c95 is not None and d95 is not None and m95 is not None
    out["horizon"] = estimate_horizon(RuntimeLatency(c95, d95, m95 * 1000.0), step_s).to_dict()
    if a95 is not None:  # sensitivity: the twin's age instead of the collection latency
        out["horizon_with_age"] = estimate_horizon(
            RuntimeLatency(a95, d95, m95 * 1000.0), step_s).to_dict()
    return out


def summarize(episodes: Sequence[Mapping[str, Any]], step_s: float) -> dict[str, Any]:
    by_method: dict[str, list[Mapping[str, Any]]] = defaultdict(list)
    for e in episodes:
        by_method[str(e["method"])].append(e)

    def fid(group: Sequence[Mapping[str, Any]]) -> dict[str, Any]:
        n = sum(e["fidelity"]["snapshots"] for e in group)
        inv = sum(e["fidelity"]["invalid"] for e in group)
        after = sum(e["fidelity"]["invalid_after_migration"] for e in group)
        during = sum(e["fidelity"]["invalid_during_transaction"] for e in group)
        conflicts: dict[str, int] = defaultdict(int)
        for e in group:
            for k, v in e["fidelity"]["conflicts"].items():
                conflicts[k] += v
        reasons = {k: sum(e["fidelity"]["reasons"][k] for e in group) for k in REASONS}
        mins = [e["fidelity"]["consistency_min"] for e in group
                if e["fidelity"]["consistency_min"] is not None]
        means = [e["fidelity"]["consistency_mean"] for e in group
                 if e["fidelity"]["consistency_mean"] is not None]
        decisions = sum(e["decisions"] for e in group)
        blocked = sum(e["invalid_decisions"] for e in group)
        return {"episodes": len(group), "snapshots": n, "valid_share": (n - inv) / n if n else None,
                "invalid": inv, "invalid_during_transaction": during,
                "invalid_after_migration": after, "invalid_other": inv - during - after,
                "reasons": reasons, "conflicts": dict(sorted(conflicts.items())),
                "episodes_with_invalid": sum(e["fidelity"]["invalid"] > 0 for e in group),
                "longest_invalid_run_max": max((e["fidelity"]["longest_invalid_run"]
                                                for e in group), default=None),
                "consistency_min": min(mins, default=None),
                "consistency_mean_median": median(means),
                "decisions": decisions, "invalid_snapshot_decisions": blocked,
                "invalid_snapshot_share": blocked / decisions if decisions else None,
                "tail": {k: sum(e["fidelity"].get("tail", {}).get(k, 0) for e in group)
                         for k in ("post_snapshots", "post_invalid", "after_end_snapshots",
                                   "after_end_invalid")}}

    pairs = [p for e in episodes for p in e["pairs"]]
    r95: dict[str, dict[str, float | None]] = defaultdict(dict)
    cells: dict[tuple[str, str], list[float]] = defaultdict(list)
    for e in episodes:
        if e["rt_episode_p95_ms"] is not None:
            cells[(str(e["method"]), str(e["workload"]))].append(e["rt_episode_p95_ms"])
    for (m, w), v in sorted(cells.items()):
        r95[m][w] = median(v)
    full = [e for e in episodes if e["method"] == "full"] or list(episodes)
    return {
        "fidelity": {"all": fid(episodes), "by_method": {m: fid(g) for m, g in
                                                         sorted(by_method.items())}},
        "horizon": horizon_block([x for e in episodes for x in e["collection_ms"]],
                                 [x for e in episodes for x in e["age_ms"]],
                                 [x for e in full for x in e["decision_ms"]],
                                 [x for e in episodes for x in e["transaction_s"]], step_s),
        "horizon_decision_method": "full" if full and full[0]["method"] == "full" else "all",
        "r95_proxy": {"pairs": len(pairs),
                      "spearman_u_vs_response_p95": spearman([a for a, _ in pairs],
                                                             [b for _, b in pairs]),
                      "by_u_bin": rt_bins(pairs),
                      "episode_p95_median_by_method_workload": dict(r95)}}


def _f(v: Any, d: int = 3) -> str:
    if v is None:
        return "–"
    if isinstance(v, float):
        return f"{v:.{d}f}"
    return str(v)


def report_md(s: Mapping[str, Any], meta: Mapping[str, Any]) -> str:
    a = s["fidelity"]["all"]
    lines = ["# Clean episodes: twin fidelity, runtime horizon, R95 proxy", "",
             f"Runs: {meta['runs']} (prefixes {', '.join(meta['prefixes'])}), "
             f"{a['episodes']} episodes; window = after the {meta['warmup_s']} s warm-up "
             "and up to 1 s after the episode's last decision. Later snapshots (tail) are left "
             "out: the post window without decisions up to the episode duration, then the "
             "teardown.", "",
             "## 1. Twin fidelity", "",
             "Snapshot columns read the stored NetworkSnapshot quality (fresh, complete, "
             "consistent; reasons can overlap). Invalid snapshots are split into: during a "
             "transaction (0.5 s before the decision to 1 s after the transaction), within "
             f"{meta['transient_s']} s after one, other. The Hard Gate (which also needs "
             "twinning rate >= 0.95) is read from the decisions: INVALID_SNAPSHOT / all "
             "decisions in the window.", "",
             "| method | episodes | snapshots | valid share | invalid: during tx / after tx / "
             "other | episodes with invalid | longest invalid run | stale | incomplete | "
             "inconsistent | conflict kinds | min role consistency | role consistency "
             "(median of episode means) | decisions | INVALID_SNAPSHOT (share) |",
             "|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|"]
    for name, g in [*s["fidelity"]["by_method"].items(), ("all", a)]:
        r = g["reasons"]
        lines.append(f"| {name} | {g['episodes']} | {g['snapshots']} | {_f(g['valid_share'], 4)}"
                     f" | {g['invalid']}: {g['invalid_during_transaction']} / "
                     f"{g['invalid_after_migration']} / {g['invalid_other']} | "
                     f"{g['episodes_with_invalid']} | {_f(g['longest_invalid_run_max'])} | "
                     f"{r['stale']} | {r['incomplete']} | {r['inconsistent']} | "
                     + (", ".join(f"{k} {v}" for k, v in g["conflicts"].items()) or "-")
                     + f" | {_f(g['consistency_min'])} | "
                     f"{_f(g['consistency_mean_median'], 4)} | {g['decisions']} | "
                     f"{g['invalid_snapshot_decisions']} ({_f(g['invalid_snapshot_share'], 4)})"
                     " |")
    tl = a["tail"]
    lines += ["", f"Tail, left out above: post window {tl['post_snapshots']} snapshots, "
              f"{tl['post_invalid']} invalid; after the episode duration "
              f"{tl['after_end_snapshots']} snapshots, {tl['after_end_invalid']} invalid."]
    h = s["horizon"]
    hz, ha = h.get("horizon") or {}, h.get("horizon_with_age") or {}
    lines += ["", "## 2. Forecast horizon from measured latencies (estimate_horizon)", "",
              f"Pooled P95 (nearest rank). Decision time: EXECUTE decisions of method "
              f"`{s['horizon_decision_method']}`; transaction: every executed migration.", "",
              "| quantity | n | P95 (ms) |", "|---|---|---|",
              f"| collection latency recorded with each decision | {h['n']['collection']} | "
              f"{_f(h['collection_p95_ms'], 1)} |",
              f"| data age of the snapshot (max_data_age_ms) | {h['n']['age']} | "
              f"{_f(h['age_of_twin_p95_ms'], 1)} |",
              f"| decision time | {h['n']['decision']} | {_f(h['decision_p95_ms'], 2)} |",
              f"| transaction time | {h['n']['transaction']} | "
              f"{_f(h['transaction_p95_ms'], 1)} |", "",
              f"Required lead time (collection + decision + transaction): "
              f"{_f(hz.get('required_lead_time_seconds'))} s -> h = "
              f"{_f(hz.get('horizon_steps'))} steps of {h['step_s']} s. With the data age "
              f"instead of the collection latency: {_f(ha.get('required_lead_time_seconds'))} s"
              f" -> h = {_f(ha.get('horizon_steps'))}. Deployed (provisional): "
              f"{meta['provisional_h']} steps.", "",
              "## 3. R95 proxy: controller response_p95_ms against utilization", ""]
    r = s["r95_proxy"]
    lines += [f"{r['pairs']} controller samples; Spearman rho(U, response_p95_ms) = "
              f"{_f(r['spearman_u_vs_response_p95'])}.", "",
              "| U from | U to | n | median (ms) | P95 (ms) |", "|---|---|---|---|---|"]
    for b in r["by_u_bin"]:
        lines.append(f"| {b['u_from']} | {_f(b['u_to'])} | {b['n']} | {_f(b['median_ms'])} |"
                     f" {_f(b['p95_ms'])} |")
    table = r["episode_p95_median_by_method_workload"]
    workloads = sorted({w for v in table.values() for w in v})
    lines += ["", "Median over episodes of the episode P95 of the busiest controller's "
              "response_p95_ms (ms):", "", "| method | " + " | ".join(workloads) + " |",
              "|---|" + "---|" * len(workloads)]
    for m, v in sorted(table.items()):
        lines.append(f"| {m} | " + " | ".join(_f(v.get(w)) for w in workloads) + " |")
    return "\n".join(lines) + "\n"


def load_episode(run: Path, warmup_s: float, capacity: Mapping[str, float],
                 transient_s: float) -> dict[str, Any]:
    meta = json.loads((run / "meta.json").read_text(encoding="utf-8"))
    start = cp._time(meta["workload_started_at"])
    records = [json.loads(p.read_text(encoding="utf-8"))
               for p in sorted(run.glob("decisions/*/record.json"))]
    decided = [cp._time(r["decided_at"]) - start for r in records]
    if not decided:
        raise ValueError("no decision record")
    cut = max(decided) + 1.0          # window end (05/12): post window and teardown after it
    end = float(meta.get("duration_s") or math.inf)
    every = snapshot_rows(cp.read_jsonl(run / "snapshots.jsonl"), start, warmup_s, capacity)
    rows = [r for r in every if r["t"] <= cut]
    post = [r for r in every if cut < r["t"] <= end]
    after = [r for r in every if r["t"] > end]
    tail = {"post_snapshots": len(post), "post_invalid": sum(not r["valid"] for r in post),
            "after_end_snapshots": len(after),
            "after_end_invalid": sum(not r["valid"] for r in after)}
    if not rows:
        raise ValueError("no snapshot after the warm-up")
    d = decision_times(records, start, warmup_s)
    busiest = [max(b for _, b in r["pairs"]) for r in rows if r["pairs"]]
    return {"episode_id": meta["episode_id"], "method": meta["method"],
            "workload": meta["workload"], "seed": meta["seed"],
            "fidelity": {**episode_fidelity(rows, executed_windows(records, start), transient_s),
                         "tail": tail},
            **d, "age_ms": [r["age_ms"] for r in rows if r["age_ms"] is not None],
            "pairs": [p for r in rows for p in r["pairs"]],
            "rt_episode_p95_ms": pct(busiest, 0.95)}


def main(argv: Sequence[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=(__doc__ or "").splitlines()[0])
    ap.add_argument("--runs", type=Path, required=True)
    ap.add_argument("--prefix", nargs="+", required=True, help="clean scenarios, e.g. B- C- F-")
    ap.add_argument("--config", type=Path, default=ROOT / "configs/experiments/campaign_4c_v1.yaml")
    ap.add_argument("--forecast", type=Path, default=ROOT / "configs/forecasting/forecast.yaml")
    ap.add_argument("--transient-s", type=float, default=40.0)
    ap.add_argument("--out", type=Path, required=True)
    args = ap.parse_args(argv)

    cfg = yaml.safe_load(args.config.read_text(encoding="utf-8"))
    fc = yaml.safe_load(args.forecast.read_text(encoding="utf-8"))
    capacity = {str(k): float(v["c_safe_pps"]) for k, v in json.loads(
        (ROOT / str(cfg["capacity"])).read_text(encoding="utf-8"))["controllers"].items()}
    warmup_s = float(cfg["warmup_s"])
    episodes, problems = [], []
    for prefix in args.prefix:
        for meta_path in sorted(args.runs.glob(f"{prefix}*/meta.json")):
            run = meta_path.parent
            try:
                meta = json.loads(meta_path.read_text(encoding="utf-8"))
                if meta.get("status", "OK") != "OK":
                    problems.append(f"{run.name}: status {meta.get('status')} (skipped)")
                    continue
                episodes.append(load_episode(run, warmup_s, capacity, args.transient_s))
            except (OSError, ValueError, KeyError) as exc:
                problems.append(f"{run.name}: {exc}")
    if not episodes:
        raise SystemExit(f"no episode under {args.runs} with prefixes {args.prefix}")
    step_s = float(fc["sampling"]["interval_seconds"])
    summary = summarize(episodes, step_s)
    meta_out = {"runs": str(args.runs), "prefixes": list(args.prefix), "warmup_s": warmup_s,
                "capacity": capacity, "transient_s": args.transient_s,
                "provisional_h": fc["horizon"]["provisional"]["horizon_steps"],
                "problems": problems}
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps({"meta": meta_out, **summary}, indent=2, sort_keys=True)
                        + "\n", encoding="utf-8")
    args.out.with_suffix(".md").write_text(report_md(summary, meta_out), encoding="utf-8")
    print(f"{len(episodes)} episodes -> {args.out}")
    for line in problems:
        print("!! " + line)
    return 1 if problems else 0


if __name__ == "__main__":
    raise SystemExit(main())
