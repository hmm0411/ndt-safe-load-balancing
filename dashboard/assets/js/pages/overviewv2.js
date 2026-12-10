// Overview: three-state strip (Observed / Synchronized / Predicted) with a selector for the predicted state,
// shown above the existing topology panels. Every value is read from the recording; missing ones say so.
import { S, frameAt, forecastAt, decisionAt } from '../store.js';
import { $, esc, fmt, upper } from '../util.js';
import { overview } from './overview.js';

const NR = '<span class="tag">NOT RECORDED</span>';
const MODES = [['cur', 'Current Twin'], ['fc', 'Forecast State'], ['wi', 'What-if State'], ['post', 'Actual Post-migration']];
const cnt = (a, c) => (a ? a.filter((x) => x === c).length : null);

function predicted(ep, t, mode) {
  const f = frameAt(ep, t), C = ep.controllers;
  if (mode === 'cur') return { label: `Twin at t = ${fmt(t, 1)} s`, u: Object.fromEntries(C.map((c) => [c, f.u[c]])), own: f.owner };
  if (mode === 'fc') {
    const fc = forecastAt(ep, t), h = ep.forecast.horizon_s;
    if (!fc) return { label: 'Forecast', none: 'no forecast available at this time' };
    return { label: `Forecast Û for t + ${h == null ? 'h' : fmt(h, 0) + ' s'} (made at ${fmt(fc.t, 1)} s)`, u: fc.uHat, upper: fc.upper, own: f.owner, note: 'Ownership is not predicted: the forecast model predicts load, not ownership.' };
  }
  const execs = ep.exec || [];
  if (mode === 'wi') {
    let d = decisionAt(ep, t); if (!d?.selected) d = [...ep.decisions].reverse().find((x) => x.t <= t && x.selected);
    if (!d?.selected) return { label: 'What-if', none: 'no selected action yet, so there is no what-if state' };
    const s = d.selected, fr = frameAt(ep, d.t), u = Object.fromEntries(C.map((c) => [c, fr.u[c]]));
    u[s.src] = s.pred_src; u[s.dst] = s.pred_dst;
    const own = fr.owner.map((o, k) => (ep.switches[k] === s.switch ? s.dst : o));
    return { label: `What-if of the action at t = ${fmt(d.t, 1)} s: ${esc(s.switch)} ${upper(s.src)} → ${upper(s.dst)}`, u, own, note: 'Only the source and destination controllers are predicted by the outcome model; the others keep the measured value at the decision.' };
  }
  const d = [...execs].reverse().find((x) => x.t <= t && x.selected);
  if (!d) return { label: 'Actual post-migration', none: 'no migration executed yet' };
  const s = d.selected, ap = d.actual_post;
  if (!ap || ap.u_src == null) return { label: `Actual post-migration (t = ${fmt(d.t, 1)} s)`, none: 'observed post-migration state not recorded for this migration' };
  const fr = frameAt(ep, d.t), u = Object.fromEntries(C.map((c) => [c, null]));
  u[s.src] = ap.u_src; u[s.dst] = ap.u_dst;
  const own = fr.owner.map((o, k) => (ep.switches[k] === s.switch ? s.dst : o));
  return { label: `Observed after ${esc(s.switch)} ${upper(s.src)} → ${upper(s.dst)} (t = ${fmt(d.t, 1)} s, status ${esc(d.status)})`, u, own, note: 'Only the source and destination controllers are measured after the settle time; other controllers are not recorded.' };
}

