from __future__ import annotations

import unittest
from datetime import datetime, timedelta, timezone
from typing import Any

from scripts.analysis import vl_feedback as vl

T0 = datetime(2026, 12, 7, tzinfo=timezone.utc)


def at(s: float) -> str:
    return (T0 + timedelta(seconds=s)).isoformat()


def payload(s: float, value: float, updates: int, misses: int) -> dict[str, Any]:
    m = {"initial": 0.1, "value": value, "updates": updates, "misses": misses}
    return {"created_at": at(s), "margin_feedback": {"margins": {"c1": m, "c2": dict(m)}}}


class VlFeedbackTest(unittest.TestCase):
    def test_phase_m2(self) -> None:
        samples = [(t, {"c1": 1.1 if t in (40.0, 350.0, 1000.0) else 0.5})
                   for t in (10.0, 40.0, 350.0, 700.0, 1000.0)]
        self.assertEqual(vl.phase_m2(samples), [1.0, 1.0, 0.0, 1.0])

    def test_forecast_margins(self) -> None:
        start = T0.timestamp()
        res = vl.forecast_margins([payload(100, 0.12, 50, 3), payload(650, 0.2, 500, 40),
                                   payload(1190, 0.15, 1000, 50)], start)
        self.assertEqual(res["max_by_phase"], [0.12, 0.12, 0.2, 0.15])
        self.assertEqual((res["updates"], res["misses"]), (2000, 100))
        self.assertAlmostEqual(res["coverage"], 0.95)
        self.assertEqual((res["max_initial"], res["max_final"]), (0.1, 0.15))
        with self.assertRaises(ValueError):
            vl.forecast_margins([{"created_at": at(5)}], start)

    def test_outcome_margin_both_modes(self) -> None:
        def rec(u: float, pred: float, m: float, fb: Any = None, conf: bool = False) -> Any:
            r = {"status": "COMMITTED", "decided_at": at(50),
                 "selected": {"predicted_dst_utilization": pred, "utilization_margin": m},
                 "actual_post": {"u_dst": u, "confounded": conf}}
            if fb is not None:
                r["margin_feedback"] = {"margin": fb}
            return r
        fixed = vl.outcome_margin([rec(0.9, 0.7, 0.14), rec(0.8, 0.7, 0.14),
                                   rec(2.0, 0.7, 0.14, conf=True)])
        self.assertEqual((fixed["scored"], fixed["covered"], fixed["updates"]), (2, 1, 0))
        fb = {"initial": 0.14, "value": 0.16, "updates": 2, "misses": 1}
        adaptive = vl.outcome_margin([rec(0.8, 0.7, 0.14, {**fb, "updates": 1}),
                                      rec(0.9, 0.7, 0.15, fb)])
        self.assertEqual((adaptive["updates"], adaptive["final"]), (2, 0.16))

    def test_summary_and_report(self) -> None:
        row = {"method": "full", "workload": "oscillating", "last_snapshot_s": 1210.0,
               "m2_by_phase": [1.0, 0.0, 0.0, 2.0],
               "m_f": {"max_initial": 0.1, "max_by_phase": [0.1, 0.2, 0.2, 0.2],
                       "coverage": 0.95, "updates": 4000},
               "m_u": {"updates": 3, "final": 0.15, "scored": 3, "covered": 3}}
        g = vl.summarize([row, dict(row, m2_by_phase=[3.0, 0.0, 0.0, 0.0])])
        self.assertEqual(g["full oscillating"]["m2_by_phase"], [2.0, 0.0, 0.0, 1.0])
        self.assertEqual(g["full oscillating"]["mu_coverage"], 1.0)
        self.assertIn("full oscillating", vl.report_md(g))


if __name__ == "__main__":
    unittest.main()
