// Feedback tab additions (N3, B2; Tuan 19 item 8): Before -> Predicted -> Actual for every executed migration,
// and the two margins over time: m_f (forecast, per controller) and m_U (post-migration, updated by feedback).
// All values are recorded ones: U before = the snapshot at the decision, predicted = the record, observed = actual_post.
import { S, seek, frameAt } from '../store.js';
import { lineChart, barChart } from '../chart.js';
import { $, esc, fmt, ctlColor, upper } from '../util.js';
import { bands, execMarkers } from './common.js';
import { outcomeTime } from './calibprogress.js';

const NR = '<span class="tag">NOT RECORDED</span>';
const COL = { before: '#7d8fa3', pred: '#32b8ff', upper: '#a78bfa', obs: '#f3a14f' };
const dot = (ep, c) => `<span class="cdot" style="background:${ctlColor(ep, c)}"></span>${esc(upper(c))}`;
let rows = [], ep0 = null;

export function feedbackCards(host) {
  const ep = S.ep; ep0 = ep; sig = '';
  rows = (ep.exec || []).filter((d) => d.selected).map((d, k) => {
    const f = frameAt(ep, d.t - 1e-6), s = d.selected, ap = d.actual_post || null;
    const up = s.upper ?? (s.margin == null || s.pred_dst == null ? null : s.pred_dst + s.margin);
    return { d, k, s, ap, up, bDst: f.u[s.dst], bSrc: f.u[s.src], at: outcomeTime(ep, d),
      err: ap?.u_dst == null || s.pred_dst == null ? null : ap.u_dst - s.pred_dst,
      cov: d.margin_feedback?.covered ?? (ap?.u_dst == null || up == null ? null : ap.u_dst <= up), conf: ap?.confounded };
  });
  const hasConf = rows.some((r) => r.conf != null);
  host.innerHTML = `<div class="card section"><div class="head"><span class="title">Before → Predicted → Actual, for every executed migration</span><span class="muted">before = snapshot at the decision · predicted = Û and upper bound Û + m_U · actual = first valid snapshots after the settle time</span></div>
      ${rows.length ? '<div class="chart" id="fb-bars"></div><div class="legend" id="fb-leg"></div>' : ''}<div id="fb-tab"></div></div>
    <div class="grid g2 section"><div class="card"><div class="head"><span class="title">Forecast margin m_f over time</span><span class="muted">one line per controller · adapts online (clearest in VL, oscillating load)</span></div><div class="chart" id="fb-mf"></div></div>
      <div class="card"><div class="head"><span class="title">Post-migration margin m_U</span><span class="muted">value used at each decision and value after its feedback update</span></div><div class="chart" id="fb-mu"></div><div id="fb-cov" style="margin-top:6px"></div></div></div>`;
  if (rows.length) {
    bars(S.t);
    $('fb-leg').innerHTML = [['Before (measured)', COL.before], ['Predicted Û', COL.pred], ['Upper bound Û + m_U', COL.upper], ['Actual (measured after)', COL.obs]]
      .map(([n, c]) => `<span class="lg"><i style="background:${c}"></i>${n}</span>`).join('') + '<span class="lg muted">dashed line = U 1.0</span>';
    $('fb-tab').innerHTML = `<table style="margin-top:8px"><thead><tr><th>#</th><th class="num">t (s)</th><th>move</th><th class="num">U_dst before</th><th class="num">Û_dst</th><th class="num">m_U</th><th class="num">upper</th><th class="num">U_dst actual</th><th class="num">error (actual − Û)</th><th>covered</th><th class="num">U_src before → Û_src → actual</th>${hasConf ? '<th>confounded</th>' : ''}</tr></thead><tbody>`
      + rows.map((r) => `<tr class="click" data-seek="${r.d.t}"><td>${r.k + 1}</td><td class="num">${fmt(r.d.t, 1)}</td><td>${esc(r.s.switch)} ${dot(ep, r.s.src)} → ${dot(ep, r.s.dst)}</td>
        <td class="num">${fmt(r.bDst, 3)}</td><td class="num">${fmt(r.s.pred_dst, 3)}</td><td class="num">${fmt(r.s.margin, 4)}</td><td class="num">${fmt(r.up, 3)}</td>
        <td class="num" data-o="${r.k}"></td><td class="num" data-e="${r.k}"></td><td data-c="${r.k}"></td>
        <td class="num" data-s="${r.k}"></td>${hasConf ? `<td>${r.conf == null ? '—' : r.conf ? '<span class="tag warn">yes</span>' : 'no'}</td>` : ''}</tr>`).join('') + '</tbody></table>'
      + '<div class="muted" style="margin-top:6px">A positive error means the destination ended up busier than predicted (the unsafe side); the migration is covered when the actual value stays under the upper bound. Values appear once the replay clock passes the outcome time.</div>';
    $('fb-tab').onclick = (e) => { const r = e.target.closest('[data-seek]'); if (r) seek(+r.dataset.seek); };
  } else $('fb-tab').innerHTML = '<div class="chart-empty">No executed migration in this episode.</div>';

  const F = ep.forecast, common = { bands: bands(ep), markers: execMarkers(ep), xLabel: 't (s)', onSeek: seek, cursor: S.t };
  lineChart($('fb-mf'), { ...common, x: F.t, yLabel: 'm_f', yMin: 0, empty: 'Forecast margin not recorded in this run',
    series: ep.controllers.map((c) => ({ name: upper(c), color: ctlColor(ep, c), values: F.margin?.[c] || [], width: 1.8 })) });
  const fb = rows.filter((r) => r.d.margin_feedback?.margin);
  const used = rows.filter((r) => r.s.margin != null);
  lineChart($('fb-mu'), { ...common, yLabel: 'm_U', yMin: 0, fmtY: (v) => fmt(v, 4), x: used.map((r) => r.d.t), empty: 'm_U not recorded (no executed migration)',
    xRange: [ep.frames.t[0], ep.frames.t[ep.frames.t.length - 1]],
    series: [
      { name: 'm_U used at the decision', color: COL.upper, values: used.map((r) => r.s.margin), x: used.map((r) => r.d.t), width: 2 },
      { name: 'm_U after the feedback update', color: '#35d39b', values: fb.map((r) => r.d.margin_feedback.margin.value), x: fb.map((r) => r.at ?? r.d.t), width: 2 },
    ] });
  const withObs = rows.filter((r) => r.cov != null), cov = withObs.filter((r) => r.cov).length;
  $('fb-cov').innerHTML = rows.length ? `<b>${cov} of ${withObs.length}</b> observed migrations stayed under Û + m_U${withObs.length ? ` (${fmt(100 * cov / withObs.length, 1)}%)` : ''}${fb.length ? ` · ${fb.length} feedback updates · m_U ${fmt(fb[0].d.margin_feedback.margin.initial, 4)} → ${fmt(fb[fb.length - 1].d.margin_feedback.margin.value, 4)}` : ''}.` : '';
  updateFeedback(S.t);
}

