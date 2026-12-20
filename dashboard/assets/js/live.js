// LIVE source: polls the orchestrator and grows an episode with the same shape as a replay episode,
// so the existing pages work unchanged. Read-only: GET /api/v1/twin/state and /api/v1/twin/forecast.
import { S, emit } from './store.js';
import { mergeDecisions, rebuild, nextState, liveEvents, newEpisode } from './livedec.js';

const KEEP = 3600;                       // frames kept (about 1 h at 1 s)
let timer = null, busy = false, t0 = null, gen = 0, hTimer = null, health = null;
let xTimer = null, dTimer = null;
let decMap = new Map(), txList = [], decSince = 0, decStop = false;  // A4: decision records of the running episode

const num = (v, d = 2) => (typeof v === 'number' && Number.isFinite(v) ? Number(v.toFixed(d)) : null);
const ts = (s) => Date.parse(s) / 1000;

async function get(base, path) {
  const r = await fetch(base + path, { cache: 'no-store' });
  if (!r.ok) throw new Error(`${path} HTTP ${r.status}`);
  return r.json();
}

function ids(snap) {
  const controllers = (snap.controllers || []).map((c) => String(c.controller_id)).sort();
  const sw = new Set((snap.ownership || []).map((o) => String(o.switch_id)));
  (snap.switches || []).forEach((s) => sw.add(String(s.switch_id)));
  return { controllers, switches: [...sw].sort() };
}

function blank(snap) {
  const { controllers, switches } = ids(snap);
  const by = Object.fromEntries((snap.controllers || []).map((c) => [String(c.controller_id), c]));
  const per = () => Object.fromEntries(controllers.map((c) => [c, []]));
  return {
    schema: 'live', controllers, switches,
    capacity: Object.fromEntries(controllers.map((c) => [c, num(by[c]?.safe_capacity_pps) || 0])),
    episode: { id: 'LIVE', scenario: 'live', method: 'live', workload: 'live', seed: 0, status: 'running',
      duration_s: 0, warmup_s: 0, config: null, config_version: null, git_commit: null, other_level: null },
    frames: { t: [], snapshot_id: [], valid: [], fresh: [], complete: [], consistent: [], twinning_rate: [],
      quality_score: [], owner: [], obs: [], sw_pps: [], age_ms: [], u: per(), pps: per(), rt_p95: per() },
    forecast: { t: [], model_version: null, horizon_s: null, u_hat: per(), margin: per(), upper: per(),
      risk: per(), ood: per(), status: per() },
    decisions: [], decT: [], exec: [], events: [], faults: { spec: null, check: null, events: [] }, fault: null,
    duration: 0, live: true,
  };
}

function addFrame(ep, snap) {
  const f = ep.frames, q = snap.quality || {};
  if (f.snapshot_id.length && f.snapshot_id[f.snapshot_id.length - 1] === snap.snapshot_id) return false;
  if (t0 == null) t0 = ts(snap.created_at);
  const t = Math.round((ts(snap.created_at) - t0) * 1000) / 1000;
  f.t.push(t); f.snapshot_id.push(snap.snapshot_id);
  // The API gives age_of_twin_ms and completeness_ratio, not booleans; thresholds from
  // configs/telemetry.yaml: freshness_max_age_ms 2500, min_completeness_ratio 1.0.
  const fresh = q.fresh ?? (q.age_of_twin_ms != null ? q.age_of_twin_ms <= 2500 : null);
  const complete = q.complete ?? (q.completeness_ratio != null ? q.completeness_ratio >= 1 : null);
  f.valid.push(q.valid ?? null); f.fresh.push(fresh); f.complete.push(complete); f.consistent.push(q.consistent ?? null);
  f.age_ms.push(num(q.age_of_twin_ms));
  f.twinning_rate.push(num(q.twinning_rate)); f.quality_score.push(num(q.quality_score));
  const by = Object.fromEntries((snap.controllers || []).map((c) => [String(c.controller_id), c]));
  ep.controllers.forEach((c) => {
    const row = by[c] || {}, pps = num(row.processed_packet_in_rate), cap = ep.capacity[c];
    f.pps[c].push(pps); f.u[c].push(pps == null || !cap ? null : Math.round((pps / cap) * 1e4) / 1e4);
    f.rt_p95[c].push(num(row.response_p95_ms));
  });
  const idx = Object.fromEntries(ep.controllers.map((c, i) => [c, i]));
  const own = Object.fromEntries((snap.ownership || []).map((o) => [String(o.switch_id), String(o.owner_controller_id)]));
  // Every controller reports every connected switch; only the owner (MASTER) processes its Packet-In, the others report ~0.
  // Take the owner's sample (the old code kept the last entry, a SLAVE's zero, so most switches showed no rate).
  const rOwn = {}, rMax = {};
  (snap.switches || []).forEach((s) => {
    const k = String(s.switch_id), v = s.processed_packet_in_rate;
    if (String(s.controller_id) === own[k]) rOwn[k] = v;
    if (!(k in rMax) || (v ?? 0) > (rMax[k] ?? 0)) rMax[k] = v;
  });
  const rate = Object.fromEntries(Object.keys(rMax).map((k) => [k, k in rOwn ? rOwn[k] : rMax[k]]));
  f.owner.push(ep.switches.map((s) => idx[own[s]] ?? -1));
  const hm = health && Date.now() - health.at < 8000 ? health.m : null;  // observed MASTER per switch, null if /health is stale
  f.obs.push(hm ? ep.switches.map((s) => idx[hm[s]] ?? -1) : null);
  f.sw_pps.push(ep.switches.map((s) => num(rate[s], 1)));
  ep.duration = t; ep.episode.duration_s = t;
  return true;
}

