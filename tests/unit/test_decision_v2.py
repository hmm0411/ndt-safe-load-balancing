"""v2 methods (06/12): state-aware cooldown, Gate-no-risk, Recovery Gate v2 config."""
from __future__ import annotations

import dataclasses
import unittest
from datetime import timedelta
from typing import Any

import yaml

from decision_testdata import NOW, make_twin
from src.orchestrator.transaction_manager import TransactionManager
from src.twin.decision.methods import CONFIG_PATH, load_method, parse_methods
from test_decision_plan import Executor, make
from test_decision_service import forecast


def finished(seconds_ago: float) -> TransactionManager:
    manager = TransactionManager()
    tx = manager.create("s9", "c1", "c2")
    manager.finish(tx)
    tx.finished_at = NOW - timedelta(seconds=seconds_ago)
    return manager


def snap(twin: Any, i: int, valid: bool = True) -> dict[str, Any]:
    quality = dataclasses.replace(twin.quality, valid=valid)
    return dataclasses.replace(twin, snapshot_id=f"post-{i}", quality=quality,
                               created_at=NOW + timedelta(seconds=i)).to_dict()


def bump(store: Any, body: dict[str, Any], snapshot_id: str) -> None:
    """A new pinned snapshot (and its forecast), so the next decision is not a replay."""
    store.twin = dataclasses.replace(store.twin, snapshot_id=snapshot_id)
    body["snapshot_id"] = snapshot_id


class V2ConfigTest(unittest.TestCase):
    def test_v2_methods_change_one_part_of_full(self) -> None:
        methods = parse_methods(yaml.safe_load(CONFIG_PATH.read_text(encoding="utf-8")))
        full = methods["full"].to_dict()
        parts = {"full_rk3": {"recovery_streak"}, "full_rk5": {"recovery_streak"},
                 "full_rk10": {"recovery_streak"}, "full_no_dst_risk": {"destination_risk"},
                 "full_cv2": {"cooldown_mode", "post_valid_snapshots",
                              "switch_cooldown_seconds"}}
        for name, fields in parts.items():
            diff = {k for k, v in methods[name].to_dict().items() if full[k] != v} - {"name"}
            self.assertEqual(diff, fields, name)
        self.assertEqual([methods[f"full_rk{k}"].recovery_streak for k in (3, 5, 10)],
                         [3, 5, 10])
        self.assertEqual((methods["full_cv2"].post_valid_snapshots,
                          methods["full_cv2"].switch_cooldown_seconds), (5, 60.0))

    def test_full_v2_is_exactly_rk3_plus_cv2(self) -> None:
        """Plan VC (09/12): the combination changes the union of the two parts, same values."""
        methods = parse_methods(yaml.safe_load(CONFIG_PATH.read_text(encoding="utf-8")))
        full, v2m = methods["full"].to_dict(), methods["full_v2"].to_dict()
        diff = {k for k, v in v2m.items() if full[k] != v} - {"name"}
        self.assertEqual(diff, {"recovery_streak", "cooldown_mode", "post_valid_snapshots",
                                "switch_cooldown_seconds"})
        for part in ("full_rk3", "full_cv2"):
            other = methods[part].to_dict()
            for k in {k for k, v in other.items() if full[k] != v} - {"name"}:
                self.assertEqual(v2m[k], other[k], (part, k))

    def test_invalid_v2_specs(self) -> None:
        data = yaml.safe_load(CONFIG_PATH.read_text(encoding="utf-8"))
        for extra in ({"recovery_streak": 0}, {"recovery_streak": True},
                      {"cooldown_mode": "state"},                       # no thresholds
                      {"post_valid_snapshots": 5},                      # needs state mode
                      {"cooldown_mode": "state", "post_valid_snapshots": 5,
                       "switch_cooldown_seconds": 60, "cooldown_seconds": 0},
                      {"cooldown_mode": "sometimes"}):
            bad = dict(data, methods={**data["methods"], "x": {**data["methods"]["full"],
                                                               **extra}})
            with self.assertRaises(ValueError, msg=str(extra)):
                parse_methods(bad)