let sig = '';
function bars(t) {
  const el = $('fb-bars'); if (!el || !rows.length) return;
  const show = rows.map((r) => !(r.at != null && t < r.at - 1e-6)), k = show.join();
  if (k === sig && el.firstChild) return; sig = k;
  barChart(el, { cats: rows.map((r) => `#${r.k + 1} ${r.s.switch}→${upper(r.s.dst)}`), yLabel: 'U of the destination', fmtY: (v) => fmt(v, 2), refs: [{ y: 1 }], groups: [
    { name: 'Before (measured)', color: COL.before, values: rows.map((r) => r.bDst) },
    { name: 'Predicted Û', color: COL.pred, values: rows.map((r) => r.s.pred_dst) },
    { name: 'Upper bound Û + m_U', color: COL.upper, values: rows.map((r) => r.up) },
    { name: 'Actual (measured after)', color: COL.obs, values: rows.map((r, i) => (show[i] ? r.ap?.u_dst ?? null : null)) },
  ] });
}

export function updateFeedback(t) {
  if (S.ep !== ep0) return;
  bars(t);
  const pend = (r) => r.at != null && t < r.at - 1e-6;
  rows.forEach((r) => {
    const set = (k, html) => { const el = document.querySelector(`#fb-tab [data-${k}="${r.k}"]`); if (el) el.innerHTML = html; };
    if (pend(r)) { ['o', 'e', 'c', 's'].forEach((k) => set(k, `<span class="muted">pending · t ≈ ${fmt(r.at, 1)} s</span>`)); return; }
    set('o', r.ap?.u_dst == null ? NR : fmt(r.ap.u_dst, 3));
    set('e', r.err == null ? '—' : `<span class="${r.err > 0 ? 'yellow' : ''}">${r.err > 0 ? '+' : ''}${fmt(r.err, 3)}</span>`);
    set('c', r.cov == null ? '—' : r.cov ? '<span class="tag ok">yes</span>' : '<span class="tag bad">no</span>');
    set('s', `${fmt(r.bSrc, 2)} → ${fmt(r.s.pred_src, 2)} → ${r.ap?.u_src == null ? '—' : fmt(r.ap.u_src, 2)}`);
  });
}