function addForecast(ep, p) {
  if (!p || !p.created_at) return;
  const F = ep.forecast, t = Math.round((ts(p.created_at) - (t0 ?? ts(p.created_at))) * 1000) / 1000;
  if (F.t.length && F.t[F.t.length - 1] === t) return;
  F.t.push(t); F.model_version = F.model_version || p.model_version || null; F.horizon_s = F.horizon_s || num(p.horizon_seconds);
  const by = Object.fromEntries((p.controllers || []).map((x) => [String(x.controller_id), x]));
  ep.controllers.forEach((c) => {
    const x = by[c] || {};
    F.u_hat[c].push(num(x.predicted_utilization)); F.margin[c].push(num(x.error_margin_utilization));
    F.upper[c].push(num(x.upper_utilization_bound)); F.risk[c].push(x.overload_risk ?? null);
    F.ood[c].push(x.ood_fallback ?? null); F.status[c].push(x.status ?? null);
  });
}

function trim(ep) {
  const n = ep.frames.t.length - KEEP;
  if (n <= 0) return;
  const cut = (a) => a.splice(0, n);
  ['t', 'snapshot_id', 'valid', 'fresh', 'complete', 'consistent', 'twinning_rate', 'quality_score', 'owner', 'obs', 'sw_pps', 'age_ms']
    .forEach((k) => cut(ep.frames[k]));
  ['u', 'pps', 'rt_p95'].forEach((m) => ep.controllers.forEach((c) => cut(ep.frames[m][c])));
}

// Roles as the controllers report them: GET /health -> controllers[c].state.switches[{switch_id, role, connected}].
async function pollHealth(my) {
  try {
    const h = await get(S.live.base, '/health');
    if (my !== gen) return;
    const m = {}, cs = h.controllers || {};
    Object.entries(cs).forEach(([cid, v]) => {
      if (!v || !v.reachable) return;
      ((v.state || {}).switches || []).forEach((it) => {
        if (String(it.role).toUpperCase() !== 'MASTER' || it.connected !== true) return;
        const sid = String(it.switch_id || `s${it.dpid}`);
        m[sid] = sid in m ? '' : cid;  // two MASTERs for one switch: unknown
      });
    });
    health = Object.keys(cs).length ? { m, at: Date.now() } : null;
    const rch = Object.fromEntries(Object.entries(cs).map(([cid, v]) => [cid, !!(v && v.reachable)]));
    const chg = JSON.stringify(rch) !== JSON.stringify((S.live || {}).reach);
    if (S.live) { S.live.reach = rch; S.live.reachAt = Date.now(); }
    if (chg) emit('live');
  } catch (_) { /* keep the last answer; it expires after 8 s */ }
}

// Transactions from the orchestrator (GET /api/v1/state): real per-state history and verification.
// Only transactions that started after this page opened are listed, so they sit on the LIVE time line.
async function pollTx(my) {
  const ep = S.ep;
  if (!ep || !ep.live || t0 == null) return;
  try {
    const st = await get(S.live.base, '/api/v1/state');
    if (my !== gen || S.ep !== ep) return;
    const out = (st.transactions || []).filter((x) => ['COMMITTED', 'RESTORED', 'FAILED'].includes(x.state) && x.started_at && ts(x.started_at) >= t0 - 1).map((x) => {
      const last = (x.history || []).slice(-1)[0];
      let ver = null;
      if (x.state === 'COMMITTED' || x.state === 'RESTORED') { try { const v = JSON.parse(last && last.detail); if (v && typeof v === 'object') ver = v; } catch (_) { /* detail is not JSON */ } }
      return { t: Math.round((ts(x.started_at) - t0) * 1000) / 1000, id: x.transaction_id, mode: 'MANUAL', status: x.state, detail: null, snapshot_id: null,
        at_risk: [], funnel: { raw: null, eligible: null, evaluated: null, safe: null }, reasons: {},
        selected: { candidate_id: null, switch: x.switch_id, src: x.source_controller, dst: x.target_controller, score: null, pred_src: null, pred_dst: null, margin: null },
        revalidation: null, actual_post: null, margin_feedback: null, oracle: null, timing_ms: null, candidates: [],
        transaction: { transaction_id: x.transaction_id, status: x.state, failure_reason: x.failure_reason || null, history: x.history || [], verification: ver, simulate_failure: ((/simulated_([a-z_]+?)(_failure)?$/.exec(x.failure_reason || '') || [])[1]) || null,
          duration_s: x.finished_at ? Math.round((ts(x.finished_at) - ts(x.started_at)) * 1000) / 1000 : null } };
    }).sort((a, b) => a.t - b.t);
    const same = out.length === txList.length && out.every((d, i) => d.id === txList[i].id && d.status === txList[i].status);
    if (!same) { txList = out; apply(ep); emit('live'); }
  } catch (_) { /* keep the last list */ }
}

