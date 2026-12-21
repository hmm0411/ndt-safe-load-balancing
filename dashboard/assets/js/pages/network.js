// Controllers, Switches and Digital Twin pages.
import { S, emit, frameAt, forecastAt, seek } from '../store.js';
import { lineChart } from '../chart.js';
import { $, ctlColor, esc, fmt, pct, uClass, upper } from '../util.js';
import { bands, execMarkers, switchPop } from './common.js';
import { capacityCard } from './capacity.js';

const emph = (ep, field) => ep.controllers.map((c) => ({
  name: c.toUpperCase(), color: ctlColor(ep, c), values: ep.frames[field][c],
  width: S.sel.ctl === c ? 3 : 1.6, opacity: S.sel.ctl && S.sel.ctl !== c ? 0.35 : 1,
}));

export const controllers = {
  id: 'controllers', title: 'Controllers', sub: 'Load, Packet-In rate and response time of every controller over the episode',
  mount(root) {
    const ep = S.ep;
    root.innerHTML = `<div class="grid g4" id="ct-cards"></div>
      <div class="card section"><div class="head"><span class="title">Utilization U</span><span class="muted">click a card to highlight a controller · click the chart to seek · U is based on processed Packet-In, not CPU or offered load</span></div><div class="chart xl" id="ct-u"></div></div>
      <div class="grid g2 section"><div class="card"><div class="head"><span class="title">Processed Packet-In rate (pps)</span></div><div class="chart" id="ct-pps"></div></div>
      <div class="card"><div class="head"><span class="title">Response time p95 (ms)</span><span class="muted">not a validated QoS latency</span></div><div class="chart" id="ct-rt"></div><div class="note" style="margin-top:6px">The v1 report states that R95 did not pass the isolation criterion, so this curve is shown as recorded and is not used as a QoS claim.</div></div></div>`;
    const common = { x: ep.frames.t, bands: bands(ep), markers: execMarkers(ep), xLabel: 't (s)', onSeek: seek, cursor: S.t };
    this.charts = [
      lineChart($('ct-u'), { ...common, series: emph(ep, 'u'), refs: [{ y: 1, label: 'U = 1 (overload)' }, { y: S.set.warnU, label: `warning ${S.set.warnU}` }], yLabel: 'U', yMin: 0 }),
      lineChart($('ct-pps'), { ...common, series: emph(ep, 'pps'), refs: ep.controllers.length ? [{ y: Math.max(...Object.values(ep.capacity)), label: 'c_safe' }] : [], yLabel: 'pps', yMin: 0 }),
      lineChart($('ct-rt'), { ...common, series: emph(ep, 'rt_p95'), yLabel: 'ms', yMin: 0, empty: 'Response p95 not recorded in this run' }),
    ];
    $('ct-cards').addEventListener('click', (e) => {
      const c = e.target.closest('[data-c]');
      if (!c) return;
      S.sel.ctl = S.sel.ctl === c.dataset.c ? null : c.dataset.c;
      emit('remount');
    });
    root.insertAdjacentHTML('beforeend', '<div id="ct-cap"></div>');
    capacityCard($('ct-cap'));
    this.update(S.t);
  },
  update(t) {
    const ep = S.ep, f = frameAt(ep, t), fc = forecastAt(ep, t);
    $('ct-cards').innerHTML = ep.controllers.map((c) => {
      const u = f.u[c], cls = uClass(u, S.set.warnU), owned = f.owner.filter((o) => o === c).length;
      return `<div class="card ctrl" data-c="${c}" style="cursor:pointer;border-left:3px solid ${ctlColor(ep, c)};${S.sel.ctl === c ? 'box-shadow:0 0 0 1px #fff inset' : ''}">
        <div class="head"><span class="title">${upper(c)}</span><span class="pill ${cls}">${cls === 'bad' ? 'OVERLOAD' : cls === 'warn' ? 'HIGH' : 'OK'}</span></div>
        <div class="load ${cls === 'bad' ? 'red' : cls === 'warn' ? 'yellow' : 'green'}">${fmt(u)}</div>
        <div class="bar ${cls}"><i style="width:${Math.min(100, 100 * (u || 0))}%"></i></div>
        <div class="row"><span>Packet-In</span><b>${fmt(f.pps[c], 0)} / ${fmt(ep.capacity[c], 0)} pps</b></div>
        <div class="row"><span>Switches</span><b>${owned}</b></div><div class="row"><span>Response p95</span><b>${fmt(f.rt[c], 1)} ms</b></div>
        <div class="row"><span>Forecast Û + m_f</span><b>${fc ? `${fmt(fc.uHat[c])} + ${fmt(fc.margin[c], 3)} = ${fmt(fc.upper[c])}` : '—'}</b></div></div>`;
    }).join('');
    this.charts.forEach((c) => c?.setCursor(t));
  },
};

