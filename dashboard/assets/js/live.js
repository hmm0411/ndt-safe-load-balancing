// LIVE source: polls the orchestrator and grows an episode with the same shape as a replay episode,
// so the existing pages work unchanged. Read-only: GET /api/v1/twin/state and /api/v1/twin/forecast.
import { S, emit } from './store.js';

const KEEP = 3600;                       // frames kept (about 1 h at 1 s)
let timer = null, busy = false, t0 = null, gen = 0, hTimer = null, health = null;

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
      quality_score: [], owner: [], obs: [], sw_pps: [], u: per(), pps: per(), rt_p95: per() },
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
  ['t', 'snapshot_id', 'valid', 'fresh', 'complete', 'consistent', 'twinning_rate', 'quality_score', 'owner', 'obs', 'sw_pps']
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
  } catch (_) { /* keep the last answer; it expires after 8 s */ }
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
    if (changed) { t0 = null; ep = blank(snap); S.ep = ep; S.t = 0; }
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
  poll(my);
  pollHealth(my); hTimer = setInterval(() => pollHealth(my), 2000);
  timer = setInterval(() => poll(my), Math.max(500, Number(S.set.livePollMs) || 1000));
}

export function stopLive() {
  gen++;
  if (timer) clearInterval(timer);
  if (hTimer) clearInterval(hTimer);
  timer = null; hTimer = null; health = null; busy = false;
}
