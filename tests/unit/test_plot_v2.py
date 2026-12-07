"""plot_v2: medians per cell and the three v2 figures, on a small synthetic plan."""
from __future__ import annotations

import csv
import json
import tempfile
import unittest
from pathlib import Path

from scripts.analysis import plot_v2 as pv


def write(path: Path, rows: list[dict[str, str]]) -> None:
    with path.open("w", newline="", encoding="utf-8") as handle:
        w = csv.DictWriter(handle, fieldnames=list(rows[0]))
        w.writeheader()
        w.writerows(rows)


class PlotV2Test(unittest.TestCase):
    def test_cells_and_figures(self) -> None:
        v: list[dict[str, str]] = []
        vg: list[dict[str, str]] = []
        for s in (1, 2, 3):
            for m, r in (("full", 57.0 + s), ("full_rk3", 2.0 + s)):
                for f in pv.FAULTS:
                    v.append({"method": m, "workload": f, "seed": str(s),
                              "overload_time_s": "100", "committed": "1",
                              "gate_recovery": json.dumps({"ready_after_fault_s": r})})
            for m, m2 in (("full", 14.0), ("full_cv2", 3.0)):
                for w in pv.COOL_WL:
                    v.append({"method": m, "workload": w, "seed": str(s),
                              "overload_time_s": str(m2 + s), "committed": "3",
                              "gate_recovery": ""})
            for m in ("full", "full_no_dst_risk"):
                for lvl in pv.LEVELS:
                    vg.append({"method": m, "workload": lvl, "seed": str(s),
                               "overload_time_s": "211", "committed": "1" if m != "full" else "0"})
        c = pv.cells(v, ("full", "full_rk3"), ("d1",), "ready")
        self.assertEqual(c[("full", "d1")], (59.0, 58.0, 60.0))
        self.assertEqual(c[("full_rk3", "d1")], (4.0, 3.0, 5.0))
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            write(root / "v.csv", v)
            write(root / "vg.csv", vg)
            self.assertEqual(pv.main(["--episodes-v", str(root / "v.csv"), "--episodes-vg",
                                      str(root / "vg.csv"), "--out", str(root / "out")]), 0)
            names = sorted(p.name for p in (root / "out").iterdir())
            self.assertEqual(len(names), 6)
            self.assertIn("fig5_VG_gate.pdf", names)


if __name__ == "__main__":
    unittest.main()
