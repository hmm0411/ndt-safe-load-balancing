from __future__ import annotations

import tempfile
import unittest
from pathlib import Path

from scripts.analysis import plot_chapter5 as pc


def row(method: str, workload: str, seed: str, m2: str, **kw: str) -> dict[str, str]:
    return {"method": method, "workload": workload, "seed": seed, "overload_time_s": m2,
            "episode_id": kw.pop("episode_id", f"B-{method}-{workload}-s{seed}"), **kw}


class ShapingTest(unittest.TestCase):
    def test_win_tie_loss_pairs_by_workload_and_seed(self) -> None:
        rows = [row("full", "gradual", "1", "5"), row("threshold", "gradual", "1", "9"),
                row("full", "gradual", "2", "4"), row("threshold", "gradual", "2", "4"),
                row("full", "burst", "1", "7"), row("threshold", "burst", "1", "3"),
                row("full", "burst", "2", "")]                    # no value: not paired
        self.assertEqual(pc.win_tie_loss(rows, "full", "threshold"), (1, 1, 1))

    def test_summary_cells_and_median(self) -> None:
        cells = pc.summary_cells([{"metric": "m", "method": "full", "workload": "w",
                                   "median": "2", "min": "1", "max": "3"},
                                  {"metric": "other", "method": "full", "workload": "w",
                                   "median": "9", "min": "9", "max": "9"}], "m")
        self.assertEqual(cells, {("full", "w"): (2.0, 1.0, 3.0)})
        self.assertEqual(pc.median([3, 1, 2, 10]), 2.5)

    def test_d7_levels_and_oracle(self) -> None:
        rows = [row("full", "d7-u090", "1", "211", unsafe_migrations="0", episode_id="D-full-d7-u090-s1"),
                row("threshold", "d7-u090", "1", "60", unsafe_migrations="2", episode_id="D-t-d7-u090-s1"),
                row("threshold", "d7-u090", "2", "70", unsafe_migrations="0", episode_id="D-t-d7-u090-s2")]
        lv = pc.d7_levels(rows)["d7-u090"]
        self.assertEqual((lv["threshold"]["unsafe"], lv["threshold"]["unsafe_episodes"]), (2.0, 1.0))
        self.assertEqual(lv["threshold"]["m2_med"], 65.0)
        orc = pc.oracle_by_rank([row("full_rank1", "gradual", "1", "40"),
                                 row("full_rank2", "gradual", "1", "30"),
                                 row("full_random_rank", "gradual", "1", "1")], "overload_time_s")
        self.assertEqual(orc, {"gradual": {1: 40.0, 2: 30.0}})


class CommittedResultsTest(unittest.TestCase):
    def test_figures_from_the_committed_results(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            self.assertEqual(pc.main(["--out", tmp]), 0)
            pngs = sorted(p.name for p in Path(tmp).glob("*.png"))
        self.assertIn("fig5_B_win_tie_loss.png", pngs)
        self.assertIn("fig5_D7_safety_vs_cost.png", pngs)
        self.assertEqual(len(pngs), 16)
        self.assertIn("fig5_forecast_coverage.png", pngs)


if __name__ == "__main__":
    unittest.main()
