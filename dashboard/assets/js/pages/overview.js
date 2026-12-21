// Overview (was "Dual View"): network as the twin sees it, the twin's decision at the same
// moment, U of every controller over the episode, and the episode's measured outcome.
// Compare mode puts a second method of the same workload and seed next to it, same clock.
import { S, emit, frameAt, loadEpisode, metricsFor, saveSettings, seek, siblings } from '../store.js';
import { TreeTopology } from '../tree.js';
import { glance } from '../glance.js';
import { Topology, TOPO_LEGEND } from '../topology.js';
import { lineChart } from '../chart.js';
import { $, esc, fmt } from '../util.js';
import { bands, controllerPop, decisionPanel, execMarkers, switchPop, uSeries } from './common.js';

let views = [];

function column(ep, k, compact) {
  return `<div class="card dual-panel"><div class="panel-head"><span class="panel-tag">REAL NETWORK · SDN · ${esc(ep.episode.method)} · ${esc(ep.episode.workload)} · seed ${ep.episode.seed}</span>
    <span class="muted">${ep.live || ep.frames.obs ? 'Roles observed on the controllers (MASTER) and Packet-In at t · red ring = differs from the Twin' : 'Ownership and Packet-In at t (this recording has no observed roles, so it equals the Twin)'} (snapshot ${'<span class="mono" id="ov-snap-' + k + '"></span>'})</span></div>
    ${k === 0 ? `<div class="inline" style="margin:6px 14px 0"><span class="title">Topology view</span><div class="toggle" id="ov-tv">${[['tree', 'Tree (lines)'], ['cols', 'Columns']].map(([v, l]) => `<button data-v="${v}" class="${(S.set.topoView || 'tree') === v ? 'on' : ''}">${l}</button>`).join('')}</div><span class="title" style="margin-left:14px">Data flow</span><div class="toggle" id="ov-fl">${[['all', 'Controller + switch'], ['switch', 'Switch only'], ['off', 'Off']].map(([v, l]) => `<button data-f="${v}" class="${(S.set.flowMode || (S.set.flow === false ? 'off' : 'all')) === v ? 'on' : ''}">${l}</button>`).join('')}</div></div>` : ''}
    <div class="topo" id="ov-topo-${k}"></div>${compact ? '' : (S.set.topoView === 'cols' ? TOPO_LEGEND(ep) : TOPO_LEGEND(ep).replace('A switch moves to another column when its owner changes; the arc marks the last executed migration.', 'Each switch keeps its place and its line moves to the new owner after a migration; the white line marks the last executed migration. Line width ~ Packet-In rate. Moving dots: Packet-In sent by the switch to its controller (more dots = higher rate).'))}</div>
    <div class="card dual-panel twin"><div class="panel-head"><span class="panel-tag cyan">DIGITAL TWIN · state and predictive layer</span>
    <span class="muted">Forecast → candidates → Safety Gate → ranking → one action (NO_MIGRATION always included)</span></div><div class="topo" id="ov-ttopo-${k}"></div>${compact ? `<div id="ov-dec-${k}"></div>` : '<div class="note" style="margin:10px 14px">Dashed lines and hollow dots: the twin mirror of the same snapshot. Cyan dashed arrow: the action chosen at this decision, with its final status.</div>'}</div>${compact ? '' : `</div><div class="dual" style="grid-template-columns:1fr 1fr;margin-top:14px"><div class="card dual-panel"><div class="panel-head"><span class="panel-tag cyan">DIGITAL TWIN · decision at t</span><span class="muted">Forecast → candidates → Safety Gate → ranking → one action</span></div><div id="ov-dec-${k}"></div></div>`}
    <div class="card dual-panel"><div class="panel-head"><span class="panel-tag cyan">TWIN STATE · at t</span><span class="muted">Hard Gate = Fresh and Complete and Consistent, then the Quality Score</span></div><div id="ov-tw-${k}"></div></div>`;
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
      ${cmp ? `<div class="cmpgrid"><div class="grid">${column(ep, 0, true)}</div><div class="grid">${column(cmp, 1, true)}</div></div>` : `<div class="dual" style="grid-template-columns:1fr 1fr">${column(ep, 0, false)}</div>`}
      ${cmp ? '' : glance.html(ep)}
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
      ttopo: new (S.set.topoView === 'cols' ? Topology : TreeTopology)($(`ov-ttopo-${k}`), e, { twin: true, onCtl: (cid, ev) => controllerPop(ev, e, cid), onSw: (sid, ev) => switchPop(ev, e, sid) }),
      topo: new (S.set.topoView === 'cols' ? Topology : TreeTopology)($(`ov-topo-${k}`), e, { onCtl: (cid, ev) => controllerPop(ev, e, cid), onSw: (sid, ev) => switchPop(ev, e, sid) }),
      chart: lineChart($(`ov-u-${k}`), {
        x: e.frames.t, series: uSeries(e), refs: [{ y: 1, label: 'U = 1' }], bands: bands(e), markers: execMarkers(e),
        xLabel: 't (s)', yLabel: 'U', yMin: 0, onSeek: seek, cursor: S.t, xRange: [0, Math.max(ep.duration, cmp?.duration || 0)],
      }),
    }));
    $('ov-tv')?.addEventListener('click', (e) => { const b = e.target.closest('[data-v]'); if (b) { S.set.topoView = b.dataset.v; saveSettings(); emit('remount'); } });
    $('ov-fl')?.addEventListener('click', (e) => { const b = e.target.closest('[data-f]'); if (b) { S.set.flowMode = b.dataset.f; saveSettings(); emit('remount'); } });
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
      const r0 = rows[0], by = Object.fromEntries(keys.map((x) => [x[0], x]));
      const tone = (k) => { const v = r0[k]; if (v == null || v === '' || Number.isNaN(+v)) return ''; if (k === 'unsafe_migrations') return +v > 0 ? 'bad' : 'ok'; if (['rollbacks', 'ping_pongs', 'overload_time_s'].includes(k)) return +v > 0 ? 'warn' : 'ok'; return k === 'max_u' ? (+v > 1 ? 'warn' : 'ok') : ''; };
      const tile = (k) => `<div class="oc-tile ${tone(k)}"><div class="oc-l">${by[k][1]}</div><div class="oc-v">${fmt(r0[k], by[k][2])}</div></div>`;
      const grp = (t, ks) => `<div class="oc-sec">${t}</div><div class="oc-grid">${ks.map(tile).join('')}</div>`;
      host.innerHTML = grp('Load and latency', ['overload_time_s', 'max_u', 'mean_imbalance', 'decision_p95_ms']) + grp('Migration', ['migrations', 'rollbacks', 'unsafe_migrations', 'ping_pongs']);
      return;
    }
    host.innerHTML = `<table><thead><tr><th>metric</th>${views.map((v) => `<th class="num">${esc(v.ep.episode.method)}</th>`).join('')}</tr></thead><tbody>${keys.map(([k, l, d]) => `<tr><td>${l}</td>${rows.map((r) => `<td class="num">${r ? fmt(r[k], d) : '—'}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  },
  update(t) {
    views.forEach((v) => {
      v.topo.update(t); v.ttopo.update(t); if (views.length === 1) glance.update(v.ep, t);
      decisionPanel($(`ov-dec-${v.k}`), v.ep, t, { compact: views.length > 1 });
      const tw = $(`ov-tw-${v.k}`), fr = frameAt(v.ep, t), yn = (b) => `<span class="pill ${b ? 'ok' : 'bad'}">${b ? 'YES' : 'NO'}</span>`;
      if (tw) tw.innerHTML = `<div class="kv"><span>snapshot valid (Hard Gate)</span><b>${yn(fr.valid)}</b><span>fresh</span><b>${yn(fr.fresh)}</b><span>complete</span><b>${yn(fr.complete)}</b><span>consistent</span><b>${yn(fr.consistent)}</b><span>Quality Score</span><b>${fr.quality == null ? '<span class="muted">not recorded</span>' : fmt(fr.quality, 2)}</b><span>twinning rate</span><b>${fr.twinning == null ? '<span class="muted">not recorded</span>' : fmt(fr.twinning, 2)}</b></div><div class="btns" style="margin-top:6px"><button class="btn" data-goto="twin">Open Digital Twin →</button></div>`;
      if (v.ep.live && Date.now() - (v.cd || 0) > 2000) {
        v.cd = Date.now();
        v.chart = lineChart($(`ov-u-${v.k}`), { x: v.ep.frames.t, series: uSeries(v.ep), refs: [{ y: 1, label: 'U = 1' }], bands: bands(v.ep), markers: execMarkers(v.ep),
          xLabel: 't (s)', yLabel: 'U', yMin: 0, onSeek: seek, cursor: t, xRange: [0, Math.max(v.ep.duration, 1)] });
        const tag = document.querySelector('.dual-panel .panel-tag'), e = v.ep.episode;
        if (v.k === 0 && tag && e.method !== 'live') tag.textContent = `REAL NETWORK · SDN · ${e.method} · ${e.workload} · seed ${e.seed}`;
      }
      v.chart?.setCursor(t);
      const s = $(`ov-snap-${v.k}`);
      if (s) s.textContent = v.topo.f?.id || '—';
    });
  },
};
