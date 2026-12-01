// Overview (was "Dual View"): network as the twin sees it, the twin's decision at the same
// moment, U of every controller over the episode, and the episode's measured outcome.
// Compare mode puts a second method of the same workload and seed next to it, same clock.
import { S, emit, loadEpisode, metricsFor, seek, siblings } from '../store.js';
import { Topology, TOPO_LEGEND } from '../topology.js';
import { lineChart } from '../chart.js';
import { $, esc, fmt } from '../util.js';
import { bands, controllerPop, decisionPanel, execMarkers, switchPop, uSeries } from './common.js';

let views = [];

function column(ep, k, compact) {
  return `<div class="card dual-panel"><div class="panel-head"><span class="panel-tag">${esc(ep.episode.method)} · ${esc(ep.episode.workload)} · seed ${ep.episode.seed}</span>
    <span class="muted">Network at t, as the twin sees it (snapshot ${'<span class="mono" id="ov-snap-' + k + '"></span>'})</span></div>
    <div class="topo" id="ov-topo-${k}"></div>${compact ? '' : TOPO_LEGEND(ep)}</div>
    <div class="card dual-panel twin"><div class="panel-head"><span class="panel-tag cyan">DIGITAL TWIN · decision at t</span>
    <span class="muted">Forecast → candidates → Safety Gate → ranking → one action (NO_MIGRATION always included)</span></div><div id="ov-dec-${k}"></div></div>`;
}

export const overview = {
  id: 'overview', title: 'Overview', sub: 'Network as the twin sees it, the decision taken at the same moment, and what followed',
  async mount(root) {
    const ep = S.ep;
    const sibs = siblings(S.index.episodes.find((e) => e.id === ep.episode.id));
    const cmp = S.cmp;
    root.innerHTML = `<div class="card tight" style="margin-bottom:12px"><div class="inline"><span class="title">Compare with</span>
      <select class="select" id="ov-cmp"><option value="">— none (single episode) —</option>${sibs.map((e) => `<option value="${esc(e.id)}" ${cmp && cmp.episode.id === e.id ? 'selected' : ''}>${esc(e.method)} (${esc(e.id)})</option>`).join('')}</select>
      <span class="note">Same workload and seed, another method, same time line. ${sibs.length ? '' : 'No other method has this workload and seed in the loaded data.'}</span></div></div>
      ${cmp ? `<div class="cmpgrid"><div class="grid">${column(ep, 0, true)}</div><div class="grid">${column(cmp, 1, true)}</div></div>` : `<div class="dual">${column(ep, 0, false)}</div>`}
      <div class="card section"><div class="head"><span class="title">Controller utilization U over the episode</span><span class="muted">U = processed Packet-In rate / c_safe · grey band: warm-up · red band: fault window · dots: executed migrations · click to seek</span></div>
      ${cmp ? '<div class="cmpgrid"><div class="chart tall" id="ov-u-0"></div><div class="chart tall" id="ov-u-1"></div></div>' : '<div class="chart tall" id="ov-u-0"></div>'}</div>
      <div class="card section"><div class="head"><span class="title">Episode outcome (from results/campaign)</span><span class="muted">computed after warm-up by scripts/analysis/campaign_episodes.py</span></div><div id="ov-kpi"></div></div>`;
    $('ov-cmp').addEventListener('change', async (e) => {
      const entry = S.index.episodes.find((x) => x.id === e.target.value);
      S.cmp = entry ? await loadEpisode(entry) : null;
      emit('remount');
    });
    views = [ep, cmp].filter(Boolean).map((e, k) => ({
      ep: e, k,
      topo: new Topology($(`ov-topo-${k}`), e, { onCtl: (cid, ev) => controllerPop(ev, e, cid), onSw: (sid, ev) => switchPop(ev, e, sid) }),
      chart: lineChart($(`ov-u-${k}`), {
        x: e.frames.t, series: uSeries(e), refs: [{ y: 1, label: 'U = 1' }], bands: bands(e), markers: execMarkers(e),
        xLabel: 't (s)', yLabel: 'U', yMin: 0, onSeek: seek, cursor: S.t, xRange: [0, Math.max(ep.duration, cmp?.duration || 0)],
      }),
    }));
    this.kpis();
    this.update(S.t);
  },
  async kpis() {
    const rows = await Promise.all(views.map((v) => metricsFor(v.ep)));
    const host = $('ov-kpi');
    if (!host) return;
    if (!rows.some(Boolean)) { host.innerHTML = '<div class="note">No metrics row for this episode in results/campaign/episodes_*.csv (pull the results or check the results path in Settings).</div>'; return; }
    const keys = [['overload_time_s', 'Overload time M2 (s)', 0], ['max_u', 'Peak U', 2], ['mean_imbalance', 'Mean imbalance M3', 3], ['migrations', 'Migrations', 0], ['rollbacks', 'Rollbacks', 0], ['unsafe_migrations', 'Unsafe migrations', 0], ['ping_pongs', 'Ping-pongs', 0], ['decision_p95_ms', 'Decision p95 (ms)', 2]];
    if (views.length === 1) {
      host.innerHTML = `<div class="kpis">${keys.map(([k, l, d]) => `<div class="metric-box"><div class="label">${l}</div><div class="value">${fmt(rows[0][k], d)}</div></div>`).join('')}</div>`;
      return;
    }
    host.innerHTML = `<table><thead><tr><th>metric</th>${views.map((v) => `<th class="num">${esc(v.ep.episode.method)}</th>`).join('')}</tr></thead><tbody>${keys.map(([k, l, d]) => `<tr><td>${l}</td>${rows.map((r) => `<td class="num">${r ? fmt(r[k], d) : '—'}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  },
  update(t) {
    views.forEach((v) => {
      v.topo.update(t);
      decisionPanel($(`ov-dec-${v.k}`), v.ep, t, { compact: views.length > 1 });
      v.chart?.setCursor(t);
      const s = $(`ov-snap-${v.k}`);
      if (s) s.textContent = v.topo.f?.id || '—';
    });
  },
};
