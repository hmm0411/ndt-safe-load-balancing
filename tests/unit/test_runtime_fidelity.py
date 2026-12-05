from __future__ import annotations

import json
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

from scripts.analysis import runtime_fidelity as rf

T0 = datetime(2026, 12, 1, tzinfo=timezone.utc)
LIMITS = {"max_age_ms": 2500.0, "min_completeness": 1.0, "min_twinning_rate": 0.95}


def iso(t: float) -> str:
    return (T0 + timedelta(seconds=t)).isoformat()


def snap(t: float, valid: bool = True, age: float = 800.0, rate: float = 1.0,
         consistent: bool = True, u1: float = 0.5, rt1: float = 0.8) -> dict[str, Any]:
    return {"created_at": iso(t),
            "controllers": [{"controller_id": "c1", "utilization": u1, "response_p95_ms": rt1,
                             "collection_latency_ms": 500.0},
                            {"controller_id": "c2", "utilization": 0.2, "response_p95_ms": 0.7,
                             "collection_latency_ms": 650.0}],
            "quality": {"valid": valid, "age_of_twin_ms": age, "twinning_rate": rate,
                        "completeness_ratio": 1.0, "consistent": consistent,
                        "quality_score": 0.9}}


def record(t: float, status: str, total_ms: float, duration: float | None = None,
           mode: str = "EXECUTE") -> dict[str, Any]:
    r: dict[str, Any] = {"decided_at": iso(t), "status": status, "mode": mode,
                         "timings_ms": {"forecast": total_ms / 2, "candidate": total_ms / 2}}
    if duration is not None:
        r["transaction"] = {"status": status, "duration_s": duration}
    return r


class HelpersTest(unittest.TestCase):
    def test_percentile_median_spearman(self) -> None:
        self.assertEqual(rf.pct([5, 1, 3, 2, 4], 0.95), 5)
        self.assertEqual(rf.pct(range(1, 101), 0.95), 95)
        self.assertIsNone(rf.pct([], 0.5))
        self.assertEqual(rf.median([4, 1, 3, 2]), 2.5)
        self.assertAlmostEqual(rf.spearman([1, 2, 3, 4], [10, 20, 30, 40]) or 0, 1.0)
        self.assertAlmostEqual(rf.spearman([1, 2, 3, 4], [4, 3, 2, 1]) or 0, -1.0)
        self.assertIsNone(rf.spearman([1, 1, 1], [1, 2, 3]))      # constant x

    def test_bins(self) -> None:
        bins = rf.rt_bins([(0.3, 1.0), (0.9, 2.0), (1.3, 3.0), (1.3, 5.0)])
        self.assertEqual([b["n"] for b in bins], [1, 0, 1, 0, 2])
        self.assertEqual(bins[-1]["median_ms"], 4.0)
        self.assertIsNone(bins[-1]["u_to"])


class EpisodeTest(unittest.TestCase):
    def test_reasons_after_migration_and_runs(self) -> None:
        snaps = [snap(10), snap(31), snap(32, valid=False, consistent=False),
                 snap(33, valid=False, rate=0.9), snap(34, valid=False, age=3000.0, rate=0.9),
                 snap(35), snap(90, valid=False)]
        rows = rf.snapshot_rows(snaps, T0.timestamp(), 30.0, LIMITS)
        self.assertEqual(len(rows), 6)                                  # warm-up dropped
        self.assertEqual(rows[0]["collection_ms"], 650.0)
        self.assertEqual(rows[1]["reasons"], ["inconsistent"])
        self.assertEqual(rows[2]["reasons"], ["twinning"])
        self.assertEqual(rows[3]["reasons"], ["stale", "twinning"])
        self.assertEqual(rows[-1]["reasons"], ["other"])
        windows = rf.executed_windows([record(31.5, "COMMITTED", 4.0, 2.0),
                                       record(50, "NO_SAFE_ACTION", 4.0)],
                                      T0.timestamp(), 40.0)
        self.assertEqual(windows, [(31.5, 73.5)])
        fid = rf.episode_fidelity(rows, windows)
        self.assertEqual((fid["snapshots"], fid["invalid"], fid["invalid_after_migration"],
                          fid["longest_invalid_run"]), (6, 4, 3, 3))
        self.assertEqual(fid["reasons"], {"stale": 1, "incomplete": 0, "inconsistent": 1,
                                          "twinning": 2, "other": 1})
        self.assertEqual(fid["twinning_rate_min"], 0.9)

    def test_decision_times_skip_warmup_and_dry_run(self) -> None:
        recs = [record(10, "NO_RISK", 99.0), record(40, "NO_RISK", 3.0),
                record(41, "NO_RISK", 50.0, mode="DRY_RUN"),
                record(42, "COMMITTED", 8.0, 1.8), record(43, "INVALID_SNAPSHOT", 1.0)]
        totals, tx, invalid = rf.decision_times(recs, T0.timestamp(), 30.0)
        self.assertEqual((totals, tx, invalid), ([3.0, 8.0, 1.0], [1.8], 1))

    def test_horizon_block(self) -> None:
        h = rf.horizon_block([600.0] * 20, [900.0] * 20, [9.0] * 20, [2.2] * 20, 1.0)
        self.assertAlmostEqual(h["transaction_p95_ms"], 2200.0)
        self.assertEqual(h["horizon"]["horizon_steps"], 3)             # 0.6 + 0.009 + 2.2 s
        self.assertEqual(h["horizon_with_age"]["horizon_steps"], 4)    # 0.9 + 0.009 + 2.2 s
        self.assertIsNone(rf.horizon_block([], [], [], [], 1.0)["horizon"])


class CliTest(unittest.TestCase):
    def test_main_writes_json_and_md(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            runs = Path(tmp) / "runs"
            for eid, method, rt in (("B-full-burst-s1", "full", 0.8),
                                    ("B-static-burst-s1", "static", 1.2)):
                run = runs / eid
                (run / "decisions/d1").mkdir(parents=True)
                (run / "meta.json").write_text(json.dumps(
                    {"episode_id": eid, "method": method, "workload": "burst", "seed": 1,
                     "workload_started_at": iso(0), "status": "OK"}))
                (run / "snapshots.jsonl").write_text("\n".join(
                    json.dumps(snap(t, u1=0.4 + t / 100, rt1=rt)) for t in range(30, 60)))
                (run / "decisions/d1/record.json").write_text(
                    json.dumps(record(40, "COMMITTED", 8.0, 2.0)))
            (runs / "C-x").mkdir()                                     # not a clean prefix
            out = Path(tmp) / "o/fid.json"
            self.assertEqual(rf.main(["--runs", str(runs), "--prefix", "B-",
                                      "--out", str(out)]), 0)
            data = json.loads(out.read_text())
            self.assertEqual(data["fidelity"]["all"]["episodes"], 2)
            self.assertEqual(data["fidelity"]["all"]["valid_share"], 1.0)
            self.assertEqual(data["horizon_decision_method"], "full")
            self.assertEqual(data["horizon"]["horizon"]["horizon_steps"], 3)
            proxy = data["r95_proxy"]["episode_p95_median_by_method_workload"]
            self.assertEqual(proxy, {"full": {"burst": 0.8}, "static": {"burst": 1.2}})
            self.assertIn("estimate_horizon", out.with_suffix(".md").read_text())


if __name__ == "__main__":
    unittest.main()
