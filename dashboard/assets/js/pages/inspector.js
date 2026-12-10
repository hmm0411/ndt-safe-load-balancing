// Twin State Inspector (change list sec. 5) with the State Synchronization Check (sec. 4.2) and the Recovery Gate view.
// Only what the recorded frames hold is shown; anything else says NOT RECORDED (no invented numbers).
import { S, frameAt, decisionAt } from '../store.js';
import { $, esc, fmt } from '../util.js';
import { twin as base } from './network.js';

const NR = '<span class="muted">NOT RECORDED</span>';
// configs/quality.yaml, version quality-score-v1 (weights of the Quality Score)
const W = [['Consistency', 0.30], ['Completeness', 0.25], ['Freshness', 0.20], ['Jitter', 0.10], ['Collection', 0.10], ['Twinning', 0.05]];
const pf = (ok) => `<span class="status ${ok ? 'ok' : 'bad'}">${ok ? 'PASS' : 'FAIL'}</span>`;
const gate = (name, sub, ok) => `<div class="check"><span class="check-icon ${ok ? '' : 'fail'}">${ok ? '✓' : '✕'}</span><div><b>${name}</b><small>${sub}</small></div>${pf(ok)}</div>`;

export const inspector = {
  id: 'twin', title: 'Twin State Inspector', sub: 'Is the twin usable now, why, how fresh is the evidence, and what must happen before decisions resume',
  mount(root) {
    root.innerHTML = '<div id="ti-top"></div><div id="ti-old" style="margin-top:14px"></div>';
    base.mount($('ti-old'));
    this.update(S.t);
  },
  update(t) {
    const ep = S.ep, F = ep.frames, f = frameAt(ep, t), i = f.i, C = ep.controllers;
    const q = f.quality;
    const age = ep.live && F.age_ms ? F.age_ms[i] : null;
    // snapshots of the last 60 s (recorded frames) and the run of valid snapshots up to now
    let a = i; while (a > 0 && F.t[a - 1] >= f.t - 60) a--;
    const win = []; for (let k = a; k <= i; k++) win.push(F.valid[k]);
    const rate = win.length ? win.filter(Boolean).length / win.length : null;
    let run = 0; for (let k = i; k >= 0 && F.valid[k]; k--) run++;
    let lastBad = null; for (let k = i; k >= 0; k--) if (!F.valid[k]) { lastBad = F.t[k]; break; }
    const d = decisionAt(ep, t), blocked = d && d.status === 'NOT_READY';
    const fi = ep.forecast && ep.forecast.t.length ? Math.max(0, ep.forecast.t.findIndex((x) => x > t) - 1) : -1;
    const fst = (c) => (fi >= 0 && ep.forecast.status && ep.forecast.status[c] ? String(ep.forecast.status[c][fi]) : '—');
    const head = `<div class="card"><div class="head"><span class="title">Twin State Inspector</span><span class="status ${f.valid ? 'ok' : 'bad'}">${f.valid ? 'VALID' : 'INVALID'}</span></div>`
      + `<div class="grid g3"><div><div class="muted">Quality Score</div><div class="load ${(q ?? 0) >= 0.8 ? 'green' : 'yellow'}">${fmt(q, 3)}</div></div>`
      + `<div><div class="muted">Snapshot</div><div class="load" style="font-size:16px">${esc(f.id || '—')}</div><div class="muted">recorded at t = ${fmt(f.t, 1)} s</div></div>`
      + `<div><div class="muted">Snapshot age</div><div class="load" style="font-size:16px">${age != null ? fmt(age / 1000, 2) + ' s' : NR}</div></div></div></div>`;
    const hg = `<div class="card section"><div class="head"><span class="title">Hard Gate</span><span class="muted">Valid = Fresh and Complete and Consistent (and twinning rate at least the configured minimum)</span></div>`
      + gate('Freshness', age != null ? `age ${fmt(age / 1000, 2)} s against the limit 2.5 s (configs/telemetry.yaml)` : 'age against the limit is not stored in the replay', !!f.fresh) + gate('Completeness', 'every expected controller and switch reported', !!f.complete) + gate('Consistency', 'ownership and role pairs agree', !!f.consistent) + '</div>';
    const qb = `<div class="card section"><div class="head"><span class="title">Quality Score breakdown</span><span class="muted">quality-score-v1: weights from configs/quality.yaml; per-component values are NOT RECORDED in replays</span></div>`
      + W.map(([n, w]) => `<div class="row"><span>${n}</span><span>weight ${fmt(w, 2)} · value ${NR}</span></div>`).join('')
      + `<div class="row"><b>Total (recorded)</b><b>${fmt(q, 3)}</b></div><div class="note">The score is soft information next to the Hard Gate; it never replaces it.</div></div>`;
    const tw = `<div class="card section"><div class="head"><span class="title">Twinning rate</span><span class="muted">recorded snapshots of the last 60 s</span></div>`
      + `<div class="load">${rate == null ? '—' : fmt(100 * rate, 0) + '%'} <small class="muted">now ${fmt(f.twinning, 3)} (as recorded)</small></div>`
      + `<div style="display:flex;gap:1px;height:22px">${win.map((v) => `<i style="flex:1;background:${v ? '#1f9d6b' : '#d0393f'}"></i>`).join('')}</div><div class="muted" style="margin-top:6px">green valid, red invalid; ${win.length} snapshots in the window</div></div>`;
    const ctx = `<div class="card section"><div class="head"><span class="title">Evidence at this moment</span></div>`
      + `<div class="row"><span>Last invalid snapshot</span><span>${lastBad == null ? 'none so far' : `t = ${fmt(lastBad, 1)} s`}</span></div>`
      + `<div class="row"><span>Controllers missing telemetry</span><span>${NR}</span></div>`
      + `<div class="row"><span>Topology / ownership version</span><span>${NR}</span></div>`
      + C.map((c) => `<div class="row"><span>Forecast history, ${esc(c.toUpperCase())}</span><span class="mono">${esc(fst(c))}</span></div>`).join('') + '</div>';
    const rec = `<div class="card section"><div class="head"><span class="title">Recovery Gate</span><span class="status ${f.valid && !blocked ? 'ok' : 'warn'}">${!f.valid ? 'TWIN INVALID' : blocked ? 'RECOVERING' : 'OPEN'}</span></div>`
      + `<div class="check"><span class="check-icon ${f.valid ? '' : 'fail'}">${f.valid ? '✓' : '✕'}</span><div><b>Current snapshot valid</b></div>${pf(!!f.valid)}</div>`
      + `<div class="row"><span>Consecutive valid snapshots</span><span><b>${run}</b> <span class="muted">(required k: NOT RECORDED, take it from the Recovery Gate config of the running version)</span></span></div>`
      + `<div class="row"><span>Controller connection restored</span><span>${NR}</span></div><div class="row"><span>Telemetry received</span><span>${f.complete == null ? NR : f.complete ? 'yes (snapshot complete)' : 'no (snapshot incomplete)'}</span></div><div class="row"><span>Waiting for recovery readiness</span><span>${blocked ? 'yes (decision NOT_READY)' : 'no'}</span></div><div class="row"><span>Automatic decisions remain blocked</span><span>${blocked ? 'yes' : 'no'}</span></div><div style="display:flex;gap:4px;margin:6px 0">${run ? Array.from({ length: Math.min(run, 10) }, () => '<span style="flex:1;height:14px;border-radius:3px;background:#1fa35c"></span>').join('') : '<span class="muted">no valid snapshot in a row yet</span>'}</div>`
      + `<div class="row"><span>Decision at this moment</span><span class="mono">${d ? esc(d.status) : '—'}${d && d.detail ? ` · ${esc(String(d.detail))}` : ''}</span></div>`
      + `<div class="note">Why telemetry can be back while decisions are still blocked: the gate waits for enough consecutive valid snapshots first.</div></div>`;
    const sync = this.sync(ep, f);
    $('ti-top').innerHTML = head + hg + `<div class="grid g2">${qb}${tw}</div><div class="grid g2">${ctx}${rec}</div>` + sync;
    base.update(t);
  },
  sync(ep, f) {
    const C = ep.controllers, own = f.owner, obs = f.obs;
    const cnt = (arr, c) => arr.filter((x) => x === c).length;
    const row = (p, o, tw, st) => `<tr><td>${p}</td><td>${o}</td><td>${tw}</td><td><span class="status ${st === 'MATCH' ? 'ok' : st === 'MISMATCH' ? 'bad' : ''}">${st}</span></td></tr>`;
    const rows = C.map((c) => {
      const tw = cnt(own, c);
      if (!obs) return row(`${esc(c.toUpperCase())} ownership`, 'Observed role unavailable', `${tw} switches`, 'UNAVAILABLE');
      const o = cnt(obs, c);
      return row(`${esc(c.toUpperCase())} ownership`, `${o} switches`, `${tw} switches`, o === tw ? 'MATCH' : 'MISMATCH');
    });
    const diff = obs ? ep.switches.map((s, k) => [s, obs[k], own[k]]).filter(([, o, w]) => o !== w) : [];
    return `<div class="card section"><div class="head"><span class="title">State Synchronization Check</span><span class="muted">Observed (controllers) against Twin (TwinState)</span></div>`
      + `<table><thead><tr><th>Property</th><th>Observed</th><th>Twin</th><th>Status</th></tr></thead><tbody>${rows.join('')}`
      + row('Controller connectivity', NR, NR, 'UNAVAILABLE') + row('Snapshot age', '—', NR, 'UNAVAILABLE') + row('Observed role age', NR, '—', 'UNAVAILABLE') + '</tbody></table>'
      + (diff.length ? `<div style="margin-top:8px">${diff.map(([s, o, w]) => `<span class="tag bad">${esc(s)} observed ${esc(String(o ?? '?').toUpperCase())} · twin ${esc(String(w ?? '?').toUpperCase())}</span>`).join('')}</div>` : '')
      + `<div class="note">TwinState updates about every 1 s and observed roles about every 2 s, so a short mismatch during a migration is not automatically a sync error; compare the two timestamps and the transaction state. `
      + `${obs ? '' : 'This replay stores no independent observed role, so the page does not conclude that the two states agree.'}</div></div>`;
  },
};
