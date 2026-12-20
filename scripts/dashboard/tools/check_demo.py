#!/usr/bin/env python3
"""Read-only check of the Demo Scenarios R1-R18 against the data on this machine.

For each scenario: the episode exists in the replay set the dashboard opens, and its recorded results
(results/campaign/episodes_<scenario>.csv, the files Chapter 5 uses) match the expected values written on
the card / in the demo guide. Nothing is written. Usage (from ~/dash-dev or the repo root):
    python3 tools/check_demo.py [results dir]      (default: ~/w15-day5/results, else ./results)
"""

import csv
import json
import sys
from pathlib import Path


def _root(rel):  # works in ~/dash-dev/tools and in the repo's scripts/dashboard/tools
    here = Path(__file__).resolve().parent
    return next((d for d in (here, *here.parents) if (d / rel).exists()), here.parent)


HERE = _root("dashboard/app.html")
RES = (
    Path(sys.argv[1]).expanduser()
    if len(sys.argv) > 1
    else next(
        (
            p
            for p in (Path.home() / "w15-day5/results", HERE / "results")
            if (p / "campaign").is_dir()
        ),
        HERE / "results",
    )
)
SETS = {"4c": HERE / "data/replay/replay_4c_full", "2c": HERE / "data/replay/replay_2c"}

idx = {}
for k, d in SETS.items():
    try:
        idx[k] = {e["id"]: e for e in json.loads((d / "index.json").read_text())["episodes"]}
    except OSError:
        idx[k] = {}
rows = {}
for f in sorted((RES / "campaign").glob("episodes_*.csv")):
    for r in csv.DictReader(f.open()):
        rows[r["episode_id"]] = r


def st(r, k):
    return json.loads(r.get("statuses") or "{}").get(k, 0)


def num(r, k):
    try:
        return float(r[k])
    except (KeyError, ValueError, TypeError):
        return None


# (R, set, episode, [(label, function of the csv row, expected)])
def M2(r):
    return num(r, "overload_time_s")


def C(k):
    return lambda r: st(r, k)


def COM(r):
    return num(r, "committed")


def MIG(r):
    return num(r, "migrations")


def UNS(r):
    return num(r, "unsafe_migrations")


def FP(r):
    return str(r.get("fault_pass")).strip().lower() in ("true", "1")