export const switches = {
  id: 'switches', title: 'Switches', sub: 'Ownership and control load of each switch; the selected switch over time',
  mount(root) {
    root.innerHTML = `<div class="grid g2"><div class="card"><div class="head"><span class="title">Switches at t</span><span class="muted">sorted by Packet-In rate · moved = owner differs from t = 0 · click a row</span></div><div style="max-height:620px;overflow:auto"><table><thead><tr><th>switch</th><th>owner</th><th class="num">Packet-In (pps)</th><th class="num">share of owner</th><th class="num">migrations</th></tr></thead><tbody id="sw-body"></tbody></table></div></div>
      <div class="card"><div class="head"><span class="title" id="sw-title">Select a switch</span></div><div class="chart tall" id="sw-chart"></div><div id="sw-moves" class="small" style="margin-top:8px"></div></div></div>`;
    $('sw-body').addEventListener('click', (e) => {
      const r = e.target.closest('[data-s]');
      if (r) { S.sel.sw = r.dataset.s; this.chart(); this.update(S.t); }
    });
    if (!S.sel.sw) S.sel.sw = S.ep.exec[0]?.selected?.switch || S.ep.switches[0];
    this.chart();
    this.update(S.t);
  },
  chart() {
    const ep = S.ep, j = ep.switches.indexOf(S.sel.sw);
    if (j < 0) return;
    const moves = ep.exec.filter((d) => d.selected?.switch === S.sel.sw);
    $('sw-title').textContent = `${S.sel.sw}: Packet-In rate over the episode`;
    this.c = lineChart($('sw-chart'), {
      x: ep.frames.t, series: [{ name: S.sel.sw, color: 'var(--cyan)', values: ep.frames.sw_pps.map((r) => r[j]) }],
      bands: bands(ep), markers: moves.map((d) => ({ x: d.t, color: d.status === 'COMMITTED' ? 'var(--green)' : 'var(--yellow)' })),
      xLabel: 't (s)', yLabel: 'pps', yMin: 0, onSeek: seek, cursor: S.t,
      hoverExtra: (x) => { const f = frameAt(ep, x); return `<div class="k">owner ${upper(f.owner[j])}</div>`; },
    });
    $('sw-moves').innerHTML = moves.length ? moves.map((d) => `<a class="link" href="#" data-seek="${d.t}">t = ${fmt(d.t, 0)} s: ${upper(d.selected.src)} → ${upper(d.selected.dst)} (${d.status})</a>`).join(' · ') : '<span class="muted">Not migrated in this episode.</span>';
  },
  update(t) {
    const ep = S.ep, f = frameAt(ep, t), f0 = frameAt(ep, 0);
    const count = {};
    ep.exec.forEach((d) => { if (d.t <= t && d.status === 'COMMITTED') count[d.selected.switch] = (count[d.selected.switch] || 0) + 1; });
    const rows = ep.switches.map((s, j) => ({ s, j, own: f.owner[j], pps: f.swPps[j] })).sort((a, b) => (b.pps || 0) - (a.pps || 0));
    $('sw-body').innerHTML = rows.map((r) => `<tr class="click ${S.sel.sw === r.s ? 'cur' : ''}" data-s="${r.s}"><td class="mono">${r.s}${f0.owner[r.j] !== r.own ? ' <span class="tag warn">moved</span>' : ''}</td>
      <td><span class="cdot" style="background:${ctlColor(ep, r.own)}"></span>${upper(r.own)}</td><td class="num">${fmt(r.pps, 1)}</td>
      <td class="num">${r.own && f.pps[r.own] ? pct((r.pps || 0) / f.pps[r.own]) : '—'}</td><td class="num">${count[r.s] || ''}</td></tr>`).join('');
    this.c?.setCursor(t);
  },
};

