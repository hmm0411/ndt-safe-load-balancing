#!/usr/bin/env python3
"""Checks of POST /ctl/decisions (A4) without a running episode. Read-only for the real data: everything is written
in a temporary folder. Usage:  python3 tools/test_ctl_decisions.py <repo with src/experiments/final_evaluation/replay.py>
Cases: 1 a record still being written is skipped; 2 a rewritten record comes back (mtime filter), an old one does not;
3 records of another episode are left out; 4 two records with the same time both come back, one per decision id;
5 no running episode answers 409. Also B3: override refused with 403 in demo mode, safe mode not refused by it."""

import json
import os
import shutil
import sys
import tempfile
import time
from pathlib import Path

_here = (
    Path(__file__).resolve().parent
)  # the folder holding ctl.py: ~/dash-dev or scripts/dashboard
HERE = next((d for d in (_here, *_here.parents) if (d / "ctl.py").exists()), _here.parent)
SRC_REPO = Path(sys.argv[1]).expanduser().resolve()
tmp = Path(tempfile.mkdtemp(prefix="ctl-dec-"))
repo = tmp / "repo"
(repo / "src/experiments/final_evaluation").mkdir(parents=True)
shutil.copy(
    SRC_REPO / "src/experiments/final_evaluation/replay.py",
    repo / "src/experiments/final_evaluation/replay.py",
)
os.environ.update(
    NDT_LIVE_REPO=str(repo), NDT_LIVE_OUT=str(tmp / "out"), NDT_LIVE_TOKEN=str(tmp / "tok")
)
sys.path.insert(0, str(HERE))
import ctl  # noqa: E402

runs = repo / "data/decision_runs"
EID, T0 = "pilot-full-hot-switch-s1", time.time() - 60
st = {"state": "running", "episode_id": EID, "started": T0}


def iso(t):
    return time.strftime("%Y-%m-%dT%H:%M:%S", time.gmtime(t)) + f".{int((t % 1) * 1000):03d}+00:00"


def rec(did, t, scen=EID, status="NO_RISK", **kw):
    d = runs / did
    d.mkdir(parents=True, exist_ok=True)
    r = {
        "decision_id": did,
        "scenario": scen,
        "decided_at": iso(t),
        "mode": "execute",
        "status": status,
        "twin_state": {"snapshot_id": f"snap-{did}"},
        "funnel": {},
        "candidates": [],
        **kw,
    }
    (d / "record.json").write_text(json.dumps(r))
    return d / "record.json"


ok = True


def check(name, cond, info=""):
    global ok
    ok &= bool(cond)
    print(("PASS " if cond else "FAIL ") + name + (f"  ({info})" if info and not cond else ""))


rec("dec-a", T0 + 10)
rec("dec-b", T0 + 11, scen="pilot-other-s2")  # another episode
rec("dec-c", T0 + 12)
rec("dec-d", T0 + 12)  # same time, two decisions
(runs / "dec-e").mkdir()
(runs / "dec-e/record.json").write_text('{"decision_id": "dec-e", "scen')  # half written
rec("dec-old", T0 - 3600)  # an older run with the same id

code, o = ctl.decisions({"since": 0}, root=runs, st=st)
ids = [d["id"] for d in o.get("decisions", [])]
check(
    "1 half-written record skipped, no error", code == 200 and "dec-e" not in ids, f"{code} {ids}"
)
check("3 other episode left out", "dec-b" not in ids, ids)
check(
    "4 same time: both decisions, once each",
    ids.count("dec-c") == 1 and ids.count("dec-d") == 1,
    ids,
)
check("older run with the same id left out", "dec-old" not in ids, ids)
check(
    "t is epoch seconds (page subtracts t0)",
    abs(o["decisions"][0]["t"] - (T0 + 10)) < 0.01,
    o["decisions"][0]["t"],
)

since = o["now"]
time.sleep(1.1)
p = rec(
    "dec-c", T0 + 12, status="COMMITTED", actual_post={"u_dst": 0.6}
)  # rewritten with the outcome
code, o2 = ctl.decisions({"since": since}, root=runs, st=st)
ids2 = [d["id"] for d in o2["decisions"]]
check(
    "2 rewritten record comes back, unchanged ones do not",
    ids2 == ["dec-c"] and o2["decisions"][0]["status"] == "COMMITTED",
    ids2,
)

code, o3 = ctl.decisions({}, root=runs, st={"state": "finished"})
check("5 episode ended: 409", code == 409, code)
code, _ = ctl.decisions({"since": "x"}, root=runs, st=st)
check("bad since: 400", code == 400, code)

# B3: override refused in demo mode before anything is sent; safe mode is not refused by this rule
ctl._need_running = lambda: None
ctl._manual_log = lambda ev: None
os.environ["NDT_DEMO_NO_OVERRIDE"] = "1"
code, o4 = ctl.migrate({"switch_id": "s1", "target_controller": "c2", "mode": "override"})
check("B3 override in demo mode: 403", code == 403 and "demo" in o4.get("error", ""), (code, o4))
ctl._gate = lambda sw, tg: (None, None, {"error": "gate not reachable in this test"})
code, o5 = ctl.migrate({"switch_id": "s1", "target_controller": "c2", "mode": "safe"})
check(
    "B3 safe mode still goes to the Safety Gate",
    code == 409 and "gate" in o5.get("error", ""),
    (code, o5),
)
code, o6 = ctl._handle("GET", "/ctl/options", {"X-NDT-Token": ctl.token()}, {})
check("B3 /ctl/options reports demo mode", code == 200 and o6.get("demo_no_override") is True, o6)
code, _ = ctl._handle("POST", "/ctl/decisions", {}, {})
check("token required for /ctl/decisions", code == 403, code)
check("A5 methods offered", {"full_rk3", "full_cv2"} <= set(ctl.OPT["method"]), ctl.OPT["method"])

shutil.rmtree(tmp)
print("ALL PASS" if ok else "SOME FAILED")
sys.exit(0 if ok else 1)
