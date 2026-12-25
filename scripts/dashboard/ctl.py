# LIVE control: starts/stops ONE campaign episode in ~/ndt-live (never the old data). Token + confirm needed.
import json
import os
import re
import secrets
import signal
import socket
import subprocess
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path

H = Path.home()
REPO = Path(os.environ.get("NDT_LIVE_REPO", H / "ndt-live"))
OUT = Path(os.environ.get("NDT_LIVE_OUT", H / "ndt-live-out"))
PY = os.environ.get("NDT_LIVE_PY", str(H / "ndt-venv/bin/python3"))
TOKEN_FILE = Path(os.environ.get("NDT_LIVE_TOKEN", H / ".ndt-live-token"))
PORTS = [6653, 6654, 6655, 6656, 8081, 8082, 8083, 8084, 9000]
CFG = {
    "2C20S": "configs/experiments/campaign_2c_v1.yaml",
    "4C40S": "configs/experiments/campaign_4c_v1.yaml",
}
FAULTS = [
    "d1",
    "d2",
    "d3",
    "d4",
    "d5",
    "d6",
    "d6v",
    "d7-u050",
    "d7-u060",
    "d7-u070",
    "d7-u080",
    "d7-u090",
]  # protocol 4.D, 4C40S only; d7 = no fault, c2-c4 held at the level
OPT = {
    "topology": list(CFG),
    "workload": ["stable", "gradual", "burst", "oscillating", "hot_switch"] + FAULTS,
    "method": [
        "static",
        "threshold",
        "forecast_only",
        "ndt_no_feedback",
        "full",
        "full_rk3",
        "full_cv2",
    ],
}  # full_rk3 / full_cv2 added 20/12 (A5)
ORCH = "http://127.0.0.1:9000"
CPORT = {
    "c1": 8081,
    "c2": 8082,
    "c3": 8083,
    "c4": 8084,
}  # controller REST ports (= runner CONTROLLER_PORTS)
proc = [None]


def token():
    if not TOKEN_FILE.exists():
        TOKEN_FILE.write_text(secrets.token_urlsafe(24) + "\n")
        TOKEN_FILE.chmod(0o600)
    return TOKEN_FILE.read_text().strip()


def alive(pid):
    try:
        os.kill(pid, 0)
        return True
    except OSError:
        return False


# busy_ports(): defined at the end of this file (NDT-FIX-1412, reads /proc).


def state_file():
    return OUT / "live_state.json"


def status():
    st = json.loads(state_file().read_text()) if state_file().exists() else {}
    if proc[0] is not None and proc[0].poll() is not None:
        st["returncode"] = proc[0].returncode
    run = bool(st.get("pid")) and (proc[0].poll() is None if proc[0] else alive(st["pid"]))
    st["state"] = "running" if run else ("idle" if not st else "finished")
    if run:
        st["elapsed_s"] = round(time.time() - st["started"], 1)
    else:
        _reap_restarts()
    st["restarts"] = {c: dict(v) for c, v in RESTART.items()}
    lg = Path(st["log"]) if st.get("log") else None
    st["log_tail"] = (
        lg.read_bytes()[-3500:].decode("utf-8", "replace").splitlines()[-25:]
        if lg and lg.exists()
        else []
    )
    st["busy_ports"] = busy_ports()
    st["controllers"] = controllers() if run else {}
    return st


