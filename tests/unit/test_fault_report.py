"""fault_report, oracle regret and the D1 post-fault load, on data whose answer is known."""
from __future__ import annotations

import csv
import json
import tempfile
import unittest
from pathlib import Path
from typing import Any

from scripts.analysis import fault_report as fr
from scripts.analysis import oracle_report as orp
from src.experiments.final_evaluation import faults as F
from src.experiments.final_evaluation import oracle


def write(path: Path, rows: list[dict[str, Any]]) -> None:
    fields = sorted({k for r in rows for k in r})
    with path.open("w", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=fields)
        writer.writeheader()
        writer.writerows(rows)


def d_row(eid: str, method: str, workload: str, seed: int, check: dict[str, Any],
          **extra: Any) -> dict[str, Any]:
    return {"episode_id": eid, "method": method, "workload": workload, "seed": seed,
            "fault_check": json.dumps(check), "fault_pass": check.get("pass"),
            "overload_time_s": extra.pop("m2", 5.0), "max_u": 1.1, "migrations": 1, **extra}


class PostFaultLoadTest(unittest.TestCase):
    def test_controller_after(self) -> None:
        samples = [(80.0, {"c2": 1.4}), (91.0, {"c2": 1.05}), (92.0, {"c2": 0.9}),
                   (93.0, {"c2": 1.2})]
        self.assertEqual(F.controller_after(samples, "c2", 90.0),
                         {"samples": 3, "overload_s": 2.0, "peak_u": 1.2})
        self.assertEqual(F.controller_after(samples, "c3", 90.0)["overload_s"], None)


class FaultReportTest(unittest.TestCase):
    def rows(self) -> list[dict[str, Any]]:
        rows = []
        for s in F.SCENARIOS:
            for seed in (9801, 9802, 9803):
                rows.append(d_row(f"D-full-{s}-s{seed}", "full", s, seed,
                                  {"pass": True, "fault_took_effect": True,
                                   "decisions_in_window": 50, "executed_in_window": 0,
                                   "migration_status": "RESTORED"},
                                  step_overload_after_fault_s=0.0))
        for level in ("d7-u050", "d7-u090"):
            for seed in range(9801, 9811):
                unsafe = 1 if level == "d7-u090" else 0
                rows.append(d_row(f"D-threshold-{level}-s{seed}", "threshold", level, seed,
                                  {"overloaded_destinations": unsafe, "max_u_dst_post": 1.05,
                                   "pass": unsafe == 0}))
                rows.append(d_row(f"D-full-{level}-s{seed}", "full", level, seed,
                                  {"overloaded_destinations": 0, "pass": True}, m2=9.0))
        rows.append(d_row("DA-full_no_hard_gate-d1-s9801", "full_no_hard_gate", "d1", 9801,
                          {"pass": False, "executed_in_window": 1,
                           "executed_to_c2_in_window": 1,
                           "to_step_decisions": [{"twin_u_dst": 0.6}]},
                          step_overload_after_fault_s=12.0, step_peak_u_after_fault=1.08))
        return rows

    def test_report(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            src, plan, out = Path(tmp) / "d.csv", Path(tmp) / "plan.csv", Path(tmp) / "D"
            rows = self.rows()
            write(src, rows)
            write(plan, [{"episode_id": r["episode_id"]} for r in rows])
            self.assertEqual(fr.main(["--episodes", str(src), "--plans", str(plan),
                                      "--out", str(out)]), 0)
            stats = json.loads((out / "fault_stats.json").read_text())
            self.assertEqual([t["passed"] for t in stats["d1_d6"]], [3] * 6)
            hi = stats["d7"]["d7-u090"]
            self.assertEqual((hi["threshold"]["s1_total"], hi["full"]["s1_total"]), (10, 0))
            self.assertEqual(hi["seeds_full_safer"], 10)
            self.assertLess(hi["test"]["p_value"], 0.01)
            self.assertIsNone(stats["d7"]["d7-u050"]["test"]["p_value"])   # all tied
            self.assertEqual(hi["p_holm"], hi["test"]["p_value"])          # one testable level
            da = stats["da"][0]
            self.assertEqual((da["executed_to_c2_in_window"],
                              da["full_reference"]["executed_in_window"]), (1, 0))
            self.assertTrue((out / "fig_D7_unsafe_by_level.pdf").is_file())
            self.assertIn("| 0.90 | 0 | 10 |", (out / "report.md").read_text())
            write(plan, [{"episode_id": "D-full-d9-s1"}])
            self.assertEqual(fr.main(["--episodes", str(src), "--plans", str(plan),
                                      "--out", str(out)]), 1)


def shot(rank: int, i: float | None, status: str = "COMMITTED") -> dict[str, Any]:
    return {"decided_at": "2026-12-01T00:00:40+00:00", "status": status,
            "oracle": {"forced_rank": rank, "pool_size": 4, "pool": []},
            "selected": {"candidate_id": f"c{rank}"},
            "actual_post": None if i is None else {"i": i, "u_dst": 0.8, "u_src": 0.9}}


class OracleTest(unittest.TestCase):
    def test_oracle_row_takes_the_one_shot(self) -> None:
        records = [{"status": "ONE_SHOT_DONE"}, shot(2, 0.05)]
        row = oracle.oracle_row(records)
        self.assertEqual((row["oracle_status"], row["oracle_rank"], row["oracle_actual_i"]),
                         ("COMMITTED", 2, 0.05))
        self.assertEqual(oracle.oracle_row([{"status": "NO_RISK"}]), {"oracle_status": None})

    def test_regret_and_report(self) -> None:
        values = {1: 0.06, 2: 0.04, 3: 0.09, 4: None, 5: 0.05}
        rows = []
        for k, i in values.items():
            row = {"episode_id": f"F-full_rank{k}-gradual-s9801", "method": f"full_rank{k}",
                   "workload": "gradual", "seed": 9801, "overload_time_s": 10 - k}
            row.update(oracle.oracle_row([shot(k, i, "COMMITTED" if i is not None
                                                else "RANK_UNAVAILABLE")]))
            rows.append(row)
        cell = oracle.regret(rows, "oracle_actual_i")[0]
        self.assertEqual((cell["best_rank"], cell["ranks_with_outcome"]), (2, 4))
        self.assertAlmostEqual(cell["regret"], 0.02)
        with tempfile.TemporaryDirectory() as tmp:
            src, out = Path(tmp) / "f.csv", Path(tmp) / "F"
            write(src, rows)
            self.assertEqual(orp.main(["--episodes", str(src), "--out", str(out)]), 0)
            stats = json.loads((out / "oracle_stats.json").read_text())
            self.assertEqual(stats["outcomes"]["oracle_actual_i"]["rank1_best"], 0)
            self.assertIn("RANK_UNAVAILABLE", (out / "report.md").read_text())


if __name__ == "__main__":
    unittest.main()
