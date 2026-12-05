"""v2 offline analyses: outcome models at the gate, closed-loop residuals, resources."""
from __future__ import annotations

import csv
import json
import tempfile
import unittest
from collections.abc import Mapping, Sequence
from pathlib import Path
from typing import Any

from scripts.analysis import closed_loop_outcome_residuals as cl
from scripts.analysis import outcome_decision_analysis as oda
from scripts.experiments import sample_resources as sr


class GateMetricsTest(unittest.TestCase):
    def test_evaluate_counts_false_safe_and_false_unsafe(self) -> None:
        actual = [1.04, 0.85, 0.50, 1.10]
        pred = [0.86, 0.95, 0.40, 0.70]
        m = oda.evaluate(actual, pred, margin=0.10)
        # accepted: 0.96, 0.50 ; rejected: 1.05, 0.80 -> 0.80 <= 1 accepted too
        self.assertEqual(m["accepted"], 3)
        self.assertEqual((m["unsafe"], m["false_safe"], m["false_unsafe"]), (2, 2, 1))
        self.assertAlmostEqual(m["unsafe_acceptance_rate"], 2 / 3)
        self.assertAlmostEqual(m["safe_rejection_rate"], 1 / 2)
        self.assertAlmostEqual(m["max_under"], 0.40)
        self.assertAlmostEqual(m["coverage"], 2 / 4)
        with self.assertRaises(ValueError):
            oda.evaluate([], [], 0.1)

    def test_beta_is_chosen_on_validation_and_bins(self) -> None:
        actual = [0.5, 0.6, 0.7, 0.8]
        analytical = [0.3, 0.4, 0.5, 0.6]         # always 0.2 short
        hybrid = [0.5, 0.6, 0.7, 0.8]             # exact
        res = oda.choose_beta(actual, analytical, hybrid)
        self.assertEqual(res["beta"], 1.0)
        self.assertAlmostEqual(oda.shrink([0.8], [0.92], 0.5)[0], 0.86)
        with self.assertRaises(ValueError):
            oda.shrink([0.8], [0.9], 1.5)
        self.assertEqual([oda.u_dst_bin(x) for x in (0.2, 0.6, 0.95)],
                         ["[0.0, 0.5)", "[0.5, 0.7)", ">= 0.9"])
        self.assertEqual(oda.disagreement({"a": [True, False], "b": [True, True]}),
                         {"a vs b": 1, "any": 1})

    def test_analyse_and_report(self) -> None:
        def row(y: float, a: float, w: str) -> dict[str, Any]:
            return {"u_dst_post": y, "analytical": a, "dst_utilization": 0.6, "workload": w,
                    "destination_load_level": 0.75, "direction": "c1->c2",
                    "switch_share_group": "low"}
        val = [row(0.5 + i / 100, 0.45 + i / 100, "stable") for i in range(30)]
        test = [row(0.9, 0.85, "burst"), row(1.05, 0.9, "burst")]

        def predict(name: str, rows: Sequence[Mapping[str, Any]]) -> list[float]:
            shift = {"analytical": 0.0, "d": 0.04, "h": 0.05}[name]
            return [float(r["analytical"]) + shift for r in rows]

        res = oda.analyse(val, test, predict,
                          {"analytical": "analytical", "best_direct": "d", "best_hybrid": "h"})
        self.assertEqual(res["beta"]["beta"], 1.0)
        self.assertAlmostEqual(res["margins_validation"]["best_hybrid"], 0.0)
        self.assertEqual(res["test"]["best_hybrid"]["false_safe"], 1)
        self.assertIn("| test | analytical |", oda.report_md(res))


def record(status: str, src: str, dst: str, pred: float, actual: float | None,
           margin: float = 0.1, **post: Any) -> dict[str, Any]:
    return {"status": status, "method": "full",
            "selected": {"source_controller": src, "target_controller": dst,
                         "predicted_dst_utilization": pred, "utilization_margin": margin},
            "actual_post": None if actual is None else {"u_dst": actual, **post}}


class ClosedLoopResidualTest(unittest.TestCase):
    def test_by_pair(self) -> None:
        records = [record("COMMITTED", "c1", "c2", 0.80, 0.85),
                   record("COMMITTED", "c1", "c3", 0.80, 1.02),
                   record("COMMITTED", "c1", "c3", 0.80, 0.70, confounded=True),
                   record("RESTORED", "c1", "c3", 0.80, None),
                   {**record("COMMITTED", "c1", "c4", 0.8, 0.9),
                    "selected": {"selector": "heuristic"}}]
        rows = cl.residual_rows(records, "B-full-x")
        self.assertEqual(len(rows), 3)
        res = cl.tables(rows)
        self.assertEqual(res["all"]["n"], 2)
        self.assertEqual(res["confounded"]["n"], 1)
        c3 = res["by_pair"]["c1->c3"]
        self.assertEqual((c3["false_safe"], c3["actual_overload"]), (1, 1))
        self.assertAlmostEqual(c3["mean_signed_error"], 0.22)
        self.assertIn("| c1->c3 | 1 |", cl.report_md(res))


class ResourceTest(unittest.TestCase):
    def test_groups_and_report(self) -> None:
        self.assertEqual(sr.group_of(["/venv/bin/python", "/venv/bin/ryu-manager",
                                      "--ofp-tcp-listen-port", "6655"]), "controller_c3")
        self.assertEqual(sr.group_of(["python", "-m", "uvicorn", "src.orchestrator.app:app"]),
                         "orchestrator")
        self.assertIsNone(sr.group_of(["bash"]))
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            samples = root / "s.csv"
            with samples.open("w", newline="") as handle:
                w = csv.writer(handle)
                w.writerow(sr.FIELDS)
                # decision phase = 30 s .. 195 s after the start: 40 s and 60 s only
                for t, cpu in (("00:10", 50.0), ("00:40", 20.0), ("01:00", 30.0),
                               ("05:00", 99.0)):
                    w.writerow([f"2026-12-07T00:{t}+00:00", "orchestrator", 1, cpu, 200.0])
            ep = root / "runs" / "V-full-gradual-s9961"
            ep.mkdir(parents=True)
            (ep / "meta.json").write_text(json.dumps({
                "episode_id": ep.name, "method": "full", "workload": "gradual", "status": "OK",
                "workload_started_at": "2026-12-07T00:00:00+00:00", "loop_s": 195}))
            res = sr.report(samples, root / "runs", "V-", 30.0, root / "out")
            self.assertAlmostEqual(res["by_method_median"]["full"]["orchestrator"]
                                   ["cpu_percent"], 25.0)
            self.assertTrue((root / "out" / "resources.md").is_file())


if __name__ == "__main__":
    unittest.main()