def start(b):
    for k in OPT:
        if b.get(k) not in OPT[k]:
            return 400, {"error": f"{k} must be one of {OPT[k]}"}
    if b["workload"] in FAULTS and b["topology"] != "4C40S":
        return 400, {
            "error": "fault workloads d1..d6v run on 4C40S only (protocol 4.D); on 2C20S use Freeze/Kill"
        }
    seed, dur = b.get("seed"), b.get("duration")
    if not (
        isinstance(seed, int)
        and 0 <= seed <= 99999
        and isinstance(dur, (int, float))
        and 60 <= dur <= 600
    ):
        return 400, {"error": "seed: integer 0..99999; duration: 60..600 s"}
    if status()["state"] == "running":
        return 409, {"error": "an episode is already running"}
    if busy_ports():
        return 409, {"error": f"ports in use: {busy_ports()} (stop the other stack first)"}
    eid = f"pilot-{b['method']}-{b['workload'].replace('_', '-')}-s{seed}"
    if (OUT / eid).exists() or any((REPO / "data").rglob(f"*{eid}*")):
        return 409, {
            "error": f"{eid} already exists in the LIVE folder; use another seed (old data is never overwritten)"
        }
    (OUT / "logs").mkdir(
        parents=True, exist_ok=True
    )  # NOT OUT/eid: the runner refuses an existing episode folder
    log = OUT / "logs" / f"{eid}.log"
    cmd = [
        PY,
        "scripts/experiments/run_campaign_episode.py",
        "--config",
        CFG[b["topology"]],
        "--pilot",
        b["method"],
        b["workload"],
        str(seed),
        "--duration",
        str(dur),
        "--out-root",
        str(OUT),
    ]
    env = dict(os.environ, PYTHONPATH=str(REPO))
    proc[0] = subprocess.Popen(
        cmd,
        cwd=REPO,
        env=env,
        stdout=open(log, "wb"),
        stderr=subprocess.STDOUT,
        stdin=subprocess.DEVNULL,
        start_new_session=True,
        preexec_fn=lambda: signal.signal(signal.SIGINT, signal.SIG_DFL),
    )
    st = {
        "episode_id": eid,
        "pid": proc[0].pid,
        "started": time.time(),
        "duration_s": dur,
        "topology": b["topology"],
        "log": str(log),
        "cmd": " ".join(cmd),
    }
    state_file().write_text(json.dumps(st))
    return 200, status()


def stop():
    st = status()
    if st["state"] != "running":
        return 409, {"error": "nothing is running"}
    os.kill(st["pid"], signal.SIGINT)
    return 200, {"ok": True, "note": "SIGINT sent; the runner stops everything and cleans up"}


def _listeners():
    # {port: pid} of listening TCP sockets, read from /proc (no ss/lsof needed)
    inodes = {}
    for f in ("/proc/net/tcp", "/proc/net/tcp6"):
        try:
            lines = Path(f).read_text().splitlines()[1:]
        except OSError:
            continue
        for ln in lines:
            c = ln.split()
            if c[3] == "0A":
                inodes[c[9]] = int(c[1].rsplit(":", 1)[1], 16)
    out = {}
    for d in Path("/proc").iterdir():
        if not d.name.isdigit():
            continue
        try:
            for fd in (d / "fd").iterdir():
                t = os.readlink(fd)
                if t.startswith("socket:[") and t[8:-1] in inodes:
                    out[inodes[t[8:-1]]] = int(d.name)
        except OSError:
            continue
    return out


def _pstate(pid):
    try:
        return Path(f"/proc/{pid}/stat").read_text().rsplit(")", 1)[1].split()[0]
    except OSError:
        return "?"


def controllers():
    ls = _listeners()
    out = {}
    for c, port in CPORT.items():
        pid = ls.get(port)
        out[c] = {
            "port": port,
            "pid": pid,
            "state": "down" if pid is None else ("stopped" if _pstate(pid) == "T" else "running"),
        }
    return out


def _manual_log(ev):
    st = status()
    if st.get("episode_id"):
        with open(OUT / "logs" / f"{st['episode_id']}.manual.jsonl", "a") as f:
            f.write(json.dumps(dict(ev, t=time.time())) + "\n")


def _need_running():
    return None if status()["state"] == "running" else (409, {"error": "no episode is running"})


