#!/usr/bin/env python3
"""Exploration (seeds 9801-9810, already seen): would a narrower m_U or a shorter cooldown help?

Offline, from the replay files of the campaign (scripts/analysis/export_episodes.py), to
decide whether a declared v2 run on fresh seeds is worth it. Nothing deployed changes and
nothing here is a confirmatory result.

1. m_U in the closed loop: signed error e = observed U_dst - predicted U_dst of every
   executed migration with an observed outcome (B, C and D7; D1-D6 excluded, their
   post-migration windows can be shared with a fault). Coverage of the deployed m_U and the
   margin the observed errors would need. Selection effect: only chosen candidates have an
   outcome.
2. D7 counterfactual for a margin grid: at the first at-risk decision of each Full D7
   episode, does a candidate pass when DST_UTILIZATION_UNSAFE is its only failed check and
   U_hat_dst + m <= U_safe? Risk of the best one = share of observed errors e >= U_safe -
   U_hat_dst (empirical). Later decisions depend on the first one, so only the first counts.
3. Cooldown grid: in Full episodes of B, at-risk decisions stopped by the cooldown (status
   DEFERRED, detail "cooldown <elapsed>/<limit> s", no candidates: the decision service stops
   before the candidates) that a cooldown of c seconds would have let reach the Safety Gate.
4. Feedback: how far the adaptive margins moved (m_U per update, m_f per controller over
   the episode) in Full, against ndt_no_feedback.

    python scripts/analysis/gate_rescore.py --index data/replay/replay_4c/index.json \\
        --out results/sensitivity/gate_rescore.json
"""
from __future__ import annotations

import argparse
import json
import math
import re
from collections import Counter
from collections import defaultdict
from collections.abc import Iterable, Mapping, Sequence
from pathlib import Path
from typing import Any

U_SAFE = 1.0                      # configs/decision/safety_policy_4c_v1.yaml
DEPLOYED_COOLDOWN_S = 37.0        # same file, cooldown_seconds
DST = "DST_UTILIZATION_UNSAFE"
COOLDOWN = "COOLDOWN_ACTIVE"
MARGINS = (0.1386, 0.12, 0.10, 0.08, 0.06, 0.04, 0.0)
COOLDOWNS = (37.0, 30.0, 25.0, 20.0, 15.0, 10.0)
CLEAN_FAULT_FREE = ("B", "C")


def quantile_upper(values: Sequence[float], level: float) -> float | None:
    """Finite-sample split-conformal quantile: the ceil((n+1)level)-th smallest value."""
    xs = sorted(values)
    if not xs:
        return None
    k = math.ceil((len(xs) + 1) * level)
    return xs[min(k, len(xs)) - 1]


def residuals(episodes: Iterable[Mapping[str, Any]]) -> list[dict[str, Any]]:
    """Signed errors of executed migrations with an observed U_dst (fault-free or D7)."""
    out = []
    for ep in episodes:
        e, wl = ep["episode"], str(ep["episode"]["workload"])
        if e["scenario"] not in CLEAN_FAULT_FREE and not wl.startswith("d7"):
            continue
        for d in ep["decisions"]:
            sel, post = d.get("selected") or {}, d.get("actual_post") or {}
            if d.get("status") != "COMMITTED" or sel.get("pred_dst") is None or post.get("u_dst") is None:
                continue
            out.append({"episode": e["id"], "method": e["method"], "workload": wl,
                        "pred": float(sel["pred_dst"]), "obs": float(post["u_dst"]),
                        "margin": sel.get("margin"), "e": float(post["u_dst"]) - float(sel["pred_dst"])})
    return out


def residual_summary(rows: Sequence[Mapping[str, Any]]) -> dict[str, Any]:
    es = [r["e"] for r in rows]
    if not es:
        return {"n": 0}
    covered = [r["e"] <= r["margin"] for r in rows if r["margin"] is not None]
    return {"n": len(es), "mean": sum(es) / len(es), "q50": quantile_upper(es, 0.5),
            "q90": quantile_upper(es, 0.9), "q95": quantile_upper(es, 0.95), "max": max(es),
            "share_positive": sum(e > 0 for e in es) / len(es),
            "coverage_deployed": sum(covered) / len(covered) if covered else None,
            "obs_ge_1": sum(r["obs"] >= U_SAFE for r in rows)}


def only_dst_failed(c: Mapping[str, Any]) -> bool:
    return (c.get("failed") == [DST] and not c.get("precheck")
            and c.get("outcome_status") in (None, "OK", "READY") and c.get("pred_dst") is not None)


