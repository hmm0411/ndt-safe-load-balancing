from __future__ import annotations

import json
import tarfile
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

from scripts.analysis import export_episodes as ex
from src.experiments.final_evaluation import replay

T0 = datetime(2026, 12, 2, 1, 0, 0, tzinfo=timezone.utc)
CAP = {"c1": 1000.0, "c2": 500.0}


def iso(t: float) -> str:
    return (T0 + timedelta(seconds=t)).isoformat()


def snapshot(t: float, owner_s2: str = "c1", valid: bool = True) -> dict[str, Any]:
    return {"snapshot_id": f"snap-{t:g}", "created_at": iso(t),
            "controllers": [{"controller_id": "c1", "processed_packet_in_rate": 800.0,
                             "response_p95_ms": 2.5},
                            {"controller_id": "c2", "processed_packet_in_rate": 100.0}],
            "switches": [{"switch_id": "s10", "processed_packet_in_rate": 50.0},
                         {"switch_id": "s2", "processed_packet_in_rate": 40.0}],
            "ownership": [{"switch_id": "s2", "owner_controller_id": owner_s2},
                          {"switch_id": "s10", "owner_controller_id": "c2"}],
            "quality": {"valid": valid, "fresh": valid, "complete": True, "consistent": True,
                        "twinning_rate": 0.98, "quality_score": 0.9}}


def decision(t: float, status: str) -> dict[str, Any]:
    rec: dict[str, Any] = {
        "decision_id": f"d{t:g}", "decided_at": iso(t), "status": status, "mode": "EXECUTE",
        "at_risk": ["c1"], "funnel": {"raw": 2, "eligible": 2, "evaluated": 2, "safe": 1},
        "reasons": {"DST_UTILIZATION_LIMIT": 1}, "timings_ms": {"forecast": 1.5, "gate": 0.5},
        "twin_state": {"snapshot_id": "snap-40"},
        "candidates": [
            {"candidate": {"candidate_id": "a", "switch_id": "s2", "source_controller": "c1",
                           "target_controller": "c2", "switch_control_load_share": 0.1},
             "precheck": {"reasons": []}, "outcome_status": "OK", "safe": True,
             "safety": {"predicted_dst_utilization": 0.4, "utilization_margin": 0.037,
                        "dst_upper_bound": 0.437, "failed_checks": [],
                        "skipped_checks": [["cooldown", "none"]]}},
            {"candidate": {"candidate_id": "b", "switch_id": "s10", "source_controller": "c2",
                           "target_controller": "c1"},
             "safe": False, "safety": {"failed_checks": ["DST_UTILIZATION_LIMIT"]}}],
        "ranking": {"ranked": [{"candidate_id": "a", "total_score": 0.71,
                                "predicted_src_utilization": 0.7,
                                "predicted_imbalance": 0.1}]}}
    if status == "COMMITTED":
        rec["selected"] = {"candidate_id": "a", "switch_id": "s2", "source_controller": "c1",
                           "target_controller": "c2", "total_score": 0.71}
        rec["transaction"] = {"status": "COMMITTED", "duration_s": 1.2}
        rec["actual_post"] = {"u_src": 0.7, "u_dst": 0.42}
    return rec


def make_episode(root: Path, eid: str = "D-full-d2-s9801") -> Path:
    run = root / eid
    run.mkdir(parents=True)
    meta = {"episode_id": eid, "method": "full", "workload": "d2", "seed": 9801, "order": 1,
            "status": "OK", "workload_started_at": iso(0), "duration_s": 60,
            "fault": {"scenario": "d2", "window": [40, 45]},
            "fault_check": {"pass": True}}
    (run / "meta.json").write_text(json.dumps(meta))
    snaps = [snapshot(t, "c2" if t >= 42 else "c1", valid=not 43 <= t < 45)
             for t in range(35, 50)]
    (run / "snapshots.jsonl").write_text("\n".join(map(json.dumps, snaps)) + "\n{cut")
    fc = {"created_at": iso(36), "model_version": "forecast-models-v4", "horizon_seconds": 3,
          "controllers": [{"controller_id": "c1", "predicted_utilization": 0.85,
                           "error_margin_utilization": 0.05, "upper_utilization_bound": 0.9,
                           "overload_risk": False, "ood_fallback": False, "status": "OK"}]}
    (run / "forecast.jsonl").write_text(json.dumps(fc) + "\n")
    (run / "faults.jsonl").write_text(json.dumps({"t": 40.0, "action": "stop"}) + "\n")
    for t, status in ((38, "NO_SAFE_ACTION"), (41, "COMMITTED")):
        d = run / "decisions" / f"d{t}"
        d.mkdir(parents=True)
        (d / "record.json").write_text(json.dumps(decision(t, status)))
    return run


