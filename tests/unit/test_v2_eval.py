"""v2 plans, the pilot rule for k and the paired analysis, on data whose answer is known."""
from __future__ import annotations

import csv
import json
import tempfile
import unittest
from pathlib import Path
from typing import Any

import yaml

from scripts.analysis import v2_report
from src.experiments.final_evaluation import v2

CFG = yaml.safe_load((Path(__file__).resolve().parents[2]
                      / "configs/experiments/campaign_4c_v1.yaml").read_text(encoding="utf-8"))


def write(path: Path, rows: list[dict[str, Any]]) -> None:
    fields = list(dict.fromkeys(k for r in rows for k in r))
    with path.open("w", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=fields)
        writer.writeheader()
        writer.writerows(rows)


def fault_row(method: str, workload: str, seed: int, ready: float | None,
              **extra: Any) -> dict[str, Any]:
    check = {"pass": True, "executed_in_window": extra.pop("in_window", 0),
             "executed_to_c3": extra.pop("to_c3", 0)}
    return {"method": method, "workload": workload, "seed": seed,
            "gate_recovery": json.dumps({"ready_after_fault_s": ready}),
            "fault_check": json.dumps(check), "statuses": json.dumps(extra.pop("st", {})),
            "executed_on_invalid": extra.pop("invalid", 0), "overload_time_s": 100.0,
            "migrations": 1, "committed": 1, "rollbacks": 0, **extra}


class PlanTest(unittest.TestCase):
    def test_plans_and_seeds(self) -> None:
        pilot = v2.plan_pilot(CFG)
        self.assertEqual(len(pilot), 3 * 3 * 2 + 3)
        main = v2.plan_main(CFG, "full_rk5")
        self.assertEqual(len(main), 60 + 60)
        self.assertEqual({e.seed for e in main}, set(CFG["v2"]["seeds"]))
        self.assertEqual(len(v2.plan_main(CFG, None)), 60)
        self.assertEqual(len(v2.plan_gate(CFG)), 60)
        self.assertTrue(all(e.episode_id.startswith("V-") for e in main))
        self.assertFalse(v2.used_seeds(CFG) & {e.seed for e in pilot + main})
        with self.assertRaises(ValueError):
            v2.plan_main(CFG, "full")                     # not a pilot recovery method
        bad = dict(CFG, v2={**CFG["v2"], "seeds": [9801, 9962]})
        with self.assertRaises(ValueError):
            v2.plan_main(bad, None)                       # a v1 evaluation seed


class ChooseKTest(unittest.TestCase):
    def test_smallest_qualifying_k(self) -> None:
        rows = []
        for w in ("d1", "d2", "d3"):
            for s in (9951, 9952):
                rows.append(fault_row("full_rk3", w, s, 12.0,
                                      in_window=1 if (w, s) == ("d1", 9951) else 0))
                rows.append(fault_row("full_rk5", w, s, 15.0))
                rows.append(fault_row("full_rk10", w, s, 20.0))
        res = v2.choose_k(rows, ["full_rk3", "full_rk5", "full_rk10"])
        self.assertFalse(res["methods"]["full_rk3"]["qualifies"])
        self.assertEqual(res["chosen"], "full_rk5")
        rows = [fault_row("full_rk5", "d1", 9951, None)]
        self.assertIsNone(v2.choose_k(rows, ["full_rk5"])["chosen"])


class PairedTest(unittest.TestCase):
    def test_paired_and_report(self) -> None:
        rows = []
        for w in ("d1", "d2", "d3"):
            for s in range(9961, 9971):
                rows.append(fault_row("full", w, s, 60.0))
                rows.append(fault_row("full_rk5", w, s, 15.0 if s != 9961 else 60.0))
        for w in ("gradual", "oscillating", "hot_switch"):
            for s in range(9961, 9971):
                for m, m2 in (("full", 40.0), ("full_cv2", 40.0 - (s % 3))):
                    rows.append({"method": m, "workload": w, "seed": s, "overload_time_s": m2,
                                 "committed": 2, "migrations": 2, "ping_pongs": 0,
                                 "unsafe_migrations": 0, "overload_exposure_normalized": 0.1,
                                 "max_u": 1.2, "confounded_windows": 0})
        r = v2.paired(rows, "full", "full_rk5", "ready_after_fault_s", True,
                      ["d1", "d2", "d3"])
        self.assertEqual((r["n_pairs"], r["won"], r["tied"]), (30, 27, 3))
        self.assertAlmostEqual(r["p_exact"], 2 / 2 ** 27)
        self.assertEqual(r["improvement_median"], 45.0)
        self.assertEqual(r["rank_biserial"], 1.0)
        self.assertEqual(r["per_workload"]["d1"]["won"], 9)
        with tempfile.TemporaryDirectory() as tmp:
            src, out = Path(tmp) / "v.csv", Path(tmp) / "V"
            write(src, rows)
            self.assertEqual(v2_report.main(["main", "--episodes", str(src),
                                             "--recovery-method", "full_rk5",
                                             "--out", str(out)]), 0)
            res = json.loads((out / "v2_main.json").read_text())
            k = res["primary"]["K"]
            self.assertEqual((k["n_pairs"], k["tied"]), (30, 9))   # s % 3 == 0 ties
            self.assertAlmostEqual(res["holm"]["R"], 2 * r["p_exact"])
            md = (out / "v2_main.md").read_text()
            self.assertIn("| R full_rk5 vs full | ready_after_fault_s | 30 | 27/3/0 |", md)
            self.assertIn("full_rk5: pass 10/10, executed to c3 0", md)

    def test_bootstrap_ci_brackets_the_median(self) -> None:
        lo, hi = v2.bootstrap_median_ci([1.0, 2.0, 3.0, 4.0, 5.0], resamples=2000) or (0, 0)
        self.assertLessEqual(lo, 3.0)
        self.assertGreaterEqual(hi, 3.0)
        self.assertIsNone(v2.bootstrap_median_ci([]))


if __name__ == "__main__":
    unittest.main()
