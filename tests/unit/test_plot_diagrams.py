from __future__ import annotations

import tempfile
import unittest
from pathlib import Path

import yaml

from scripts.analysis import plot_diagrams as pd

ROOT = Path(__file__).resolve().parents[2]


class OwnershipGroupsTest(unittest.TestCase):
    def test_groups_by_controller_in_order(self) -> None:
        groups = pd.ownership_groups({"s3": "c2", "s1": "c1", "s2": "c1", "s4": "c2"})
        self.assertEqual(groups, [("c1", [1, 2]), ("c2", [3, 4])])

    def test_bad_switch_name(self) -> None:
        with self.assertRaises(ValueError):
            pd.ownership_groups({"switch1": "c1"})

    def test_4c40s_config_has_ten_switches_per_controller(self) -> None:
        topo = yaml.safe_load((ROOT / "configs/controllers_4c40s.yaml").read_text())
        groups = pd.ownership_groups(topo["initial_ownership"])
        self.assertEqual([c for c, _ in groups], ["c1", "c2", "c3", "c4"])
        self.assertTrue(all(len(s) == 10 for _, s in groups))


class EpisodePhasesTest(unittest.TestCase):
    def test_campaign_config(self) -> None:
        cfg = yaml.safe_load((ROOT / "configs/experiments/campaign_4c_v1.yaml").read_text())
        ph = pd.episode_phases(cfg)
        self.assertEqual((ph["warmup"], ph["decisions_end"], ph["duration"]), (30, 195, 240))
        self.assertEqual((ph["fault_start"], ph["fault_end"]), (30, 90))

    def test_inconsistent_phases(self) -> None:
        cfg = {"warmup_s": 30, "duration_s": 60,
               "faults": {"start_s": 30, "window_s": 60, "migrate_at_s": 40}}
        with self.assertRaises(ValueError):
            pd.episode_phases(cfg)


class FiguresTest(unittest.TestCase):
    def test_main_writes_pdf_and_png(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            self.assertEqual(pd.main(["--out", tmp]), 0)
            names = sorted(p.name for p in Path(tmp).iterdir())
        for stem in ("fig5_architecture", "fig5_topology", "fig5_episode_timeline",
                     "fig5_transaction"):
            self.assertIn(f"{stem}.pdf", names)
            self.assertIn(f"{stem}.png", names)


if __name__ == "__main__":
    unittest.main()
