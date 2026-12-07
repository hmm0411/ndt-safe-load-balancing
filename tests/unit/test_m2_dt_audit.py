from __future__ import annotations

import unittest
from typing import Any

from scripts.analysis import m2_dt_audit as audit


def samples(times: list[float], over: set[float]) -> list[tuple[float, dict[str, float]]]:
    return [(t, {"c1": 1.2 if t in over else 0.5, "c2": 0.4}) for t in times]


class M2DtTest(unittest.TestCase):
    def test_regular_interval_matches_the_count(self) -> None:
        r = audit.m2_dt(samples([30.0, 31.0, 32.0, 33.0], {31.0, 32.0}))
        self.assertEqual(r["m2_count_s"], 2.0)
        self.assertAlmostEqual(r["m2_dt_s"], 2.0)
        self.assertEqual(r["unobserved_s"], 0.0)
        self.assertEqual(r["m2_upper_s"], r["m2_dt_s"])

    def test_gap_is_capped_and_bounded(self) -> None:
        # 33 -> 40: a 7 s gap; median interval 1 s, so dt = 1.5 and 5.5 s unobserved
        r = audit.m2_dt(samples([30.0, 31.0, 32.0, 33.0, 40.0, 41.0], {33.0}))
        self.assertEqual(r["median_interval_s"], 1.0)
        self.assertAlmostEqual(r["m2_dt_s"], 1.5)
        self.assertAlmostEqual(r["unobserved_s"], 5.5)
        self.assertAlmostEqual(r["m2_upper_s"], 7.0)
        self.assertLessEqual(r["m2_dt_s"], r["m2_upper_s"])

    def test_slower_snapshots_raise_m2_dt(self) -> None:
        r = audit.m2_dt(samples([30.0, 31.2, 32.4, 33.6], {30.0, 31.2, 32.4, 33.6}))
        self.assertEqual(r["m2_count_s"], 4.0)
        self.assertAlmostEqual(r["m2_dt_s"], 4.8)

    def test_empty_raises(self) -> None:
        with self.assertRaises(ValueError):
            audit.m2_dt([])

    def test_b_test_pairs_full_with_each_baseline(self) -> None:
        rows: list[dict[str, Any]] = []
        for seed in range(1, 7):
            rows.append({"episode_id": f"B-{seed}f", "method": "full", "workload": "w",
                         "seed": seed, "m2_dt_s": 10.0})
            for base in audit.B_BASELINES:
                rows.append({"episode_id": f"B-{seed}{base}", "method": base, "workload": "w",
                             "seed": seed, "m2_dt_s": 20.0 + seed})
        rows.append({"episode_id": "V-1", "method": "static", "workload": "w", "seed": 1,
                     "m2_dt_s": 0.0})                     # not plan B: ignored
        res = audit.b_test(rows, "m2_dt_s")
        for base in audit.B_BASELINES:
            self.assertEqual((res[base]["pairs"], res[base]["won"]), (6, 6))
            self.assertAlmostEqual(res[base]["p_exact"], 2 / 64)
        self.assertIn("M2 dt", audit.report_md(audit.summarize(
            [dict(r, m2_count_s=r["m2_dt_s"], m2_upper_s=r["m2_dt_s"], observed_s=1.0,
                  unobserved_s=0.0) for r in rows]), {"m2_dt_s": res}))

    def test_b2_uses_only_its_own_baselines(self) -> None:
        rows: list[dict[str, Any]] = []
        for seed in range(1, 7):
            for m, v in (("full", 5.0), ("static", 9.0), ("threshold", 9.0)):
                rows.append({"episode_id": f"B2-{m}-{seed}", "method": m, "workload": "w",
                             "seed": seed, "m2_dt_s": v})
        res = audit.b_test(rows, "m2_dt_s", "B2")
        self.assertEqual(sorted(res), ["static", "threshold"])
        self.assertEqual(audit.b_test(rows, "m2_dt_s", "B"), {})


if __name__ == "__main__":
    unittest.main()
