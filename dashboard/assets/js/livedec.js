// LIVE decisions (A4): merge what /ctl/decisions returns into the LIVE episode, in the REPLAY shape.
// Pure functions (no DOM), so they can be tested with node: tools/test_livedec.mjs.
export const EXEC = new Set(['COMMITTED', 'RESTORED', 'FAILED']);

/** Merge decision entries (t in epoch seconds) into map id -> entry with t relative to t0. Returns true when something changed.
 *  A record rewritten later (observed outcome, margin update) replaces the earlier copy with the same id. */
export function mergeDecisions(map, incoming, t0) {
  let changed = false;
  for (const d0 of incoming || []) {
    if (!d0 || !d0.id || typeof d0.t !== 'number') continue;
    const d = { ...d0, t: Math.round((d0.t - t0) * 1000) / 1000 };
    if (d.t < 0) continue;                     // before this page opened: no frames to show it against
    const old = map.get(d.id);
    if (!old || JSON.stringify(old) !== JSON.stringify(d)) { map.set(d.id, d); changed = true; }
  }
  return changed;
}

/** Sorted decisions, their times, and the executed list: a decision's own transaction gets the per-state history the
 *  orchestrator reports (GET /api/v1/state); transactions no decision owns (manual moves) stay as MANUAL entries. */
export function rebuild(map, txList) {
  const decisions = [...map.values()].sort((a, b) => a.t - b.t || String(a.id).localeCompare(String(b.id)));
  const byTx = new Map((txList || []).map((x) => [x.id, x])), used = new Set();
  const exec = decisions.filter((d) => EXEC.has(d.status) && String(d.mode).toLowerCase() !== 'dry_run').map((d) => {
    const id = d.transaction?.transaction_id, x = id ? byTx.get(id) : null;
    if (!x) return d;
    used.add(id);
    return { ...d, transaction: { ...d.transaction, history: x.transaction?.history || [], verification: x.transaction?.verification ?? null } };
  });
  (txList || []).forEach((x) => { if (!used.has(x.id)) exec.push(x); });
  exec.sort((a, b) => a.t - b.t);
  return { decisions, decT: decisions.map((d) => d.t), exec };
}

/** What the poller does with one answer of /ctl/decisions: status code -> next state. */
export function nextState(prev, code, body, now) {
  if (code === 409) return { state: 'ended', n: prev.n || 0, at: now };          // episode over: stop asking, keep the data
  if (code === 403) return { state: 'token', n: prev.n || 0, at: now };
  if (code === 404) return { state: 'old', n: prev.n || 0, at: now };   // serve_live still runs the ctl.py without /ctl/decisions
  if (code !== 200 || !body) return { state: 'error', n: prev.n || 0, at: now, error: body?.error || `HTTP ${code}` };  // keep the data, warn
  return { state: 'ok', n: prev.n || 0, at: now, since: Math.max(0, (body.now || 0) - 3) };
}

/** Events of the LIVE episode, built like replay.py events(): executed migrations, first decision of each risk spell,
 *  twin valid / invalid changes, and transactions no decision owns (manual moves). */
export function liveEvents(decisions, exec, frames) {
  const out = [];
  let prev = false;
  for (const d of decisions) {
    if (EXEC.has(d.status) && String(d.mode).toLowerCase() !== 'dry_run') {
      const s = d.selected || {};
      out.push({ t: d.t, kind: d.status.toLowerCase(), decision: d.id, text: `${s.switch} ${s.src} -> ${s.dst}` });
    }
    const risk = !!(d.at_risk && d.at_risk.length);
    if (risk && !prev) out.push({ t: d.t, kind: 'risk', decision: d.id, text: 'at risk: ' + d.at_risk.join(', ') });
    prev = risk;
  }
  (exec || []).filter((x) => x.mode === 'MANUAL').forEach((x) => {
    const s = x.selected || {};
    out.push({ t: x.t, kind: String(x.status).toLowerCase(), text: `manual ${s.switch} ${s.src} -> ${s.dst}` });
  });
  const v = frames?.valid || [], ft = frames?.t || [];
  v.forEach((x, i) => {
    if (x === false && (i === 0 || v[i - 1] !== false)) out.push({ t: ft[i], kind: 'invalid', text: 'twin state invalid' });
    if (x === true && i > 0 && v[i - 1] === false) out.push({ t: ft[i], kind: 'valid', text: 'twin state valid again' });
  });
  return out.sort((a, b) => a.t - b.t);
}

/** The previous answer said no episode was running and this one returns records: a new episode has started. */
export function newEpisode(prev, next) { return !!prev && prev.state === 'ended' && next.state === 'ok'; }