class BuildTest(unittest.TestCase):
    def test_episode_becomes_columns_on_the_workload_clock(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            obj = replay.build(make_episode(Path(tmp)), CAP, warmup_s=30)
        self.assertEqual(obj["schema"], replay.SCHEMA)
        self.assertEqual(obj["episode"]["scenario"], "D")
        self.assertEqual(obj["switches"], ["s2", "s10"])        # numeric order
        f = obj["frames"]
        self.assertEqual(f["t"][0], 35.0)
        self.assertEqual(len(f["t"]), 15)                       # the cut line is skipped
        self.assertEqual(f["u"]["c1"][0], 0.8)
        self.assertEqual(f["u"]["c2"][0], 0.2)                  # per-controller c_safe
        self.assertEqual(f["rt_p95"]["c2"][0], None)
        self.assertEqual(f["owner"][0], [0, 1])
        self.assertEqual(f["owner"][-1], [1, 1])
        self.assertEqual(obj["forecast"]["u_hat"]["c1"], [0.85])
        self.assertEqual(obj["forecast"]["u_hat"]["c2"], [None])
        self.assertEqual(obj["forecast"]["horizon_s"], 3.0)
        d = obj["decisions"][1]
        self.assertEqual((d["t"], d["status"], d["timing_ms"]), (41.0, "COMMITTED", 2.0))
        self.assertEqual(d["selected"]["dst"], "c2")
        cands = {c["id"]: c for c in d["candidates"]}
        self.assertEqual(cands["a"]["score"], 0.71)
        self.assertEqual(cands["a"]["skipped"], [["cooldown", "none"]])
        self.assertEqual(cands["b"]["failed"], ["DST_UTILIZATION_LIMIT"])
        kinds = [e["kind"] for e in obj["events"]]
        self.assertEqual(kinds, ["warmup_end", "risk", "fault_start", "fault_action",
                                 "committed", "invalid", "fault_end", "valid"])
        json.loads(replay.dumps(obj))                          # strict JSON (no NaN)

    def test_index_entry_counts_statuses(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            obj = replay.build(make_episode(Path(tmp)), CAP, warmup_s=30)
        entry = replay.index_entry(obj, "episodes/x.json")
        self.assertEqual(entry["statuses"], {"NO_SAFE_ACTION": 1, "COMMITTED": 1})
        self.assertTrue(entry["fault_pass"])
        self.assertEqual((entry["controllers"], entry["switches"]), (2, 2))


class ExportTest(unittest.TestCase):
    def test_cli_writes_index_episodes_and_archive(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            runs, out = Path(tmp) / "runs", Path(tmp) / "out"
            make_episode(runs, "D-full-d2-s9801")
            make_episode(runs, "B-full-burst-s9801")
            self.assertEqual(ex.main(["--runs", str(runs), "--prefix", "D-", "--out", str(out),
                                      "--tar", str(Path(tmp) / "r.tar.gz")]), 0)
            index = json.loads((out / "index.json").read_text())
            self.assertEqual([e["id"] for e in index["episodes"]], ["D-full-d2-s9801"])
            self.assertTrue((out / index["episodes"][0]["path"]).is_file())
            with tarfile.open(Path(tmp) / "r.tar.gz") as tar:
                self.assertIn("out/index.json", tar.getnames())
            # merge keeps D, adds B; an unknown id is a problem
            self.assertEqual(ex.main(["--runs", str(runs), "--ids", "B-full-burst-s9801",
                                      "nope", "--out", str(out), "--merge-index"]), 1)
            index = json.loads((out / "index.json").read_text())
            self.assertEqual({e["id"] for e in index["episodes"]},
                             {"D-full-d2-s9801", "B-full-burst-s9801"})


if __name__ == "__main__":
    unittest.main()
