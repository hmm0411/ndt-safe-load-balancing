// Feedback & Calibration: adds margin against observed error and the margin update history above the existing page.
import { S, seek } from '../store.js';
import { lineChart } from '../chart.js';
import { $, esc, fmt, upper } from '../util.js';
import { calibration } from './migration.js';

const NR = '<span class="tag">NOT RECORDED</span>';

export const calibV2 = {
  id: 'calibration', title: 'Feedback & Calibration', sub: calibration.sub,
  mount(root) {
    root.innerHTML = '<div class="card"><div class="head"><span class="title">Prediction vs actual outcome</span><span class="muted">one point per executed migration with an observed outcome</span></div><div id="cv-pa"></div></div><div class="card section"><div class="head"><span class="title">Error margin against observed error</span><span class="muted">one point per executed migration</span></div><div id="cv-ch"></div></div><div class="card section"><div class="head"><span class="title">Margin update history</span></div><div id="cv-tab"></div></div><div id="cv-old" class="section"></div>';
    calibration.mount($('cv-old'));
    const ep = S.ep, rows = (ep.exec || []).filter((d) => d.selected);
    const pts = rows.filter((d) => d.actual_post?.u_dst != null && d.selected.pred_dst != null);
    if (!pts.length) $('cv-ch').innerHTML = '<div class="chart-empty">No migration with an observed outcome in this episode.</div>';
    else lineChart($('cv-ch'), { x: pts.map((d) => d.t), series: [
      { name: 'margin m_U used', color: '#a56bff', values: pts.map((d) => d.selected.margin), x: pts.map((d) => d.t), width: 2 },
      { name: '|observed - predicted| U_dst', color: '#f3c24f', values: pts.map((d) => Math.abs(d.actual_post.u_dst - d.selected.pred_dst)), x: pts.map((d) => d.t), width: 2 },
    ], xLabel: 't (s)', yLabel: 'U', yMin: 0, onSeek: seek, cursor: S.t });
    const pa = $('cv-pa'), ub = (d) => d.selected.upper ?? (d.selected.margin == null ? null : d.selected.pred_dst + d.selected.margin);
    if (!pts.length) pa.innerHTML = '<div class="chart-empty">No migration with an observed outcome in this episode.</div>';
    else lineChart(pa, { x: pts.map((d) => d.t), series: [
      { name: 'Predicted upper bound', color: '#32b8ff', values: pts.map(ub), x: pts.map((d) => d.t), width: 2 },
      { name: 'Predicted U_dst', color: '#35d39b', values: pts.map((d) => d.selected.pred_dst), x: pts.map((d) => d.t), width: 2 },
      { name: 'Observed U_dst', color: '#f3a14f', values: pts.map((d) => d.actual_post.u_dst), x: pts.map((d) => d.t), width: 2 },
    ], xLabel: 't (s)', yLabel: 'U_dst', onSeek: seek, cursor: S.t });
    const fb = rows.map((d) => d.margin_feedback);
    $('cv-pa').insertAdjacentHTML('beforeend', `<div class="kpis" style="margin-top:8px"><div class="kpi"><div class="muted">Feedback updates</div><b>${fb.filter((x) => x != null).length}</b></div><div class="kpi"><div class="muted">Observed coverage</div><b>${pts.length} / ${rows.length}</b></div></div>`);
    $('cv-tab').innerHTML = rows.length ? `<table><thead><tr><th>t (s)</th><th>move</th><th class="num">m_U used</th><th class="num">predicted U_dst</th><th class="num">observed U_dst</th><th class="num">|error|</th><th>covered by margin</th><th>margin update</th></tr></thead><tbody>${rows.map((d, k) => {
      const ap = d.actual_post, e = ap?.u_dst == null ? null : Math.abs(ap.u_dst - d.selected.pred_dst), m = d.selected.margin;
      return `<tr class="click" data-seek="${d.t}"><td>${fmt(d.t, 1)}</td><td>${esc(d.selected.switch)} ${upper(d.selected.src)} → ${upper(d.selected.dst)}</td><td class="num">${fmt(m, 4)}</td><td class="num">${fmt(d.selected.pred_dst)}</td><td class="num">${ap ? fmt(ap.u_dst) : 'NOT RECORDED'}</td><td class="num">${e == null ? 'NOT RECORDED' : fmt(e, 4)}</td><td>${e == null || m == null ? NR : (e <= m ? 'yes' : 'no')}</td><td>${fb[k] ? '<span class="mono">' + esc(JSON.stringify(fb[k])).slice(0, 160) + '</span>' : NR}</td></tr>`; }).join('')}</tbody></table><div class="muted" style="margin-top:6px">The margin update column shows the recorded margin_feedback object as it is stored. If it is empty the update was not recorded for that migration.</div>` : '<div class="empty">No executed migration in this episode.</div>';
    $('cv-tab').onclick = (e) => { const r = e.target.closest('[data-seek]'); if (r) seek(+r.dataset.seek); };
  },
  update(t) { calibration.update(t); },
};
