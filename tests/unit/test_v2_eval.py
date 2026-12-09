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


class ExtensionPlanTest(unittest.TestCase):
    """Plans VX and VL (07/12) and the d8 flapping fault."""

    def test_vx_vl_counts_and_seeds(self) -> None:
        vx, vl = v2.plan_vx(CFG), v2.plan_vl(CFG)
        x, lng = CFG["v2"]["vx"], CFG["v2"]["vl"]
        n = len(CFG["v2"]["seeds"])
        self.assertEqual(len(vx), n * (len(x["fault_methods"]) * len(x["scenarios"])
                                       + len(x["cooldown_methods"]) * len(x["workloads"])))
        self.assertEqual(len(vl), n * len(lng["methods"]) * len(lng["workloads"]))
        self.assertTrue(all(e.episode_id.startswith("VX-") for e in vx))
        self.assertTrue(all(e.episode_id.startswith("VL-") for e in vl))
        self.assertFalse(v2.used_seeds(CFG) & {e.seed for e in vx + vl})
        self.assertEqual(len({e.episode_id for e in vx + vl}), len(vx) + len(vl))

    def test_d8_actions_and_window(self) -> None:
        from src.experiments.final_evaluation.faults import fault_spec
        f = CFG["faults"]
        spec = fault_spec("d8", f)
        period, on = float(f["d8_period_s"]), float(f["d8_on_s"])
        self.assertEqual(len(spec.actions), int(float(f["window_s"]) // period))
        self.assertEqual([a.at_s for a in spec.actions][:2],
                         [float(f["start_s"]), float(f["start_s"]) + period])
        self.assertTrue(all(a.params["seconds"] == on and a.params["controller_id"] == "c2"
                            for a in spec.actions))
        self.assertEqual(spec.window, (float(f["start_s"]),
                                       float(f["start_s"]) + float(f["window_s"])))
        self.assertIsNotNone(spec.dst_step)                      # the d1 step of c2
        with self.assertRaises(ValueError):
            fault_spec("d8", dict(f, d8_on_s=10, d8_period_s=10))


class ExtensionReportTest(unittest.TestCase):
    def test_vx_and_vl_reports(self) -> None:
        seeds = CFG["v2"]["seeds"]
        vx = [fault_row(m, "d8", s, 6.0, in_window=1 if m == "full" else 0)
              for m in CFG["v2"]["vx"]["fault_methods"] for s in seeds]
        vx += [dict(fault_row("full_no_cooldown", w, s, None), ping_pongs=1,
                    unsafe_migrations=0) for w in CFG["v2"]["vx"]["workloads"] for s in seeds]
        v = [dict(fault_row(m, w, s, None), ping_pongs=0, unsafe_migrations=0)
             for m in ("full", "full_cv2") for w in CFG["v2"]["vx"]["workloads"] for s in seeds]
        res = v2_report.vx_report(vx, v, CFG["v2"], "full_rk3")
        self.assertEqual(res["d8"]["full"]["episodes_executed_in_window"], len(seeds))
        self.assertEqual(res["d8"]["full_rk3"]["executed_in_window"], 0)
        self.assertEqual(res["d8"]["full"]["ready_after_fault_median"], 6.0)
        key = f"{CFG['v2']['vx']['workloads'][0]} full_no_cooldown"
        self.assertEqual(res["cooldown"][key]["ping_pongs"], len(seeds))
        self.assertIn("d8 flapping", v2_report.vx_md(res))
        fixed, adaptive = CFG["v2"]["vl"]["methods"]
        vl = [dict(fault_row(m, w, s, None), overload_time_s=50.0 if m == fixed else 40.0)
              for m in (fixed, adaptive) for w in CFG["v2"]["vl"]["workloads"] for s in seeds]
        out = v2_report.vl_report(vl, CFG["v2"])
        self.assertEqual(out["primary"]["won"], len(vl) // 2)
        self.assertIn("1200 s", v2_report.vl_md(out))


class GateWindowTest(unittest.TestCase):
    def test_vx_reads_the_recomputed_gate_window(self) -> None:
        gate = json.dumps({"decisions_in_window": 50, "valid_decisions_in_window": 25,
                           "gate_changes_in_window": 12, "executed_before_effect": 1})
        vx = [dict(fault_row(m, "d8", s, 1.0), gate_window=gate, unsafe_migrations=1)
              for m in CFG["v2"]["vx"]["fault_methods"] for s in CFG["v2"]["seeds"][:2]]
        res = v2_report.vx_report(vx, [], CFG["v2"], "full_rk3")["d8"]["full_rk3"]
        self.assertEqual((res["decisions_in_window"], res["valid_decisions_in_window"],
                          res["gate_changes_in_window"], res["executed_before_effect"],
                          res["unsafe"]), (100, 50, 24, 2, 2))


class CombinedPlanTest(unittest.TestCase):
    """Plan VC (09/12): full_v2 on the V/VX cells, read against Full, full_rk3, full_cv2."""

    def test_vc_plan_cells(self) -> None:
        vc = v2.plan_vc(CFG)
        x, seeds = CFG["v2"]["vc"], CFG["v2"]["seeds"]
        cells = len(x["recovery_scenarios"]) + len(x["flapping_scenarios"]) + len(x["workloads"])
        self.assertEqual(len(vc), cells * len(seeds))
        self.assertTrue(all(e.episode_id.startswith("VC-") and e.method == x["method"]
                            for e in vc))
        self.assertEqual({e.seed for e in vc}, set(seeds))
        self.assertFalse(v2.used_seeds(CFG) & {e.seed for e in vc})
        prior = {e.episode_id for e in v2.plan_vx(CFG) + v2.plan_vl(CFG)}
        self.assertFalse(prior & {e.episode_id for e in vc})

    def test_vc_report_tests_and_conditions(self) -> None:
        x, seeds = CFG["v2"]["vc"], CFG["v2"]["seeds"]
        rec, wls = x["recovery_scenarios"], x["workloads"]
        v = [fault_row(m, s, seed, 50.0 if m == "full" else 3.0)
             for m in ("full", "full_rk3") for s in rec for seed in seeds]
        v += [dict(fault_row(m, w, seed, None), overload_time_s=10.0 if m == "full" else 4.0,
                   ping_pongs=0, unsafe_migrations=0)
              for m in ("full", "full_cv2") for w in wls for seed in seeds]
        vx = [fault_row(m, "d8", seed, 1.0, unsafe_migrations=0) for m in ("full", "full_rk3")
              for seed in seeds]
        vc = [fault_row(x["method"], s, seed, 3.0) for s in rec for seed in seeds]
        vc += [fault_row(x["method"], "d8", seed, 1.0, unsafe_migrations=0) for seed in seeds]
        vc += [dict(fault_row(x["method"], w, seed, None), overload_time_s=4.0,
                    ping_pongs=1 if seed == seeds[0] else 0, unsafe_migrations=0)
               for w in wls for seed in seeds]
        res = v2_report.vc_report(vc, v, vx, CFG["v2"])
        n = len(rec) * len(seeds)
        self.assertEqual((res["primary"]["RC"]["won"], res["primary"]["KC"]["won"]), (n, n))
        self.assertEqual(res["versus_parts"]["recovery"]["tied"], n)
        self.assertEqual(res["conditions"]["ping_pongs"], len(wls))
        self.assertFalse(res["conditions"]["all_hold"])
        self.assertEqual(res["d8"][x["method"]]["episodes"], len(seeds))
        self.assertIn("full_v2", v2_report.vc_md(res))