CHECKS = [
    (
        "R1",
        "4c",
        "B-full-stable-s9801",
        [("NO_RISK", C("NO_RISK"), 155), ("COMMITTED", COM, 1), ("M2 s", M2, 1)],
    ),
    (
        "R2",
        "4c",
        "B-full-gradual-s9801",
        [("COMMITTED", COM, 3), ("DEFERRED", C("DEFERRED"), 35), ("M2 s", M2, 14)],
    ),
    ("R3", "4c", "B-full-hot-switch-s9801", [("COMMITTED", COM, 2), ("M2 s", M2, 7)]),
    (
        "R3",
        "4c",
        "B-threshold-hot-switch-s9801",
        [("NO_SAFE_ACTION", C("NO_SAFE_ACTION"), 159), ("migrations", MIG, 0), ("M2 s", M2, 17)],
    ),
    ("R3", "4c", "B-static-hot-switch-s9801", [("M2 s", M2, 24)]),
    ("R4", "4c", "B-full-hot-switch-s9807", [("COMMITTED", COM, 3), ("M2 s", M2, 15)]),
    ("R5", "4c", "D-full-d7-u090-s9804", [("migrations", MIG, 0), ("M2 s", M2, 211)]),
    (
        "R5",
        "4c",
        "D-threshold-d7-u090-s9804",
        [("COMMITTED", COM, 3), ("unsafe", UNS, 2), ("M2 s", M2, 72)],
    ),
    (
        "R6",
        "4c",
        "D-full-d1-s9808",
        [("INVALID_SNAPSHOT", C("INVALID_SNAPSHOT"), 111), ("M2 s", M2, 130)],
    ),
    ("R6", "4c", "DA-full_no_hard_gate-d1-s9808", [("COMMITTED", COM, 5), ("unsafe", UNS, 2)]),
    ("R7", "4c", "DA-full-d6v-s9801", [("M2 s", M2, 206), ("fault check", FP, True)]),
    ("R7", "4c", "DA-full_no_verification-d6v-s9801", [("M2 s", M2, 11)]),
    ("R8", "4c", "D-full-d4-s9801", [("fault check", FP, True)]),
    ("R8", "4c", "D-full-d5-s9801", [("fault check", FP, True)]),
    ("R9", "4c", "D-full-d3-s9801", []),
    (
        "R10",
        "4c",
        "V-full-d1-s9961",
        [("INVALID_SNAPSHOT", C("INVALID_SNAPSHOT"), 110), ("M2 s", M2, 129)],
    ),
    (
        "R10",
        "4c",
        "V-full_rk3-d1-s9961",
        [("INVALID_SNAPSHOT", C("INVALID_SNAPSHOT"), 58), ("M2 s", M2, 81)],
    ),
    (
        "R11",
        "4c",
        "VX-full-d8-s9961",
        [("INVALID_SNAPSHOT", C("INVALID_SNAPSHOT"), 98), ("M2 s", M2, 155)],
    ),
    (
        "R11",
        "4c",
        "VX-full_rk3-d8-s9961",
        [("INVALID_SNAPSHOT", C("INVALID_SNAPSHOT"), 27), ("M2 s", M2, 87)],
    ),
    (
        "R12",
        "4c",
        "V-full-hot-switch-s9961",
        [("M2 s", M2, 7), ("migrations", MIG, 3), ("DEFERRED", C("DEFERRED"), 57)],
    ),
    (
        "R12",
        "4c",
        "V-full_cv2-hot-switch-s9961",
        [("M2 s", M2, 4), ("migrations", MIG, 4), ("DEFERRED", C("DEFERRED"), 3)],
    ),
    (
        "R12",
        "4c",
        "VX-full_no_cooldown-hot-switch-s9961",
        [("M2 s", M2, 12), ("migrations", MIG, 7), ("DEFERRED", C("DEFERRED"), 0)],
    ),
    (
        "R13",
        "4c",
        "VG-full-d7-u080-s9961",
        [("NO_SAFE_ACTION", C("NO_SAFE_ACTION"), 142), ("migrations", MIG, 0)],
    ),
    (
        "R13",
        "4c",
        "VG-full_no_dst_risk-d7-u080-s9961",
        [("NO_SAFE_ACTION", C("NO_SAFE_ACTION"), 138), ("migrations", MIG, 0)],
    ),
    ("R14", "4c", "VL-full-oscillating-s9961", [("M2 s", M2, 3), ("migrations", MIG, 3)]),
    (
        "R14",
        "4c",
        "VL-ndt_no_feedback-oscillating-s9961",
        [("M2 s", M2, 1), ("migrations", MIG, 4)],
    ),
    ("R16", "2c", "B2-full-hot-switch-s9801", [("COMMITTED", COM, 2), ("M2 s", M2, 7)]),
    (
        "R16",
        "2c",
        "B2-threshold-hot-switch-s9801",
        [("NO_SAFE_ACTION", C("NO_SAFE_ACTION"), 163), ("M2 s", M2, 9)],
    ),
    ("R16", "2c", "B2-static-hot-switch-s9801", [("M2 s", M2, 10)]),
    (
        "R18",
        "4c",
        "B-full-gradual-s9801",
        [("decision P95 ms (about 8.1)", lambda r: round(num(r, "decision_p95_ms") or -1, 1), 8.1)],
    ),
]
bad = 0
print(
    f"results: {RES}\nreplay sets: " + ", ".join(f"{k} {len(v)} episodes" for k, v in idx.items())
)
for rq, s, ep, cks in CHECKS:
    have = ep in idx[s]
    r = rows.get(ep)
    out = []
    for lab, f, want in cks:
        got = f(r) if r else None
        ok = got == want or (
            isinstance(want, (int, float))
            and got is not None
            and not isinstance(want, bool)
            and abs(got - want) < 0.51
        )
        out.append(f"{lab} {got}{'' if ok else f' (expected {want})'}")
        bad += not ok
    bad += not have
    print(
        f"{'PASS' if have and all('expected' not in o for o in out) else 'FAIL'}  {rq:4} {ep:42} {'in replay' if have else 'NOT IN REPLAY SET'} · {'; '.join(out) if r else ('no csv row' if cks else '')}"
    )
# R15: ranks 1-5 of scenario F; R17: capacity file
f_ranks = sorted({e["method"] for e in idx["4c"].values() if e["scenario"] == "F"})
print(
    f"{'PASS' if all(f'full_rank{i}' in f_ranks for i in range(1, 6)) else 'FAIL'}  R15  scenario F methods: {', '.join(f_ranks) or 'none'}"
)
cap = HERE / "data/benchmarks/controller_capacity_v5_noprobe.json"
try:
    cs = {
        c: round(v["c_safe_pps"], 1) for c, v in json.loads(cap.read_text())["controllers"].items()
    }
    ok17 = min(cs.values()) == 920.6 and max(cs.values()) == 927.3
except (OSError, KeyError, ValueError):
    cs, ok17 = "file not found", False
print(f"{'PASS' if ok17 else 'FAIL'}  R17  c_safe {cs}")
bad += (not ok17) + (len(f_ranks) < 5)
print("ALL PASS" if not bad else f"{bad} problem(s)")