def _orch(path, payload):
    rq = urllib.request.Request(
        ORCH + path,
        data=json.dumps(payload).encode(),
        headers={"content-type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(rq, timeout=30) as r:
            return r.status, json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e:
        try:
            d = json.loads(e.read())
        except Exception:
            d = {}
        return e.code, {
            "error": str(d.get("detail", d) if isinstance(d, dict) else d) or f"HTTP {e.code}"
        }
    except Exception as e:
        return 502, {"error": f"orchestrator not reachable: {e}"}


def _gate(sw, tg):
    # the backend's own Safety Gate (decision/evaluate), never re-implemented here; returns (entry, snapshot_id, error)
    code, ev = _orch("/api/v1/twin/decision/evaluate", {})
    if code != 200 or ev.get("status") != "OK":
        return (
            None,
            None,
            {
                "error": f"Safety Gate not available: {ev.get('status') or ev.get('error')} {ev.get('reason') or ''}".strip()
            },
        )
    for e in ev.get("candidates") or []:
        v = [str(x) for x in (e.get("candidate") or {}).values()]
        if sw in v and tg in v:
            return e, ev.get("snapshot_id"), None
    return (
        None,
        ev.get("snapshot_id"),
        {
            "error": f"{sw} -> {tg} is not a candidate of the backend (dropped or not generated): refused"
        },
    )


def migrate(b):
    if _need_running():
        return _need_running()
    sw, tg, mode = b.get("switch_id"), b.get("target_controller"), b.get("mode", "safe")
    if not (isinstance(sw, str) and re.fullmatch(r"s\d{1,3}", sw) and tg in CPORT):
        return 400, {"error": "switch_id sN and target_controller cN required"}
    if mode not in ("safe", "override"):
        return 400, {"error": "mode: 'safe' or 'override'"}
    if (
        mode == "override" and demo_no_override()
    ):  # B3: demo mode, set NDT_DEMO_NO_OVERRIDE=1 when starting serve_live.py
        try:
            _manual_log(
                {
                    "action": "migrate",
                    "mode": mode,
                    "switch_id": sw,
                    "target": tg,
                    "refused": "demo_mode",
                    "result": "override disabled",
                }
            )
        except OSError:
            pass
        return 403, {"error": "override is disabled in demo mode (NDT_DEMO_NO_OVERRIDE=1)"}
    gate = None
    if (
        mode == "safe"
    ):  # gate, then the same check again right before the move (the network may have changed meanwhile)
        for step in ("gate", "revalidation"):
            e, sid, err = _gate(sw, tg)
            if err is None and not e.get("safe"):
                err = {
                    "error": f"Safety Gate rejected {sw} -> {tg} at {step}: {json.dumps(e.get('safety'))[:300]}"
                }
            if err:
                _manual_log(
                    {
                        "action": "migrate",
                        "mode": mode,
                        "switch_id": sw,
                        "target": tg,
                        "refused": step,
                        "result": err["error"],
                    }
                )
                return 409, err
        gate = {"safe": True, "snapshot_id": sid}
    code, r = _orch(
        "/api/v1/migrations", {"switch_id": sw, "target_controller": tg, "simulate_failure": "none"}
    )
    _manual_log(
        {
            "action": "migrate",
            "mode": mode,
            "gate": gate,
            "switch_id": sw,
            "target": tg,
            "http": code,
            "result": r.get("status") or r.get("error"),
        }
    )
    return code, (dict(r, mode=mode, gate=gate) if code == 200 and isinstance(r, dict) else r)


def pause(b):
    if _need_running():
        return _need_running()
    if not isinstance(b.get("paused"), bool):
        return 400, {"error": "paused: true|false"}
    code, r = _orch("/api/v1/twin/decision/kill-switch", {"enabled": not b["paused"]})
    _manual_log({"action": "pause" if b["paused"] else "unpause", "http": code})
    return code, r


# ---- Restart of a killed controller (added 13/12) ----
# The runner starts c1..c4 with ./scripts/start_cN.sh; after a Kill the same script is started again here.
# A new OpenFlow connection is EQUAL, so once every switch has reconnected the roles are set from the
# orchestrator's ownership (owner MASTER, the others SLAVE) with a generation_id newer than the orchestrator's.
# The restarted process belongs to this service, not to the runner, so it is killed here when the episode ends.
RESTART = {}  # controller -> {'state', 'detail', 'pid', 'started', 'log'}
RPROC = {}  # controller -> Popen of the restarted start script
OFPORT = {"c1": 6653, "c2": 6654, "c3": 6655, "c4": 6656}


def _get(url, timeout=3.0):
    with urllib.request.urlopen(url, timeout=timeout) as r:
        return json.loads(r.read() or b"{}")


def _post(url, payload, timeout=5.0):
    rq = urllib.request.Request(
        url,
        data=json.dumps(payload).encode(),
        headers={"content-type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(rq, timeout=timeout) as r:
        return json.loads(r.read() or b"{}")


def _wait(pred, timeout, step=0.5):
    end = time.monotonic() + timeout
    while time.monotonic() < end:
        try:
            if pred():
                return True
        except Exception:
            pass
        time.sleep(step)
    return False


def _port_up(port):
    with socket.socket() as k:
        return k.connect_ex(("127.0.0.1", port)) == 0


def _reap_restarts():
    for c, p in list(RPROC.items()):
        if p.poll() is None:
            try:
                os.killpg(p.pid, signal.SIGKILL)
            except OSError:
                pass
            _wait(lambda: not _port_up(CPORT[c]), 5)
        RPROC.pop(c, None)
        if c in RESTART and RESTART[c].get("state") not in ("done", "error"):
            RESTART[c].update(state="error", detail="episode ended during the restart")


def _restart_job(c, eid):
    info, rest = RESTART[c], f"http://127.0.0.1:{CPORT[c]}"
    try:
        log = OUT / "logs" / f"{eid}.{c}.restart.log"
        p = subprocess.Popen(
            [f"./scripts/start_{c}.sh"],
            cwd=REPO,
            env=dict(os.environ),
            stdout=open(log, "ab"),
            stderr=subprocess.STDOUT,
            stdin=subprocess.DEVNULL,
            start_new_session=True,
        )
        RPROC[c] = p
        info.update(state="starting", detail="waiting for the REST port", pid=p.pid, log=str(log))
        if not _wait(lambda: _port_up(CPORT[c]), 40):
            raise RuntimeError(f"REST port {CPORT[c]} did not open in 40 s (see {log.name})")
        own = _get(ORCH + "/api/v1/state").get("ownership") or {}
        info.update(
            state="reconnecting", detail=f"waiting for {len(own)} switches to connect to {c}"
        )
        dp = {}

        def connected():
            sw = _get(rest + "/api/v1/state").get("switches") or []
            dp.clear()
            dp.update({str(x["switch_id"]): int(x["dpid"]) for x in sw if x.get("connected")})
            return set(own) <= set(dp)

        if not _wait(connected, 60, 1.0):
            raise RuntimeError(f"only {len(dp)}/{len(own)} switches reconnected to {c} in 60 s")
        info.update(state="roles", detail="setting the OpenFlow roles from the ownership")
        gen, masters = time.time_ns(), 0
        for sid in sorted(own, key=lambda s: own[s] == c):  # SLAVE first, MASTER last
            role = "MASTER" if own[sid] == c else "SLAVE"
            gen += 1
            xid = _post(
                f"{rest}/api/v1/switches/{dp[sid]}/role",
                {"role": role, "generation_id": gen & ((1 << 64) - 1)},
            )["xid"]
            if not _wait(
                lambda: _get(f"{rest}/api/v1/role-requests/{xid}").get("status") == "REPLIED",
                3,
                0.1,
            ):
                raise RuntimeError(f"no role reply from {sid} for {role}")
            masters += role == "MASTER"
        info.update(
            state="done",
            detail=f"{c} restarted: MASTER of {masters} switches, SLAVE of {len(own) - masters} (from the ownership). "
            "The twin becomes valid again after the Hard Gate recovery time.",
        )
    except Exception as e:
        info.update(state="error", detail=str(e))
    _manual_log(
        {
            "action": "restart",
            "controller": c,
            "result": info.get("state"),
            "detail": info.get("detail"),
        }
    )


def restart(b):
    if _need_running():
        return _need_running()
    c = b.get("controller")
    if c not in CPORT:
        return 400, {"error": f"controller {list(CPORT)}"}
    if RESTART.get(c, {}).get("state") in ("starting", "reconnecting", "roles"):
        return 409, {"error": f"{c} is already restarting"}
    pid = _listeners().get(CPORT[c])
    if pid is not None or _port_up(OFPORT[c]):
        state = "stopped (frozen): use Continue" if pid and _pstate(pid) == "T" else "still running"
        return 409, {"error": f"{c} is {state}; only a killed controller can be restarted"}
    eid = status().get("episode_id") or "live"
    RESTART[c] = {"state": "starting", "detail": "", "started": time.time()}
    threading.Thread(target=_restart_job, args=(c, eid), daemon=True).start()
    return 200, {"ok": True, "controller": c, "restart": dict(RESTART[c])}


SIG = {"freeze": signal.SIGSTOP, "resume": signal.SIGCONT, "kill": signal.SIGKILL}


def twin_valid():
    """Hard Gate verdict of the newest snapshot (True / False), None when the orchestrator does not answer."""
    try:
        q = (_get(ORCH + "/api/v1/twin/state") or {}).get("quality") or {}
    except Exception:
        return None
    v = q.get("valid")
    return v if isinstance(v, bool) else None


def proc_signal(b):
    if _need_running():
        return _need_running()
    c, a = b.get("controller"), b.get("action")
    if c not in CPORT or a not in SIG:
        return 400, {"error": f"controller {list(CPORT)}, action {list(SIG)}"}
    # One fault at a time (25/12): a new freeze or kill waits until the twin is VALID again; resume is always allowed.
    # The dashboard disables the buttons too; this check holds for any client of /ctl/proc.
    if a in ("freeze", "kill") and twin_valid() is False:
        return 409, {
            "error": "the twin is not VALID yet: wait until it recovers before injecting the next fault"
        }
    pid = _listeners().get(CPORT[c])
    if pid is None:
        return 409, {"error": f"{c}: nothing listens on port {CPORT[c]} (already down?)"}
    try:
        cmd = (
            Path(f"/proc/{pid}/cmdline")
            .read_bytes()
            .replace(b"\0", b" ")
            .decode("utf-8", "replace")
        )
    except OSError as e:
        return 409, {"error": str(e)}
    pg = os.getpgid(pid)
    if "ryu" not in cmd.lower() or pg in (
        os.getpgid(0),
        os.getpgid(proc[0].pid) if proc[0] else -1,
    ):
        return 409, {
            "error": f"refused: pid {pid} does not look like a Ryu controller ({cmd[:120]})"
        }
    os.killpg(pg, SIG[a])  # whole group, the same as the runner's faults D3/D4/D6
    if a == "kill":
        RESTART.pop(c, None)
        if c in RPROC and RPROC[c].pid == pg:
            RPROC.pop(c, None)
    _manual_log({"action": a, "controller": c, "pid": pid, "pgid": pg})
    return 200, {"ok": True, "controller": c, "action": a, "pid": pid, "controllers": controllers()}


def preflight(b):
    # read-only checks for the values on the Start form; nothing is started
    t, wl, me, seed = b.get("topology"), b.get("workload"), b.get("method"), b.get("seed")
    ck = []

    def add(name, ok, detail=""):
        ck.append({"name": name, "ok": bool(ok), "detail": detail})

    add("Control service reachable (VM available)", True, "this answer came from the VM")
    add("Repo present", (REPO / "scripts/experiments/run_campaign_episode.py").exists(), str(REPO))
    add(
        "Config for the topology",
        t in CFG and (REPO / CFG[t]).exists(),
        CFG.get(t, "unknown topology"),
    )
    add("Python interpreter", Path(PY).exists(), PY)
    try:
        sd = subprocess.run(["sudo", "-n", "true"], capture_output=True, timeout=5).returncode == 0
    except Exception:
        sd = False
    add("sudo without password (Mininet)", sd, "")
    bp = busy_ports()
    add("Required ports free", not bp, f"in use: {bp}" if bp else "all free")
    add("No episode running", status()["state"] != "running", status()["state"])
    add("Output folder writable", os.access(OUT if OUT.exists() else OUT.parent, os.W_OK), str(OUT))
    okv = (
        t in OPT["topology"]
        and wl in OPT["workload"]
        and me in OPT["method"]
        and isinstance(seed, int)
    )
    if okv:
        eid = f"pilot-{me}-{wl.replace('_', '-')}-s{seed}"
        add(
            "Episode id unused",
            not ((OUT / eid).exists() or any((REPO / "data").rglob(f"*{eid}*"))),
            eid,
        )
    else:
        add(
            "Form values valid",
            False,
            "topology, workload, method and an integer seed are required",
        )
    if wl in FAULTS:
        add("Fault workload on 4C40S", t == "4C40S", "d1..d6v run on 4C40S only")
    mf = REPO / "configs/decision/methods.yaml"
    if me in OPT["method"]:
        txt = mf.read_text(encoding="utf-8") if mf.exists() else ""
        add(
            "Method defined in configs/decision/methods.yaml",
            re.search(rf"(?m)^\s*{re.escape(me)}\s*:", txt) is not None,
            me,
        )
    return {"checks": ck}


def whatif(path, b):
    # the three backend calls that change nothing on the network (change list sec. 7); no execute, no kill-switch
    if _need_running():
        return _need_running()
    if path.endswith("/predict"):
        sw, s, t = b.get("switch_id"), b.get("source_controller"), b.get("target_controller")
        if not (
            isinstance(sw, str) and re.fullmatch(r"s\d{1,3}", sw) and s in CPORT and t in CPORT
        ):
            return 400, {
                "error": "switch_id sN, source_controller and target_controller cN required"
            }
        return _orch(
            "/api/v1/twin/outcome/predict",
            {"switch_id": sw, "source_controller": s, "target_controller": t},
        )
    if path.endswith("/evaluate"):
        return _orch("/api/v1/twin/decision/evaluate", {})
    if b.get("confirm") is not True:
        return 400, {"error": "confirm required"}
    return _orch("/api/v1/twin/decision/plan", {"scenario": "dashboard-whatif"})


# ---- A4 (Tuan 19 item 1): decision records of the running episode, in the REPLAY shape (added 20/12) ----
# While the runner works, the orchestrator writes <REPO>/data/decision_runs/<decision_id>/record.json (scenario = episode id)
# and rewrites the same file when the observed outcome and the margin update arrive; the runner moves the records into the
# episode folder when it ends. Read-only: the same decision_entry() that builds REPLAY files (replay.py, stdlib only).
def demo_no_override():
    return os.environ.get("NDT_DEMO_NO_OVERRIDE") == "1"


_RP = [None]


def _replay_mod():
    if _RP[0] is None:
        import importlib.util

        for root in (REPO, H / "w15-day5"):
            f = root / "src/experiments/final_evaluation/replay.py"
            if f.exists():
                spec = importlib.util.spec_from_file_location("ndt_replay_for_live", f)
                m = importlib.util.module_from_spec(spec)
                spec.loader.exec_module(m)
                if hasattr(m, "decision_entry"):
                    _RP[0] = m
                    break
    return _RP[0]


_RCOMP = (
    "source_relief",
    "destination_headroom",
    "imbalance",
    "response",
    "global_improvement",
    "migration_cost",
)
_RRAW = (
    "source_relief",
    "destination_headroom",
    "imbalance_gain",
    "max_utilization_gain",
    "response_headroom_ms",
    "migration_cost",
)


def _with_ranking(d, rec):
    # same extra fields as tools/export_rank.py (B1): component scores, raw values and weights, copied from the record
    rk = rec.get("ranking") or {}
    ranked = {str(r.get("candidate_id")): r for r in rk.get("ranked") or []}
    for c in d.get("candidates") or []:
        r = ranked.get(str(c.get("id")))
        if not r:
            continue
        c["rank"] = r.get("rank")
        for k in _RCOMP:
            c[f"{k}_score"] = r.get(f"{k}_score")
        for k in _RRAW:
            c[k] = r.get(k)
    if isinstance(rk.get("effective_weights"), dict) and rk["effective_weights"]:
        d["weights"] = rk["effective_weights"]
    if rk:
        d["ranking_policy"], d["ranking_status"] = rk.get("policy_version"), rk.get("status")
    return d


def decisions(b, root=None, st=None):
    st = st if st is not None else status()
    if st.get("state") != "running":
        return 409, {"error": "no episode is running", "state": st.get("state")}
    R = _replay_mod()
    if R is None:
        return 501, {"error": "replay.py (decision_entry) not found in the LIVE repo"}
    try:
        since = float(b.get("since") or 0)
    except (TypeError, ValueError):
        return 400, {"error": "since: seconds (number)"}
    root = Path(root) if root else REPO / "data/decision_runs"
    eid, t_start, now, out = st.get("episode_id"), float(st.get("started") or 0), time.time(), {}
    if root.is_dir():
        for p in root.glob("*/record.json"):
            try:
                if p.stat().st_mtime <= since:
                    continue
                rec = json.loads(p.read_text(encoding="utf-8"))
            except (OSError, ValueError):
                continue  # being written or moved away: the next poll gets it
            if not isinstance(rec, dict) or rec.get("scenario") != eid or not rec.get("decided_at"):
                continue
            try:
                d = _with_ranking(
                    R.decision_entry(rec, 0.0), rec
                )  # t = epoch seconds; the page subtracts its own t0
            except Exception:
                continue
            if d.get("t", 0) < t_start - 5:
                continue  # an older run with the same id
            out[d.get("id") or str(p.parent.name)] = d
    return 200, {"now": now, "decisions": sorted(out.values(), key=lambda d: d["t"])}


def handle(method, path, headers, body):
    # every answer shows the home folder as ~ so the account name of the VM never reaches the page
    code, o = _handle(method, path, headers, body)
    return code, json.loads(json.dumps(o).replace(json.dumps(str(H))[1:-1], "~"))


def _handle(method, path, headers, body):
    if headers.get("X-NDT-Token", "") != token():
        return 403, {"error": "token"}
    if method == "GET" and path == "/ctl/options":
        return 200, dict(OPT, demo_no_override=demo_no_override())
    if method == "POST" and path == "/ctl/decisions":
        return decisions(body)
    if method == "GET" and path == "/ctl/status":
        return 200, status()
    if method == "POST" and path == "/ctl/preflight":
        return 200, preflight(body)
    if method == "POST" and path in ("/ctl/start", "/ctl/stop"):
        if body.get("confirm") is not True:
            return 400, {"error": "confirm required"}
        return start(body) if path == "/ctl/start" else stop()
    if method == "POST" and path in ("/ctl/migrate", "/ctl/pause", "/ctl/proc", "/ctl/restart"):
        if body.get("confirm") is not True:
            return 400, {"error": "confirm required"}
        return {
            "/ctl/migrate": migrate,
            "/ctl/pause": pause,
            "/ctl/proc": proc_signal,
            "/ctl/restart": restart,
        }[path](body)
    if method == "POST" and path in (
        "/ctl/whatif/predict",
        "/ctl/whatif/evaluate",
        "/ctl/whatif/plan",
    ):
        return whatif(path, body)
    return 404, {"error": "unknown"}


# NDT-FIX-1412: listening ports read from /proc, no connect(); a frozen controller
# (SIGSTOP, full accept queue) can no longer block status/proc/preflight
def busy_ports(ports=None):
    from pathlib import Path as _P

    ls = set()
    for f in ("/proc/net/tcp", "/proc/net/tcp6"):
        try:
            for ln in _P(f).read_text().splitlines()[1:]:
                c = ln.split()
                if c[3] == "0A":
                    ls.add(int(c[1].rsplit(":", 1)[1], 16))
        except OSError:
            pass
    return [p for p in (PORTS if ports is None else ports) if p in ls]