function apply(ep) {
  const r = rebuild(decMap, txList);
  ep.decisions = r.decisions; ep.decT = r.decT; ep.exec.splice(0, ep.exec.length, ...r.exec);
  ep.events = liveEvents(ep.decisions, ep.exec, ep.frames);
}

// Decision records of the running episode (POST /ctl/decisions, token): same shape as REPLAY, so Gate, Calibration,
// Events and the Decision Trace fill in. 409 = the episode ended: stop asking and keep what was read.
async function pollDecisions(my) {
  const ep = S.ep, L = S.live;
  if (!ep || !ep.live || t0 == null || !L) return;   // after an episode ends it keeps asking (409 is cheap) to notice the next one at once
  let tk = ''; try { tk = sessionStorage.getItem('ndt-ctl-token') || ''; } catch (_) { /* private window */ }
  if (!tk) { L.dec = { state: 'token', n: decMap.size, at: Date.now() }; return; }
  let code = 0, body = null;
  try {
    const r = await fetch(L.base + '/ctl/decisions', { method: 'POST', cache: 'no-store', headers: { 'content-type': 'application/json', 'X-NDT-Token': tk }, body: JSON.stringify({ since: decSince }) });
    code = r.status; body = await r.json().catch(() => null);
  } catch (e) { code = 0; body = { error: `control service not reachable: ${e.message}` }; }
  if (my !== gen || S.ep !== ep) return;
  const st = nextState(L.dec || {}, code, body, Date.now());
  if (newEpisode(L.dec, st)) { setTimeout(() => startLive(L.base), 0); return; }  // a new episode started on this open page: start clean at t = 0
  decStop = st.state === 'ended';
  if (st.state === 'ok') {
    decSince = st.since;
    const had = ep.decisions.length;
    if (mergeDecisions(decMap, body.decisions, t0)) { apply(ep); if (!had && ep.decisions.length) emit('remount'); }
  }
  st.n = decMap.size; L.dec = st;
  emit('live');
}

async function poll(my) {
  if (busy) return;
  busy = true;
  const L = S.live;
  try {
    const [snap, fc] = await Promise.all([get(L.base, '/api/v1/twin/state'), get(L.base, '/api/v1/twin/forecast').catch(() => null)]);
    if (my !== gen) return;
    const now = ids(snap);
    let ep = S.ep;
    const changed = !ep || !ep.live || now.controllers.join() !== ep.controllers.join() || now.switches.join() !== ep.switches.join();
    if (changed) { t0 = null; ep = blank(snap); S.ep = ep; S.t = 0; decMap = new Map(); txList = []; decSince = 0; decStop = false; }
    const follow = S.t >= ep.duration - 1.5;
    if (addFrame(ep, snap)) {
      addForecast(ep, fc);
      trim(ep);
      if (follow) S.t = ep.duration;
    }
    if (changed) emit('source-live');
    L.error = null; L.ok = true; L.lastOk = Date.now();
  } catch (e) {
    L.error = String(e.message || e); L.ok = false;
  } finally {
    busy = false;
    if (my === gen) emit('live');
  }
}

export function startLive(base = '') {
  stopLive();
  const my = ++gen;
  S.live = { base: base.replace(/\/$/, ''), ok: false, error: null, lastOk: null };
  S.ep = null; S.cmp = null; S.t = 0; S.playing = false; t0 = null;
  decMap = new Map(); txList = []; decSince = 0; decStop = false;
  poll(my);
  pollHealth(my); hTimer = setInterval(() => pollHealth(my), 2000);
  pollTx(my); xTimer = setInterval(() => pollTx(my), 2000);
  dTimer = setInterval(() => pollDecisions(my), 2000);
  timer = setInterval(() => poll(my), Math.max(500, Number(S.set.livePollMs) || 1000));
}

export function stopLive() {
  gen++;
  if (timer) clearInterval(timer);
  if (hTimer) clearInterval(hTimer);
  if (xTimer) clearInterval(xTimer);
  if (dTimer) clearInterval(dTimer);
  xTimer = null; dTimer = null;
  timer = null; hTimer = null; health = null; busy = false;
}