def d7_counterfactual(episodes: Iterable[Mapping[str, Any]], errors: Sequence[float],
                      margins: Sequence[float] = MARGINS) -> dict[str, Any]:
    """Per level and margin: share of Full D7 episodes whose first at-risk decision unlocks."""
    out: dict[str, Any] = defaultdict(lambda: {"episodes": 0, "by_margin": {}})
    for ep in episodes:
        e, wl = ep["episode"], str(ep["episode"]["workload"])
        if not wl.startswith("d7") or e["method"] != "full":
            continue
        live = [d for d in ep["decisions"] if d.get("mode") != "DRY_RUN"]
        lvl = out[wl]
        for d in live:
            if d.get("at_risk"):
                lvl.setdefault("at_risk_statuses", Counter())[str(d.get("status"))] += 1
        first = next((d for d in live if d.get("at_risk") and d.get("candidates")), None)
        if first is None:
            continue
        lvl["episodes"] += 1
        fails = lvl.setdefault("first_decision_failed_checks", Counter())
        for c in first["candidates"]:
            fails[" + ".join(sorted(c.get("failed") or [])) or "pass"] += 1
        pool = [c for c in first["candidates"] if c.get("safe") or only_dst_failed(c)]
        for m in margins:
            ok = [c for c in pool if c.get("safe") or float(c["pred_dst"]) + m <= U_SAFE]
            row = lvl["by_margin"].setdefault(f"{m:g}", {"unlocked": 0, "risk": []})
            if ok:
                best = min(float(c["pred_dst"]) for c in ok)
                row["unlocked"] += 1
                if errors:
                    row["risk"].append(sum(x >= U_SAFE - best for x in errors) / len(errors))
    for lvl in out.values():
        for k in ("at_risk_statuses", "first_decision_failed_checks"):
            lvl[k] = dict(lvl.get(k) or {})
        for row in lvl["by_margin"].values():
            r = row.pop("risk")
            row["mean_risk_of_overload"] = sum(r) / len(r) if r else None
    return dict(sorted(out.items()))


COOLDOWN_DETAIL = re.compile(r"cooldown ([0-9.]+)/")


def cooldown_grid(episodes: Iterable[Mapping[str, Any]],
                  cooldowns: Sequence[float] = COOLDOWNS) -> dict[str, Any]:
    """Full, scenario B: at-risk decisions stopped by the cooldown, per workload."""
    out: dict[str, Any] = {}
    for ep in episodes:
        e = ep["episode"]
        if e["scenario"] != "B" or e["method"] != "full":
            continue
        w = out.setdefault(str(e["workload"]), {"episodes": 0, "blocked_by_cooldown": 0,
                                                 "unblocked_if": {f"{c:g}": 0 for c in cooldowns}})
        w["episodes"] += 1
        for d in ep["decisions"]:
            if d.get("mode") == "DRY_RUN" or not d.get("at_risk"):
                continue
            if COOLDOWN not in (d.get("reasons") or {}):
                continue
            m = COOLDOWN_DETAIL.search(str(d.get("detail") or ""))
            if m is None:
                continue
            elapsed = float(m.group(1))
            w["blocked_by_cooldown"] += 1
            for c in cooldowns:
                if elapsed >= c:
                    w["unblocked_if"][f"{c:g}"] += 1
    return dict(sorted(out.items()))


