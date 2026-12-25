"""One-fault-at-a-time guard of the LIVE control service (scripts/dashboard/ctl.py)."""

from __future__ import annotations

import importlib.util
import unittest
from pathlib import Path
from types import ModuleType
from unittest import mock

_PATH = Path(__file__).resolve().parents[2] / "scripts" / "dashboard" / "ctl.py"


def _load() -> ModuleType:
    spec = importlib.util.spec_from_file_location("ndt_dashboard_ctl", _PATH)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class ProcGuardTest(unittest.TestCase):
    def setUp(self) -> None:
        self.ctl = _load()

    def test_twin_valid_reads_quality(self) -> None:
        with mock.patch.object(self.ctl, "_get", return_value={"quality": {"valid": False}}):
            self.assertIs(self.ctl.twin_valid(), False)
        with mock.patch.object(self.ctl, "_get", return_value={"quality": {"valid": True}}):
            self.assertIs(self.ctl.twin_valid(), True)
        with mock.patch.object(self.ctl, "_get", side_effect=OSError("down")):
            self.assertIsNone(self.ctl.twin_valid())
        with mock.patch.object(self.ctl, "_get", return_value={"status": "NOT_READY"}):
            self.assertIsNone(self.ctl.twin_valid())

    def test_freeze_and_kill_refused_while_invalid(self) -> None:
        with mock.patch.object(self.ctl, "_need_running", return_value=None), mock.patch.object(
            self.ctl, "twin_valid", return_value=False
        ):
            for action in ("freeze", "kill"):
                code, body = self.ctl.proc_signal({"controller": "c2", "action": action})
                self.assertEqual(code, 409)
                self.assertIn("not VALID", body["error"])

    def test_resume_not_blocked_by_guard(self) -> None:
        with mock.patch.object(self.ctl, "_need_running", return_value=None), mock.patch.object(
            self.ctl, "twin_valid", return_value=False
        ), mock.patch.object(self.ctl, "_listeners", return_value={}):
            code, body = self.ctl.proc_signal({"controller": "c2", "action": "resume"})
        self.assertEqual(code, 409)
        self.assertIn("nothing listens", body["error"])


if __name__ == "__main__":
    unittest.main()
