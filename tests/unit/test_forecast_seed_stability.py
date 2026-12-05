from __future__ import annotations

import unittest
from typing import Any

import numpy as np

from scripts.analysis import forecast_seed_stability as fs


def rows(workload: str, pairs: list[tuple[float, float]]) -> list[dict[str, Any]]:
    return [{"utilization": u, "future_utilization": f, "workload_type": workload}
            for u, f in pairs]


class EvaluateTest(unittest.TestCase):
    def test_ratio_to_persistence_per_split_and_workload(self) -> None:
        splits = {"validation": rows("burst", [(0.5, 0.7), (0.5, 0.3)]),
                  "test": rows("burst", [(0.5, 0.7)]) + rows("stable", [(0.4, 0.5)]),
                  "unseen": []}

        def half_way(rs: list[dict[str, Any]]) -> np.ndarray:   # moves half way to the truth
            return np.asarray([(float(r["utilization"]) + float(r["future_utilization"])) / 2
                               for r in rs])

        m = fs.evaluate(half_way, splits)
        self.assertNotIn("unseen", m)
        self.assertAlmostEqual(m["validation"]["ratio"], 0.5)
        self.assertAlmostEqual(m["test"]["ratio"], 0.5)
        self.assertEqual(sorted(m["test_by_workload"]), ["burst", "stable"])
        self.assertAlmostEqual(m["test_by_workload"]["stable"], 0.5)


class SummaryTest(unittest.TestCase):
    def test_spread_and_rf_vs_xgb(self) -> None:
        s = fs.spread([0.5, 0.7, None])
        self.assertAlmostEqual(s["range"] or 0, 0.2)
        self.assertAlmostEqual(s["sd"] or 0, 0.1414, places=4)
        self.assertIsNone(fs.spread([])["mean"])

        def r(seed: int, rmse: float, ratio: float) -> dict[str, Any]:
            return {"seed": seed, "metrics": {
                "validation": {"rmse": rmse, "ratio": ratio}, "test": {"rmse": rmse, "ratio": ratio},
                "unseen": {"rmse": 2 * rmse, "ratio": 1.5}, "test_by_workload": {"burst": ratio}}}

        per_seed = {"random_forest": [r(42, 0.078, 0.56), r(1, 0.081, 0.58)],
                    "xgboost": [r(42, 0.080, 0.57), r(1, 0.080, 0.57)]}
        summary = fs.summarize(per_seed)
        self.assertEqual(summary["rf_better_on_test"], "1/2")
        self.assertAlmostEqual(summary["random_forest"]["test"]["range"] or 0, 0.02)
        self.assertEqual(summary["xgboost"]["test"]["range"], 0.0)
        md = fs.report_md({"model_version": "m", "dataset_version": "d", "seeds": [42, 1],
                           "reproduction": {"xgboost": {"ok": True, "refit": 0.08,
                                                        "frozen": 0.08}}}, per_seed, summary)
        self.assertIn("| random_forest | 1 | 0.5800 | 0.5800 | 1.5000 | 0.08100 |", md)
        self.assertIn("xgboost yes", md)


if __name__ == "__main__":
    unittest.main()
