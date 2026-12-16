"""plot_final: decision-outcome shares, and every figure drawn from a small synthetic set."""
from __future__ import annotations

import json
import tempfile
import unittest
from pathlib import Path
from typing import Any

from scripts.analysis import plot_final as pf


def row(method: str, workload: str, seed: int, **extra: Any) -> dict[str, str]:
    base = {"episode_id": f"D-{method}-{workload}-s{seed}", "method": method,
            "workload": workload, "seed": str(seed), "overload_time_s": "10",
            "migrations": "3", "ping_pongs": "0", "step_overload_after_fault_s": "12",
            "gate_recovery": json.dumps({"ready_after_fault_s": 0.4}),
            "statuses": json.dumps({"NO_RISK": 6, "COMMITTED": 2, "DEFERRED": 2})}
    return {**base, **{k: str(v) for k, v in extra.items()}}


class PlotFinalTest(unittest.TestCase):
    def test_status_shares_and_unknown(self) -> None:
        rows = [row("full", "w", 1), row("full", "w", 2, statuses=json.dumps({"ODD": 1}))]
        shares = pf.status_shares(rows, "method", ["full", "none"])
        self.assertEqual(list(shares), ["full"])
        names = [n for n, _ in pf.STATUS_GROUPS]
        self.assertAlmostEqual(shares["full"][names.index("executed")], 2 / 11)
        self.assertAlmostEqual(shares["full"][names.index("no risk")], 6 / 11)
        self.assertEqual(pf.unknown_statuses(rows), {"ODD"})

    def test_helpers(self) -> None:
        self.assertEqual(pf.spread([3.0, None, 1.0, 2.0]), (2.0, 1.0, 3.0))
        self.assertIsNone(pf.spread([None]))
        self.assertEqual(pf.gate_value(row("full", "d8", 1), "ready_after_fault_s"), 0.4)
        self.assertIsNone(pf.gate_value(row("full", "d8", 1, gate_recovery=""), "x"))

    def test_figures_render(self) -> None:
        rows = [row(m, w, s) for s in (1, 2, 3)
                for m in ("full", "full_rk3", "full_cv2", "full_no_cooldown", "threshold")
                for w in ("d8", "gradual", "oscillating", "hot_switch", "d7-u080")]
        episodes = [{"workload": w, "m2_count_s": 50.0, "m2_dt_s": 52.0, "m2_upper_s": 60.0}
                    for w in ("d3", "gradual")]
        groups = {f"{m} {w}": {"mf_by_phase": [0.1, 0.12, None, 0.13],
                               "m2_by_phase": [1.0, 0.0, 0.0, 2.0]}
                  for m in ("full", "ndt_no_feedback") for w in ("oscillating", "hot_switch")}
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp)
            pf.plt.rcParams.update(pf.STYLE)
            made = (pf.fig_m2_audit(episodes, out) + pf.fig_status_mix(rows, rows, out)
                    + pf.fig_vx_d8(rows, out) + pf.fig_vx_cooldown(rows, out)
                    + pf.fig_vl_feedback(groups, out))
            # status mix is two figures (methods, D7 levels): 6 figures x (pdf, png)
            self.assertEqual(len(made), 12)
            self.assertTrue({"fig5_status_mix_methods.png", "fig5_status_mix_d7.png"}
                            <= {p.name for p in made})
            self.assertTrue(all(p.exists() and p.stat().st_size > 0 for p in made))


if __name__ == "__main__":
    unittest.main()
