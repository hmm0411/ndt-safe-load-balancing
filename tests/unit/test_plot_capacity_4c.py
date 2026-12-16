"""plot_capacity_4c: medians over repeats and the capacity figure, on a small synthetic table."""
from __future__ import annotations

import tempfile
import unittest
from pathlib import Path

from scripts.analysis import plot_capacity_4c as pc


def rows() -> list[dict[str, str]]:
    out: list[dict[str, str]] = []
    for c in ("c1", "c2"):
        for rate in (50.0, 90.0, 180.0):
            for rep, setup in ((1, 10.0), (2, 30.0), (3, 20.0)):
                out.append({"experiment": "capacity-4c40s-fine", "controller": c, "valid": "True",
                            "target_new_flow_rate": str(rate), f"setup_p95_ms_{c}": str(setup)})
                out.append({"experiment": "capacity-4c40s-noprobe-fine", "controller": c,
                            "valid": "True", "target_new_flow_rate": str(rate),
                            "processed_packet_in_rate_mean": str(rate * 10 + rep)})
    out.append({"experiment": "capacity-4c40s-fine", "controller": "c1", "valid": "False",
                "target_new_flow_rate": "50.0", "setup_p95_ms_c1": "999"})
    return out


class PlotCapacity4cTest(unittest.TestCase):
    def test_medians_use_the_row_controller_column_and_skip_invalid(self) -> None:
        lat = pc.medians(rows(), "capacity-4c40s-fine", "setup_p95_ms_{c}")
        self.assertEqual(lat[("c1", 50.0)], 20.0)
        self.assertEqual(lat[("c2", 180.0)], 20.0)
        pps = pc.medians(rows(), "capacity-4c40s-noprobe-fine", "processed_packet_in_rate_mean")
        self.assertEqual(pps[("c2", 90.0)], 902.0)

    def test_missing_experiment_raises(self) -> None:
        with self.assertRaises(ValueError):
            pc.medians(rows(), "nope", "setup_p95_ms_{c}")

    def test_figure_renders(self) -> None:
        cap = {c: {"setup_knee_rate_fps": 180.0, "c_safe_pps": 920.0} for c in ("c1", "c2")}
        with tempfile.TemporaryDirectory() as tmp:
            made = pc.fig_capacity(rows(), cap, Path(tmp))
            self.assertEqual([p.name for p in made], ["fig5_capacity_4c.pdf", "fig5_capacity_4c.png"])
            self.assertTrue(all(p.stat().st_size > 0 for p in made))


if __name__ == "__main__":
    unittest.main()
