from __future__ import annotations

import json
import tempfile
import unittest
from pathlib import Path
from typing import Any

from scripts.analysis import gate_rescore as g


def ep(scenario: str, method: str, workload: str, decisions: list[dict[str, Any]],
       margin: dict[str, list[float | None]] | None = None) -> dict[str, Any]:
    return {"episode": {"id": f"{scenario}-{method}-{workload}", "scenario": scenario,
                        "method": method, "workload": workload},
            "decisions": decisions, "forecast": {"margin": margin or {}}}


def committed(t: float, pred: float, obs: float, m: float | None = 0.1386,
              value: float | None = None) -> dict[str, Any]:
    d: dict[str, Any] = {"t": t, "status": "COMMITTED", "at_risk": ["c1"],
                         "selected": {"pred_dst": pred, "margin": m}, "actual_post": {"u_dst": obs}}
    if value is not None:
        d["margin_feedback"] = {"covered": True, "mode": "adaptive", "margin": {"value": value}}
    return d


class QuantileTest(unittest.TestCase):
    def test_finite_sample_rank(self) -> None:
        self.assertEqual(g.quantile_upper([3, 1, 2, 4], 0.5), 3)      # ceil(5*0.5)=3rd
        self.assertEqual(g.quantile_upper([1, 2], 0.95), 2)           # capped at n
        self.assertIsNone(g.quantile_upper([], 0.95))


class ResidualTest(unittest.TestCase):
    def test_faults_d1_d6_are_excluded_d7_kept(self) -> None:
        eps = [ep("B", "full", "gradual", [committed(40, 0.70, 0.75)]),
               ep("D", "full", "d1", [committed(70, 0.60, 0.90)]),
               ep("D", "threshold", "d7-u080", [committed(35, 0.85, 0.95, m=None)]),
               ep("B", "full", "burst", [{"t": 1, "status": "RESTORED", "selected": {"pred_dst": 0.5},
                                          "actual_post": {"u_dst": 0.6}}])]
        rows = g.residuals(eps)
        self.assertEqual([r["workload"] for r in rows], ["gradual", "d7-u080"])
        s = g.residual_summary(rows)
        self.assertEqual(s["n"], 2)
        self.assertAlmostEqual(s["max"], 0.10)
        self.assertEqual(s["coverage_deployed"], 1.0)                 # only the row with a margin


class D7Test(unittest.TestCase):
    def test_first_at_risk_decision_and_margin_grid(self) -> None:
        cand = {"pred_dst": 0.90, "failed": [g.DST], "precheck": [], "outcome_status": "OK", "safe": False}
        other = {"pred_dst": 0.50, "failed": [g.DST, "COOLDOWN_ACTIVE"], "safe": False}
        decisions = [{"t": 30, "at_risk": [], "candidates": []},
                     {"t": 31, "at_risk": ["c1"], "candidates": [cand, other]},
                     {"t": 32, "at_risk": ["c1"], "candidates": [{**cand, "pred_dst": 0.1}]}]
        decisions.insert(0, {"t": 10, "mode": "DRY_RUN", "at_risk": ["c1"], "candidates": [{**cand, "pred_dst": 0.1}]})
        res = g.d7_counterfactual([ep("D", "full", "d7-u080", decisions)], errors=[-0.05, 0.0, 0.12],
                                  margins=(0.1386, 0.10, 0.0))
        lvl = res["d7-u080"]["by_margin"]
        self.assertEqual(lvl["0.1386"]["unlocked"], 0)
        self.assertEqual(lvl["0.1"]["unlocked"], 1)                    # 0.90 + 0.10 <= 1
        self.assertAlmostEqual(lvl["0.1"]["mean_risk_of_overload"], 1 / 3)   # only e = 0.12 >= 1 - 0.90
        self.assertIsNone(lvl["0.1386"]["mean_risk_of_overload"])
        self.assertEqual(res["d7-u080"]["first_decision_failed_checks"],
                         {"DST_UTILIZATION_UNSAFE": 1, "COOLDOWN_ACTIVE + DST_UTILIZATION_UNSAFE": 1})


class CooldownFeedbackTest(unittest.TestCase):
    def test_cooldown_grid_and_feedback(self) -> None:
        blocked = {"t": 60, "at_risk": ["c1"], "status": "DEFERRED", "detail": "cooldown 20.5/37 s",
                   "reasons": {"COOLDOWN_ACTIVE": 1}}
        eps = [ep("B", "full", "gradual", [committed(40, 0.7, 0.72, value=0.1376), blocked,
                                           {**blocked, "t": 70, "detail": "cooldown 30.5/37 s"},
                                           {**blocked, "mode": "DRY_RUN"}],
                  margin={"c1": [0.096, 0.090, None], "c2": [0.096, 0.096]}),
               ep("B", "ndt_no_feedback", "gradual", [committed(40, 0.7, 0.72)])]
        cd = g.cooldown_grid(eps, cooldowns=(37.0, 25.0, 20.0))["gradual"]
        self.assertEqual(cd["blocked_by_cooldown"], 2)
        self.assertEqual(cd["unblocked_if"], {"37": 0, "25": 1, "20": 2})
        fb = g.feedback(eps)
        self.assertEqual(fb["full"]["m_u_updates"], 1)
        self.assertAlmostEqual(fb["full"]["m_u_last_median"], 0.1376)
        self.assertAlmostEqual(fb["full"]["m_f_span_max"], 0.006)
        self.assertEqual(fb["ndt_no_feedback"]["m_u_updates"], 0)


class CliTest(unittest.TestCase):
    def test_main_writes_json_and_md(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "episodes").mkdir()
            e = ep("B", "full", "gradual", [committed(40, 0.7, 0.72, value=0.1376)])
            (root / "episodes/a.json").write_text(json.dumps(e))
            (root / "index.json").write_text(json.dumps({"episodes": [{"scenario": "B", "path": "episodes/a.json"}]}))
            self.assertEqual(g.main(["--index", str(root / "index.json"), "--out", str(root / "o/r.json")]), 0)
            self.assertIn("m_U in the closed loop", (root / "o/r.md").read_text())


if __name__ == "__main__":
    unittest.main()
