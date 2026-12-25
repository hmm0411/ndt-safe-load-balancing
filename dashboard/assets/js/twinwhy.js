// Why the twin is INVALID at t, in one sentence, from the recorded frame only.
// Hard Gate of Full (configs/telemetry.yaml): valid = fresh and complete and consistent and recovered, where
// recovered = twinning rate >= 0.95 over the last 60 s (v1), or k valid snapshots in a row (Recovery Gate v2,
// methods full_rkK). A frame whose three checks pass but is still invalid is therefore recovering.
import { frameAt } from './store.js';
import { fmt, upper } from './util.js';

export const MIN_TWINNING = 0.95;   // configs/telemetry.yaml twin_quality.min_twinning_rate
export const TWIN_WINDOW_S = 60;    // configs/telemetry.yaml twin_quality.twinning_window_seconds

/** Controllers whose Packet-In rate repeats the same value (above 20 pps, i.e. not an idle controller) for the last 3 frames: no new telemetry. */
export function staleControllers(ep, i) {
  if (i < 2) return [];
  const P = ep.frames.pps;
  return ep.controllers.filter((c) => {
    const a = P[c]?.[i], b = P[c]?.[i - 1], d = P[c]?.[i - 2];
    return a != null && a > 20 && a === b && b === d;
  });
}

/**
 * {valid, kind, short, text}
 * kind: valid | starting | stale | missing | transaction | inconsistent | recovering | unknown
 */
export function twinWhy(ep, t) {
  const f = frameAt(ep, t);
  if (f.valid) return { valid: true, kind: 'valid', short: 'VALID', text: 'Fresh, complete, consistent and recovered: decisions may use this snapshot.' };
  const F = ep.frames, firstValid = F.valid.findIndex(Boolean);
  if (firstValid < 0 || f.i < firstValid) {
    return { valid: false, kind: 'starting', short: 'STARTING', text: 'Start of the run: waiting for the first complete snapshot of every controller.' };
  }
  if (f.fresh === false) {
    const st = staleControllers(ep, f.i);
    let since = null;
    if (st.length) { let k = f.i; while (k > 0 && staleControllers(ep, k - 1).some((c) => st.includes(c))) k--; since = F.t[k]; }
    const who = st.length ? st.map(upper).join(', ') : null;
    return { valid: false, kind: 'stale', short: who ? `${who} NOT ANSWERING` : 'TELEMETRY STALE',
      text: who ? `${who} ${st.length > 1 ? 'send' : 'sends'} no new telemetry${since != null ? ` (since t = ${fmt(since, 0)} s)` : ''}: the snapshot is older than 2.5 s, so the Hard Gate blocks every decision. Continue or restart ${who} to end the fault.`
        : 'The snapshot is older than 2.5 s (telemetry stale): the Hard Gate blocks every decision.' };
  }
  if (f.complete === false) {
    return { valid: false, kind: 'missing', short: 'TELEMETRY MISSING', text: 'Telemetry of at least one controller or switch is missing: the Hard Gate blocks every decision.' };
  }
  if (f.consistent === false) {
    const last = [...(ep.exec || [])].reverse().find((d) => d.t <= t);
    if (last && t - last.t <= 4) {
      return { valid: false, kind: 'transaction', short: 'MIGRATION IN PROGRESS',
        text: `Roles are changing for ${last.selected?.switch || 'a switch'} (${upper(last.selected?.src)} → ${upper(last.selected?.dst)}): the twin waits until the role change is confirmed (normally 1-3 s).` };
    }
    return { valid: false, kind: 'inconsistent', short: 'ROLES DIFFER', text: 'Switch roles on the controllers differ from the twin (for example a controller that just restarted and gets its roles back).' };
  }
  const m = /rk(\d+)$/.exec(ep.episode?.method || '');
  if (m) return { valid: false, kind: 'recovering', short: 'RECOVERING', text: `Checks pass again; Recovery Gate v2 waits for ${m[1]} valid snapshots in a row.` };
  if (f.fresh !== null && f.complete !== null && f.consistent !== null) {
    // All three checks pass but the snapshot is invalid: only the recovery condition is left (the rate can show 0.95
    // after rounding while still below the minimum).
    const r = f.twinning == null ? 'NOT RECORDED' : fmt(f.twinning, 2);
    return { valid: false, kind: 'recovering', short: `RECOVERING ${r} / ${MIN_TWINNING}`,
      text: `Fresh, complete and consistent again, but the twinning rate over the last ${TWIN_WINDOW_S} s (${r}) has not reached ${MIN_TWINNING}: it rises as clean snapshots replace the faulty ones in the window (a minute or more after a fault). Decisions resume at ${MIN_TWINNING}; do not inject the next fault before that.` };
  }
  return { valid: false, kind: 'unknown', short: 'INVALID', text: 'The snapshot is invalid; the recorded checks do not say which condition failed.' };
}