export const overviewV2 = {
  id: 'overview', title: overview.title, sub: overview.sub,
  async mount(root) {
    root.innerHTML = '<div class="kpis" id="o3k" style="margin-bottom:12px"></div><div class="card tight" id="o3p" style="margin-bottom:12px"></div><div class="card tight" id="o3c" style="margin-bottom:12px"></div><div class="card tight" id="o3" style="margin-bottom:12px"></div><div id="o3-old"></div>';
    this.mode = this.mode || 'wi'; this.key = null;
    $('o3').onclick = (e) => { const b = e.target.closest('[data-m]'); if (b) { this.mode = b.dataset.m; this.draw(S.t); } };
    await overview.mount($('o3-old'));
    const tp = $('o3-old').querySelector(':scope > .dual, :scope > .cmpgrid'); if (tp) { tp.style.marginBottom = '12px'; $('o3p').before(tp); }
    this.draw(S.t);
  },
  kpi(ep, t) {
    const el = $('o3k'); if (!el) return;
    const f = frameAt(ep, t), d = decisionAt(ep, t), C = ep.controllers, us = C.map((c) => f.u[c]).filter((x) => x != null);
    const mx = us.length ? Math.max(...us) : null, off = S.set.mode === 'live' && !S.live?.ok;
    const box = (l, v, c = '') => `<div class="metric-box"><div class="label">${l}</div><div class="value" style="${c}">${v}</div></div>`;
    el.innerHTML = box('Max utilization', mx == null ? NR : fmt(mx, 2), mx > 1 ? 'color:#ff6b6b' : '')
      + box('At-risk controllers', d ? `${(d.at_risk || []).length} / ${C.length}` : NR)
      + box('Twin state', off ? 'UNKNOWN' : f.valid ? 'VALID' : 'INVALID', off ? '' : f.valid ? 'color:#35d39b' : 'color:#ff6b6b')
      + box('Quality score', f.quality == null ? NR : fmt(f.quality, 2))
      + box('Safe candidates', d?.funnel ? `${d.funnel.safe} / ${d.funnel.evaluated ?? d.funnel.raw}` : NR)
      + box('Auto decisions', NR);
  },
  pipe(ep, t) {
    const el = $('o3p'); if (!el) return;
    const f = frameAt(ep, t), fc = forecastAt(ep, t), d = decisionAt(ep, t), st = d?.status || '', fu = d?.funnel || {};
    const ex = d ? (ep.exec || []).find((x) => x.t === d.t) : null, ms = d?.selected, risk = d ? (d.at_risk || []).length > 0 : null;
    const dur = ex?.transaction?.duration_s, run = !!ex && dur != null && t < ex.t + dur;
    const rows = []; let halt = false;
    const step = (name, desc, go, fn) => {
      if (halt) { rows.push([name, desc, go, 'Not reached', 'mute']); return; }
      const r = fn(); rows.push([name, desc, go, r[0], r[1]]); if (r[2]) halt = true;
    };
    step('Observe', 'Collect controller and switch telemetry', 'twin', () => (f.complete == null ? ['NOT RECORDED', 'mute'] : f.complete ? ['Completed', 'ok'] : ['Incomplete', 'bad']));
    step('Synchronize & Validate', 'Build TwinState and check data quality', 'twin', () => (f.valid ? ['Valid', 'ok'] : ['Invalid: pipeline stops here', 'bad', true]));
    step('Predict', 'Forecast future controller utilization', 'forecast', () => (st === 'NOT_READY' ? ['History not ready', 'warn', true] : fc ? ['Completed', 'ok'] : ['NOT RECORDED', 'mute']));
    step('Detect Risk', 'Identify overloaded or at-risk controllers', 'forecast', () => (!d ? ['Warm-up: no decision yet', 'mute', true] : st === 'NO_RISK' || !risk ? ['No risk: pipeline ends here', 'ok', true] : ['Risk: ' + d.at_risk.map((c) => upper(c)).join(', '), 'warn']));
    step('Generate Candidates', 'Enumerate possible switch migrations', 'gate', () => (st === 'DEFERRED' ? ['Deferred: ' + (Object.keys(d.reasons || {}).join(', ') || 'no reason recorded'), 'warn', true] : fu.raw == null ? ['NOT RECORDED', 'mute'] : [`${fu.raw} candidates`, 'ok']));
    step('What-if Evaluation', 'Predict post-migration network state', 'gate', () => (fu.evaluated == null ? ['NOT RECORDED', 'mute'] : [`${fu.evaluated} evaluated`, 'ok']));
    step('Safety Gate', 'Reject unsafe or infeasible actions', 'gate', () => (fu.safe == null ? ['NOT RECORDED', 'mute'] : fu.safe === 0 ? ['0 passed: NO_MIGRATION', 'warn', true] : [`${fu.safe} passed`, 'ok']));
    step('Ranking', 'Select the best eligible action', 'gate', () => (ms ? [`${ms.switch} ${upper(ms.src)} → ${upper(ms.dst)}`, 'ok'] : ['No action selected: ' + (st || 'NO_MIGRATION'), 'warn', true]));
    step('Execute', 'Apply OpenFlow role changes', 'execution', () => (!ex ? ['No transaction recorded', 'mute', true] : run ? ['Executing', 'warn'] : ['Executed', 'ok']));
    step('Verify & Commit / Rollback', 'Validate actual migration outcome', 'execution', () => (run ? ['Pending', 'mute'] : ex.status === 'COMMITTED' ? ['Committed', 'ok'] : ex.status === 'RESTORED' ? ['Rolled back (RESTORED)', 'warn'] : ex.status === 'FAILED' ? ['Failed, rollback not confirmed', 'bad'] : [String(ex.status || 'NOT RECORDED'), 'mute']));
    step('Feedback & Calibration', 'Compare prediction with observation', 'calibration', () => (run ? ['Pending', 'mute'] : ex.actual_post?.u_dst != null ? ['Observed vs predicted recorded', 'ok'] : ['NOT RECORDED', 'mute']));
    const css = '<style>.pp{display:grid;grid-template-columns:1fr 1fr;grid-template-rows:repeat(6,auto);grid-auto-flow:column;gap:2px 22px;margin-top:8px}@media(max-width:900px){.pp{grid-template-columns:1fr;grid-template-rows:none;grid-auto-flow:row}}.pc{display:grid;grid-template-columns:24px 1fr auto;align-items:center;gap:10px;padding:5px 8px;border:1px solid transparent;border-bottom-color:var(--line);border-radius:6px;cursor:pointer;min-width:0}.pc:hover{border-color:var(--cyan)}.pc .n{width:22px;height:22px;border-radius:50%;background:var(--line);display:flex;align-items:center;justify-content:center;font-size:10px;color:var(--muted)}.pc b{font-size:12px;display:block}.pc small{display:block;font-size:10px;color:var(--muted)}body.tidy:not(.det) .pc small{display:none}.pc .tag{display:inline-block;margin:0;font-size:11px;white-space:nowrap}.pc.mute{opacity:.55}</style>';
    const cell = ([n, d_, go, txt, k], i) => `<div class="pc ${k === 'mute' ? 'mute' : ''}" data-goto="${go}" title="${esc(d_)}"><span class="n">${i + 1}</span><div><b>${esc(n)}</b><small>${esc(d_)}</small></div><span class="tag ${k === 'mute' ? '' : k}">${esc(txt)}</span></div>`;
    const html = `${css}<div class="head"><span class="title">Decision pipeline at t = ${fmt(t, 1)} s</span><span class="muted">read from the decision record; a step without a record says NOT RECORDED; click a step to open its tab</span></div><div class="pp">${rows.map(cell).join('')}</div>`;
    if (el._h !== html) { el._h = html; el.innerHTML = html; }
  },
  cur(ep, t) {
    const el = $('o3c'); if (!el) return;
    const d = decisionAt(ep, t), head = (r, tag) => `<div class="head"><span class="title">Current decision</span>${tag || ''}</div>${r}`;
    if (!d) { const h = head('<div class="muted">No decision yet (warm-up).</div>'); if (el._h !== h) { el._h = h; el.innerHTML = h; } return; }
    const fr = frameAt(ep, d.t), fu = d.funnel || {}, s = d.selected, nr = (v) => (v == null ? 'NOT RECORDED' : v), fv = (v) => (v == null ? 'NOT RECORDED' : fmt(v));
    const rj = Object.entries(d.reasons || {}).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, v]) => `${v} ${esc(k.replace(/_/g, ' ').toLowerCase())}`).join(' · ') || 'NOT RECORDED';
    const kv = (l, v) => `<div><div class="muted">${l}</div><div style="font-size:18px;font-weight:600;margin-top:2px">${v}</div></div>`;
    let h;
    if (s) {
      const sh = fu.safe != null && fu.evaluated != null ? ` It passed the Safety Gate (${fu.safe} of ${fu.evaluated} evaluated candidates passed) and ranked first.` : ' It was selected by the ranking.';
      h = head(`<div style="font-size:15px;font-weight:600;margin:6px 0 10px">Migrate ${esc(s.switch)} · ${upper(s.src)} → ${upper(s.dst)}</div><div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">${kv('Source utilization', `${fv(fr.u[s.src])} → ${fv(s.pred_src)}`)}${kv('Destination utilization', `${fv(fr.u[s.dst])} → ${fv(s.pred_dst)}`)}</div><div class="muted" style="margin-top:10px">Predicted values come from the outcome model.${sh}</div><div class="muted" style="margin-top:4px">Candidate rejection: ${rj}</div>`, `<span class="tag ok">${esc(d.status || 'SELECTED')}</span>`);
    } else if (!(d.at_risk || []).length) {
      const mx = Math.max(...ep.controllers.map((c) => fr.u[c] ?? 0));
      h = head(`<div style="font-size:15px;font-weight:600;margin:6px 0 10px">No risk detected: no migration needed</div><div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">${kv('Max utilization', fmt(mx))}${kv('At-risk controllers', '0 / ' + ep.controllers.length)}</div><div class="muted" style="margin-top:10px">No controller is at risk, so no candidates were generated.</div>`, '<span class="tag ok">NO RISK</span>');
    } else {
      const rk = (d.at_risk || [])[0];
      h = head(`<div style="font-size:15px;font-weight:600;margin:6px 0 10px">${esc(d.status || 'NO_MIGRATION')}: ownership kept</div><div style="display:grid;grid-template-columns:repeat(3,1fr);gap:10px">${kv('Source U', rk ? fmt(fr.u[rk]) : 'NOT RECORDED')}${kv('Evaluated', nr(fu.evaluated))}${kv('Safe candidates', nr(fu.safe))}</div><div class="muted" style="margin-top:10px">No action was selected, so no switch changed owner.</div><div class="muted" style="margin-top:4px">Candidate rejection: ${rj}</div>`, '<span class="tag warn">NO ACTION</span>');
    }
    if (el._h !== h) { el._h = h; el.innerHTML = h; }
  },
  draw(t) {
    const ep = S.ep, el = $('o3'); if (!ep || !el) return;
    this.kpi(ep, t); this.pipe(ep, t); this.cur(ep, t);
    const f = frameAt(ep, t), key = `${ep.episode.id}|${this.mode}|${f.i}`;
    if (key === this.key) return;
    this.key = key;
    const C = ep.controllers, p = predicted(ep, t, this.mode), obs = f.obs;
    const cell = (c, o, u) => `${o == null ? '' : o + ' sw · '}${u == null ? '—' : 'U ' + fmt(u)}`;
    const rows = C.map((c) => {
      const to = cnt(f.owner, c), oo = cnt(obs, c), po = p.own ? cnt(p.own, c) : null;
      const mism = obs && oo !== to ? ' <span class="tag bad">differs from Twin</span>' : '';
      return `<tr><td><b>${upper(c)}</b></td><td>${obs ? `${oo} sw${mism}` : 'role unavailable'}</td><td>${to} sw · U ${fmt(f.u[c])}</td><td>${p.none ? '—' : cell(c, po, p.u?.[c]) + (p.upper ? ' · upper ' + fmt(p.upper[c]) : '')}</td></tr>`;
    }).join('');
    el.innerHTML = `<div class="head"><span class="title">State of the system at t = ${fmt(t, 1)} s</span><span class="toggle" id="o3-m">${MODES.map(([k, l]) => `<button data-m="${k}" class="${this.mode === k ? 'on' : ''}">${l}</button>`).join('')}</span></div>`
      + `<table><thead><tr><th>controller</th><th>Observed (roles on the controllers)</th><th>Synchronized (Twin snapshot ${esc(f.id || '')})</th><th>Predicted: ${esc(p.label)}</th></tr></thead><tbody>${rows}</tbody></table>`
      + `<div class="muted" style="margin-top:6px">${p.none ? esc(p.none) + '. ' : ''}${p.note ? esc(p.note) + ' ' : ''}${obs ? '' : 'This replay stores no independent observed role, so the first column is unavailable and the page does not conclude that Observed equals Twin. '}Observed is the real controller view, Synchronized is the Twin copy of the same snapshot, Predicted is the selected future or what-if state; they are three different things and are not merged.</div>`;
  },
  update(t) { overview.update(t); this.draw(t); },
};
