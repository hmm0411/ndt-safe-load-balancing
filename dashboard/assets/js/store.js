// State of the dashboard: data source, loaded episodes, the replay clock and settings.
import { bisect, getJSON, getText, parseCSV, load, save } from './util.js';

export const DEFAULTS = {
  sources: ['../data/replay/replay_4c_full/index.json', '../data/replay/replay_4c/index.json', '../data/replay/replay_2c/index.json', 'data/replay/index.json'],
  source: '../data/replay/replay_4c_full/index.json',
  srcV: 2,
  results: '../results/',
  models: '../data/models/',
  forecastModel: 'forecast-models-v4',
  outcomeModel: 'post-migration-v2',
  speed: 2,
  warnU: 0.8,
  hideNav: false,
  migrationGlowS: 8,
  simple: true,          // presentation view: 5 tabs + component details, 12 defense scenarios, one-button LIVE (Settings or the menu link turns it off)
  showOverride: false,   // B3: the Override button is hidden unless turned on in Settings (the backend can also refuse it)
};

// Settings saved before the full 950-episode set existed still point at replay_4c: move them once (srcV 2).
function loadSet() {
  const s = load('ndt-dash-v2', DEFAULTS);
  if (!(s.srcV >= 2)) { if (!s.source || /replay_4c\/index\.json$/.test(s.source)) s.source = DEFAULTS.source; s.srcV = 2; save('ndt-dash-v2', s); }
  return s;
}
export const S = {
  set: loadSet(),
  index: null,          // {schema, episodes:[entry]}
  indexUrl: null,
  ep: null,             // current replay episode
  cmp: null,            // compared episode (same workload and seed)
  t: 0,
  playing: false,
  sel: { ctl: null, sw: null, decision: null },
  metrics: {},          // scenario -> {episode_id: row} from results/campaign/episodes_<S>.csv
  error: null,
};

const subs = new Set();
let pending = false;
export function on(fn) { subs.add(fn); return () => subs.delete(fn); }
export function emit(kind = 'tick') {
  if (kind !== 'tick') { subs.forEach((f) => f(kind)); return; }
  if (pending) return;
  pending = true;
  requestAnimationFrame(() => { pending = false; subs.forEach((f) => f('tick')); });
}

export function saveSettings() { save('ndt-dash-v2', S.set); }

const cache = new Map();
const base = (url) => url.slice(0, url.lastIndexOf('/') + 1);

export async function loadIndex(url) {
  S.index = await getJSON(url);
  S.indexUrl = url;
  cache.clear();
  return S.index;
}

export async function loadEpisode(entry) {
  const url = base(S.indexUrl) + entry.path;
  if (!cache.has(url)) cache.set(url, getJSON(url).then(prepare));
  return cache.get(url);
}

/** Derived arrays the views need on every tick. */
function prepare(ep) {
  ep.decT = ep.decisions.map((d) => d.t);
  ep.exec = ep.decisions.filter((d) => ['COMMITTED', 'RESTORED', 'FAILED'].includes(d.status) && d.mode !== 'DRY_RUN');
  ep.duration = Math.max(ep.frames.t[ep.frames.t.length - 1] || 0, ep.episode.duration_s || 0);
  ep.fault = ep.faults?.spec?.window ? { x0: ep.faults.spec.window[0], x1: ep.faults.spec.window[1], name: ep.faults.spec.scenario } : null;
  return ep;
}

export const frameIdx = (ep, t) => Math.max(0, bisect(ep.frames.t, t));
export function decisionAt(ep, t) { const i = bisect(ep.decT, t); return i < 0 ? null : ep.decisions[i]; }
export function forecastIdx(ep, t) { return bisect(ep.forecast.t, t); }

/** The frame's values in a flat object: {t, valid, u:{c}, pps:{c}, rt:{c}, owner:[cid], swPps:[]}. */
export function frameAt(ep, t) {
  const f = ep.frames, i = frameIdx(ep, t), C = ep.controllers;
  const pick = (m) => Object.fromEntries(C.map((c) => [c, m[c][i]]));
  return {
    i, t: f.t[i], id: f.snapshot_id[i], valid: f.valid[i], fresh: f.fresh[i], complete: f.complete[i],
    consistent: f.consistent[i], twinning: f.twinning_rate[i], quality: f.quality_score[i],
    u: pick(f.u), pps: pick(f.pps), rt: pick(f.rt_p95),
    owner: (f.owner[i] || []).map((k) => (k >= 0 ? C[k] : null)), swPps: f.sw_pps[i] || [],
    obs: f.obs && f.obs[i] ? f.obs[i].map((k) => (k >= 0 ? C[k] : null)) : null,  // roles observed on the controllers (null: not recorded)
  };
}

export function forecastAt(ep, t) {
  const i = forecastIdx(ep, t);
  if (i < 0) return null;
  const F = ep.forecast, C = ep.controllers, pick = (m) => Object.fromEntries(C.map((c) => [c, m[c][i]]));
  return { t: F.t[i], uHat: pick(F.u_hat), margin: pick(F.margin), upper: pick(F.upper), risk: pick(F.risk), ood: pick(F.ood) };
}

/** Last executed migration at or before t, if it started less than `within` seconds ago. */
export function recentExec(ep, t, within) {
  for (let k = ep.exec.length - 1; k >= 0; k--) {
    const d = ep.exec[k];
    if (d.t <= t) return t - d.t <= within ? d : null;
  }
  return null;
}

/** Index entries with the same workload and seed but another method (for the compare view). */
export function siblings(entry) {
  if (!S.index || !entry) return [];
  return S.index.episodes.filter((e) => e.workload === entry.workload && e.seed === entry.seed && e.id !== entry.id);
}

export async function metricsFor(ep) {
  const sc = ep.episode.scenario;
  if (!(sc in S.metrics)) {
    S.metrics[sc] = getText(`${S.set.results}campaign/episodes_${sc}.csv`)
      .then((t) => Object.fromEntries(parseCSV(t).map((r) => [r.episode_id, r]))).catch(() => ({}));
  }
  return (await S.metrics[sc])[ep.episode.id] || null;
}

// ---- replay clock ----
let last = 0;
function loop(ts) {
  if (!S.playing || !S.ep) return;
  const dt = last ? Math.min(0.25, (ts - last) / 1000) : 0;
  last = ts;
  S.t = Math.min(S.ep.duration, S.t + dt * S.set.speed);
  if (S.t >= S.ep.duration) S.playing = false;
  emit();
  if (S.playing) requestAnimationFrame(loop); else emit('play');
}
export function play(on = !S.playing) {
  if (!S.ep) return;
  if (on && S.t >= S.ep.duration) S.t = 0;
  S.playing = on; last = 0;
  emit('play');
  if (on) requestAnimationFrame(loop);
}
export function seek(t) {
  if (!S.ep) return;
  S.t = Math.max(0, Math.min(S.ep.duration, t));
  emit();
}