const FLAGS = [['valid', 'Valid (all three)'], ['fresh', 'Fresh'], ['complete', 'Complete'], ['consistent', 'Consistent']];

export const twin = {
  id: 'twin', title: 'Digital Twin', sub: 'Is the twin state usable? Valid = Fresh ∧ Complete ∧ Consistent; the Hard Gate needs Valid',
  mount(root) {
    const ep = S.ep, F = ep.frames, T = ep.duration || 1;
    const strip = (key) => {
      let html = '', start = 0;
      for (let i = 1; i <= F.t.length; i++) {
        if (i === F.t.length || F[key][i] !== F[key][start]) {
          const x0 = F.t[start], x1 = i < F.t.length ? F.t[i] : T, v = F[key][start];
          html += `<i title="${key} ${v} · ${fmt(x0, 0)}–${fmt(x1, 0)} s" style="width:${(100 * (x1 - x0)) / T}%;background:${v === true ? '#1f6f55' : v === false ? '#a0383d' : '#2a3b4e'}"></i>`;
          start = i;
        }
      }
      const bad = F[key].filter((v) => v === false).length;
      return `<div class="seg"><span>${FLAGS.find((f) => f[0] === key)[1]}<br><span class="muted">${bad} snapshots false</span></span><div class="strip" data-k="${key}">${html}<b class="cur" style="position:absolute;top:-2px;bottom:-2px;width:2px;background:#fff"></b></div></div>`;
    };
    root.innerHTML = `<div class="grid g4" id="tw-cards"></div>
      <div class="card section"><div class="head"><span class="title">Validity over the episode</span><span class="muted">green true · red false · click a strip to seek</span></div>${FLAGS.map((f) => strip(f[0])).join('')}
      <div class="note" style="margin-top:8px">Fresh: every source is newer than the freshness limit. Complete: every expected controller and switch reported. Consistent: the ownership seen by the controllers matches the orchestrator. Decisions are taken only on a Valid snapshot (Hard Gate); the quality score below adds detail but never replaces Valid.</div></div>
      <div class="card section"><div class="head"><span class="title">Twinning rate and quality score</span></div><div class="chart tall" id="tw-q"></div></div>`;
    root.querySelectorAll('.strip').forEach((s) => s.addEventListener('click', (e) => {
      const r = s.getBoundingClientRect();
      seek(((e.clientX - r.left) / r.width) * T);
    }));
    this.c = lineChart($('tw-q'), {
      x: F.t, series: [{ name: 'twinning rate', color: 'var(--cyan)', values: F.twinning_rate }, { name: 'quality score', color: 'var(--purple)', values: F.quality_score }],
      bands: bands(ep), y: [0, 1.05], xLabel: 't (s)', onSeek: seek, cursor: S.t,
    });
    this.update(S.t);
  },
  update(t) {
    const ep = S.ep, f = frameAt(ep, t), T = ep.duration || 1;
    const card = (l, v, ok) => `<div class="card"><div class="head"><span class="title">${l}</span></div><div class="load ${ok ? 'green' : 'red'}">${v}</div></div>`;
    $('tw-cards').innerHTML = card('Valid', f.valid ? 'YES' : 'NO', f.valid) + card('Snapshot', `<span class="mono" style="font-size:13px">${esc(f.id || '—')}</span>`, true)
      + card('Twinning rate', fmt(f.twinning, 3), (f.twinning ?? 0) >= 0.95) + card('Quality score', fmt(f.quality, 3), (f.quality ?? 0) >= 0.8);
    document.querySelectorAll('#page .strip .cur').forEach((b) => { b.style.left = `${(100 * t) / T}%`; });
    this.c?.setCursor(t);
  },
};

