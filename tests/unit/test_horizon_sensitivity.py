"""Horizon relabelling and scoring of scenario G."""
from __future__ import annotations

import unittest

import numpy as np

from scripts.analysis import horizon_sensitivity as hs


def seq(sid: str, us: list[float]) -> list[dict]:
    return [{"sequence_id": sid, "observed_at": f"2026-11-01T00:00:{i:02d}+00:00",
             "utilization": u} for i, u in enumerate(us)]


class HorizonTest(unittest.TestCase):
    def test_relabel_stays_inside_a_sequence(self) -> None:
        rows = seq("a", [0.1, 0.2, 0.3, 0.4]) + seq("b", [0.9, 1.0])
        one = hs.relabel(rows, 1)
        self.assertEqual([(r["sequence_id"], r["future_utilization"]) for r in one],
                         [("a", 0.2), ("a", 0.3), ("a", 0.4), ("b", 1.0)])
        self.assertEqual(len(hs.relabel(rows, 3)), 1)      # only a[0] -> a[3]
        self.assertEqual(hs.relabel(rows, 5), [])

    def test_score(self) -> None:
        y = np.array([1.0, 0.5, 1.2])
        current = np.array([0.9, 0.5, 1.1])
        out = hs.score(y, y.copy(), current, m_f=0.05)
        self.assertEqual(out["rmse_ratio"], 0.0)
        self.assertEqual(out["coverage_one_sided"], 1.0)
        self.assertEqual(out["runtime_rule"]["missed_overload"], 0.0)
        self.assertIn("| 3 |", hs.report_md([{"h": 3, "m_f": 0.1, "test": out, "unseen": out}]))


if __name__ == "__main__":
    unittest.main()