def feedback(episodes: Iterable[Mapping[str, Any]]) -> dict[str, Any]:
    """How far the margins moved: m_U per Full episode, m_f range per controller."""
    out: dict[str, Any] = {}
    for ep in episodes:
        e = ep["episode"]
        if e["scenario"] != "B" or e["method"] not in ("full", "ndt_no_feedback"):
            continue
        row = out.setdefault(e["method"], {"episodes": 0, "m_u_updates": 0, "m_u_first": [],
                                           "m_u_last": [], "m_f_span": []})
        row["episodes"] += 1
        mu = [m for m in (_m_u(d.get("margin_feedback")) for d in ep["decisions"]) if m is not None]
        row["m_u_updates"] += len(mu)
        if mu:
            row["m_u_first"].append(mu[0])
            row["m_u_last"].append(mu[-1])
        for series in (ep.get("forecast") or {}).get("margin", {}).values():
            vals = [v for v in series if v is not None]
            if vals:
                row["m_f_span"].append(max(vals) - min(vals))
    for row in out.values():
        for k in ("m_u_first", "m_u_last", "m_f_span"):
            xs = row.pop(k)
            row[f"{k}_median"] = sorted(xs)[len(xs) // 2] if xs else None
            row[f"{k}_max"] = max(xs) if xs else None
    return out


def _m_u(fb: Any) -> float | None:
    """m_U after the update: record["margin_feedback"]["margin"]["value"] (decision_service)."""
    m = fb.get("margin") if isinstance(fb, Mapping) else None
    v = m.get("value") if isinstance(m, Mapping) else None
    return float(v) if isinstance(v, (int, float)) and not isinstance(v, bool) else None


def load(index: Path, scenarios: Sequence[str]) -> Iterable[dict[str, Any]]:
    idx = json.loads(index.read_text(encoding="utf-8"))
    for entry in idx["episodes"]:
        if entry["scenario"] in scenarios:
            yield json.loads((index.parent / entry["path"]).read_text(encoding="utf-8"))


def report_md(res: Mapping[str, Any]) -> str:
    f = lambda v, d=3: "–" if v is None else f"{v:.{d}f}"  # noqa: E731
    L = ["# Exploration: margin m_U, cooldown and feedback (seeds 9801-9810, offline)", "",
         "Not a confirmatory result: these seeds were already seen. Used only to decide on a "
         "declared v2 run on fresh seeds.", "", "## 1. m_U in the closed loop (e = observed - predicted U_dst)", "",
         "| group | n | mean e | q50 | q90 | q95 (finite-sample) | max | coverage of deployed m_U | observed U_dst >= 1 |",
         "|---|---|---|---|---|---|---|---|---|"]
    for k, s in res["residuals"].items():
        L.append(f"| {k} | {s['n']} | {f(s.get('mean'))} | {f(s.get('q50'))} | {f(s.get('q90'))} | "
                 f"{f(s.get('q95'))} | {f(s.get('max'))} | {f(s.get('coverage_deployed'))} | {s.get('obs_ge_1', '–')} |")
    L += ["", "## 2. D7, Full: first at-risk decision unlocked by a margin m (deployed 0.1386)", "",
          "Cell = episodes unlocked / episodes; in brackets the mean estimated P(U_dst >= 1) of the "
          "best unlocked candidate (empirical errors of section 1, all groups).", "",
          "| level | " + " | ".join(f"m = {m:g}" for m in MARGINS) + " |", "|---" * (len(MARGINS) + 1) + "|"]
    for lvl, v in res["d7"].items():
        cells = [f"{v['by_margin'][f'{m:g}']['unlocked']}/{v['episodes']} "
                 f"({f(v['by_margin'][f'{m:g}']['mean_risk_of_overload'], 2)})" for m in MARGINS]
        L.append(f"| {lvl} | " + " | ".join(cells) + " |")
    L += ["", "Why candidates failed at the first at-risk decision (count of candidates), and the "
          "status of every at-risk decision after warm-up:", ""]
    for lvl, v in res["d7"].items():
        L.append(f"- {lvl}: failed {v.get('first_decision_failed_checks')}; statuses {v.get('at_risk_statuses')}")
    L += ["", "## 3. Full, scenario B: at-risk decisions blocked by the cooldown (deployed 37 s)", "",
          "| workload | episodes | blocked | " + " | ".join(f"unblocked if {c:g} s" for c in COOLDOWNS) + " |",
          "|---" * (len(COOLDOWNS) + 3) + "|"]
    for w, v in res["cooldown"].items():
        L.append(f"| {w} | {v['episodes']} | {v['blocked_by_cooldown']} | "
                 + " | ".join(str(v["unblocked_if"][f"{c:g}"]) for c in COOLDOWNS) + " |")
    L += ["", "## 4. Feedback: how far the margins moved (scenario B)", "",
          "| method | episodes | m_U updates | m_U first (median) | m_U last (median) | m_f span per controller (median / max) |",
          "|---|---|---|---|---|---|"]
    for k, v in res["feedback"].items():
        L.append(f"| {k} | {v['episodes']} | {v['m_u_updates']} | {f(v['m_u_first_median'], 4)} | "
                 f"{f(v['m_u_last_median'], 4)} | {f(v['m_f_span_median'], 4)} / {f(v['m_f_span_max'], 4)} |")
    return "\n".join(L) + "\n"


def main(argv: Sequence[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=(__doc__ or "").splitlines()[0])
    ap.add_argument("--index", type=Path, required=True)
    ap.add_argument("--out", type=Path, required=True)
    args = ap.parse_args(argv)
    eps = list(load(args.index, ("B", "C", "D")))
    rows = residuals(eps)
    groups: dict[str, list[dict[str, Any]]] = {"all": rows}
    for r in rows:
        groups.setdefault(f"method {r['method']}", []).append(r)
        groups.setdefault("D7" if r["workload"].startswith("d7") else f"workload {r['workload']}", []).append(r)
    res = {"episodes": len(eps), "residuals": {k: residual_summary(v) for k, v in groups.items()},
           "d7": d7_counterfactual(eps, [r["e"] for r in rows]),
           "cooldown": cooldown_grid(eps), "feedback": feedback(eps)}
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(res, indent=1, sort_keys=True) + "\n", encoding="utf-8")
    md = report_md(res)
    args.out.with_suffix(".md").write_text(md, encoding="utf-8")
    print(md)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