class StateCooldownTest(unittest.TestCase):
    def test_waits_for_valid_post_snapshots_not_for_37_s(self) -> None:
        manager = finished(5.0)
        self.assertEqual(make(transactions=manager)[0].plan()["status"], "DEFERRED")  # v1
        body = forecast()
        service, store = make(transactions=manager, fc=body, method=load_method("full_cv2"))
        self.assertEqual(service.policy.cooldown_seconds.value, 0.0)
        first = service.plan()
        self.assertEqual((first["status"], first["detail"]),
                         ("DEFERRED", "post-state 0/5 valid snapshots"))
        service.on_twin_state(snap(store.twin, 1, valid=False))   # an invalid one: no count
        for i in range(2, 6):
            service.on_twin_state(snap(store.twin, i))
        bump(store, body, "snap-2")
        self.assertEqual(service.plan()["detail"], "post-state 4/5 valid snapshots")
        service.on_twin_state(snap(store.twin, 6))
        bump(store, body, "snap-3")
        self.assertEqual(service.plan()["status"], "SELECTED")
        # a newer transaction starts the count again
        tx = manager.create("s8", "c1", "c2")
        manager.finish(tx)
        tx.finished_at = NOW + timedelta(seconds=7)
        bump(store, body, "snap-4")
        self.assertEqual(service.plan()["detail"], "post-state 0/5 valid snapshots")

    def test_a_moved_switch_cools_down_and_interrupted_windows_give_no_feedback(self) -> None:
        body = forecast()
        service, store = make(Executor(), fc=body, method=load_method("full_cv2"))
        first = service.execute()
        self.assertEqual(first["status"], "COMMITTED")
        moved = first["selected"]["switch_id"]
        bump(store, body, "snap-2")
        second = service.execute()           # no transaction in the manager: ready at once
        self.assertEqual(second["status"], "COMMITTED")
        self.assertNotEqual(second["selected"]["switch_id"], moved)
        cooled = [e for e in second["candidates"] if e["candidate"]["switch_id"] == moved]
        self.assertTrue(cooled and all("COOLDOWN_ACTIVE" in e["precheck"]["reasons"]
                                       for e in cooled))
        for i in range(5, 8):
            service.on_twin_state(snap(store.twin, i))
        one: Any = service._cache[first["decision_id"]]
        two: Any = service._cache[second["decision_id"]]
        self.assertTrue(one["actual_post"]["confounded"])
        self.assertNotIn("margin_feedback", one)
        self.assertNotIn("confounded", two["actual_post"])
        self.assertEqual(two["margin_feedback"]["margin"]["updates"], 1)

    def test_v1_full_keeps_its_feedback_when_windows_overlap(self) -> None:
        body = forecast()
        service, store = make(Executor(), fc=body, method=load_method("full_no_cooldown"))
        first = service.execute()
        bump(store, body, "snap-2")
        service.execute()
        for i in range(5, 8):
            service.on_twin_state(snap(store.twin, i))
        self.assertIn("margin_feedback", service._cache[first["decision_id"]])


class GateNoRiskTest(unittest.TestCase):
    def test_destination_at_risk_is_not_checked(self) -> None:
        fc = forecast(c2=True)                  # c2 is the only destination and at risk
        full = make(fc=fc, method=load_method("full"))[0].plan()
        self.assertEqual(full["funnel"]["safe"], 0)
        free, _ = make(Executor(), fc=fc, method=load_method("full_no_dst_risk"))
        self.assertFalse(free.policy.reject_if_destination_at_risk)
        out = free.execute()
        self.assertEqual(out["status"], "COMMITTED")
        self.assertEqual(out["revalidation"]["reasons"], [])
        skipped = out["candidates"][0]["safety"]["skipped_checks"]
        self.assertIn(["destination_not_at_risk", "NOT_CONFIGURED"], skipped)


class RecoveryMethodTest(unittest.TestCase):
    def test_hard_gate_still_blocks_an_invalid_twin(self) -> None:
        out = make(twin=make_twin(valid=False), method=load_method("full_rk3"))[0].plan()
        self.assertEqual(out["status"], "INVALID_SNAPSHOT")


if __name__ == "__main__":
    unittest.main()
