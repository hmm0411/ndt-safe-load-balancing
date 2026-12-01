"""Scenario G margin sensitivity on data whose answer is known."""
from __future__ import annotations

import unittest

import numpy as np

from scripts.analysis import margin_sensitivity as ms
from src.twin.forecasting.margin import error_margins


def split(e: list[float], current: float = 0.5) -> dict:
    n = len(e)
    pred = np.full(n, 0.9)
    return {"y": pred + np.asarray(e), "pred": pred, "current": np.full(n, current),
            "controllers": ["c1", "c2"] * (n // 2)}


class SensitivityTest(unittest.TestCase):
    def test_alpha_005_abs_is_the_deployed_rule(self) -> None:
        val = split([0.01 * i * (-1) ** i for i in range(40)])
        e = val["y"] - val["pred"]
        deployed = error_margins(val["y"], val["pred"], val["controllers"], alpha=0.05)
        m = ms.margins_at(e, val["controllers"], 0.05, "abs")
        self.assertAlmostEqual(m["global"], deployed["global"])
        self.assertEqual(m["controllers"], deployed["controllers"])
        one = ms.margins_at(e, val["controllers"], 0.05, "one_sided")
        self.assertAlmostEqual(one["global"], deployed["one_sided_q95"])
        with self.assertRaises(ValueError):
            ms.margins_at(e, val["controllers"], 0.05, "two")

    def test_smaller_alpha_wider_margin_fewer_misses(self) -> None:
        splits = {"validation": split([0.01 * i for i in range(40)]),
                  "test": split([0.02 * i for i in range(40)]),
                  "unseen": split([0.0] * 40, current=1.2)}
        rows = ms.sensitivity(splits)
        abs_rows = [r for r in rows if r["kind"] == "abs"]
        margins = [r["margins"]["global"] for r in abs_rows]
        self.assertEqual(margins, sorted(margins, reverse=True))   # alpha 0.01 widest
        cover = [r["test"]["coverage_one_sided"] for r in abs_rows]
        self.assertEqual(cover, sorted(cover, reverse=True))
        # U(t) >= 1 alarms whatever the forecast: no miss on the hot "unseen" split
        self.assertTrue(all(r["unseen"]["runtime_rule"]["alarms"] == 40 for r in rows))
        self.assertIn("| 0.05 | abs |", ms.report_md(rows, {"global": margins[1]}))


if __name__ == "__main__":
    unittest.main()
