// Method Comparison (N5, Tuan 19 item 10).
//  * Single episode: up to 5 methods on the same workload and seed, one clock: max U over time and the episode metrics
//    (results/campaign/episodes_<scenario>.csv, the files Chapter 5 uses).
//  * Campaign summary: per workload, median and min-max over seeds of one metric (results/campaign/<B|B2|C>/summary.csv).
//  * v1 report: the old aggregate view, kept for traceability.
import { S, loadEpisode, metricsFor, siblings, seek } from '../store.js';
import { $, esc, fmt, getText, parseCSV } from '../util.js';
import { barChart, lineChart } from '../chart.js';
import { R1 } from '../report_v1.js';

const MCOL = { full: '#32b8ff', static: '#7d8fa3', threshold: '#f39a52', forecast_only: '#a78bfa', ndt_no_feedback: '#35d39b',
  full_analytical: '#f2a600', full_no_cooldown: '#e76624', full_random_rank: '#b6c4d3', full_zero_margin: '#ff6b6b', full_rk3: '#00a888', full_cv2: '#338ced' };
const col = (m, i) => MCOL[m] || ['#9aabbd', '#5d6f84', '#cfe3f5'][i % 3];
const MET = { overload_time_s: ['M2 overload time (s)', 1], overload_exposure_us: ['Overload exposure (U·s)', 3], max_u: ['Peak U', 3], mean_imbalance: ['Imbalance M3', 4],
  migrations: ['Migrations', 0], unsafe_migrations: ['Unsafe migrations S1', 0], ping_pongs: ['Ping-pong', 0], decision_p95_ms: ['Decision P95 (ms)', 2] };
const CAMP = { B: '4C40S · Full vs baselines (B)', B2: '2C20S · Full vs baselines (B2)', C: '4C40S · ablations of Full (C)' };
const card = (t, body, sub = '') => `<div class="card section"><div class="head"><span class="title">${esc(t)}</span>${sub ? `<span class="muted">${sub}</span>` : ''}</div>${body}</div>`;

export const compare = {
  id: 'compare', title: 'Method Comparison', sub: 'Up to 5 methods on one workload and seed, or the campaign summary over seeds (4C40S and 2C20S)',
  mount(root) {
    this.mode = this.mode || 'ep';
    const tabs = `<div class="card tight"><div class="inline"><span class="title">Mode</span><div class="toggle" id="c-mode">${[['ep', 'Single episode'], ['camp', 'Campaign summary'], ['v1', 'v1 report']].map(([k, l]) => `<button data-m="${k}" class="${this.mode === k ? 'on' : ''}">${l}</button>`).join('')}</div></div></div>`;
    root.innerHTML = `${tabs}<div id="c-body"></div>`;
    $('c-mode').onclick = (e) => { const b = e.target.closest('[data-m]'); if (b) { this.mode = b.dataset.m; this.mount(root); } };
    if (this.mode === 'ep') this.episodes($('c-body'));
    else if (this.mode === 'camp') this.campaign($('c-body'));
    else this.v1($('c-body'));
  },

  async episodes(host) {
    const ep = S.ep;
    if (!ep || ep.live || !S.index) { host.innerHTML = card('Single episode', '<div class="muted">Open a recorded episode (Data = Replay) to compare methods on its workload and seed.</div>'); return; }
    const me = S.index.episodes.find((e) => e.id === ep.episode.id);
    const all = [me, ...siblings(me).filter((e) => e.scenario === me.scenario || e.controllers === me.controllers)].filter(Boolean);
    const byM = new Map(); all.forEach((e) => { const k = `${e.method}|${e.scenario}`; if (!byM.has(k)) byM.set(k, e); });
    const opts = [...byM.values()];
    if (!this.sel || this.selFor !== me.id) {
      this.selFor = me.id;
      const pref = ['full', 'static', 'threshold', 'forecast_only', 'ndt_no_feedback'];
      this.sel = [me.id, ...opts.filter((e) => e.id !== me.id && e.scenario === me.scenario).sort((a, b) => pref.indexOf(a.method) - pref.indexOf(b.method)).map((e) => e.id)].slice(0, 5);
    }
    host.innerHTML = card(`Same workload and seed: ${esc(me.workload)} · seed ${esc(me.seed)} · ${me.controllers}C${me.switches}S`,
      `<div class="inline" style="flex-wrap:wrap;gap:8px" id="c-pick">${opts.map((e) => `<label class="tag" style="cursor:pointer;padding:4px 8px"><input type="checkbox" data-id="${esc(e.id)}" ${this.sel.includes(e.id) ? 'checked' : ''}> <span class="cdot" style="background:${col(e.method, 0)}"></span>${esc(e.method)} <span class="muted">${esc(e.scenario)}</span></label>`).join('')}</div>
      <div class="muted" style="margin-top:6px">Pick up to 5 (${opts.length} recorded). The open episode is always included.</div>`)
      + card('Highest U over the controllers, all picked methods on one clock', '<div class="chart tall" id="c-u"></div><div class="legend" id="c-leg"></div>', 'measured; dashed line = U 1 · click to move the replay clock')
      + card('Episode metrics', '<div id="c-tab">Loading…</div>', 'results/campaign/episodes_&lt;scenario&gt;.csv');
    $('c-pick').onchange = (e) => {
      const id = e.target.dataset.id; if (!id) return;
      if (e.target.checked) { if (this.sel.length >= 5) { e.target.checked = false; return; } this.sel.push(id); } else if (id !== me.id) this.sel = this.sel.filter((x) => x !== id); else e.target.checked = true;
      this.episodes(host);
    };
    const entries = this.sel.map((id) => opts.find((e) => e.id === id)).filter(Boolean);
    const eps = await Promise.all(entries.map((e) => (e.id === me.id ? ep : loadEpisode(e).catch(() => null))));
    if (S.ep !== ep) return;
    const series = eps.map((x, i) => x && { name: entries[i].method + (entries[i].scenario !== me.scenario ? ` (${entries[i].scenario})` : ''), color: col(entries[i].method, i), x: x.frames.t,
      values: x.frames.t.map((_, j) => { let m = null; x.controllers.forEach((c) => { const v = x.frames.u[c][j]; if (v != null && (m == null || v > m)) m = v; }); return m; }), width: entries[i].id === me.id ? 2.4 : 1.6 }).filter(Boolean);
    lineChart($('c-u'), { series, refs: [{ y: 1 }], yLabel: 'max U', yMin: 0, xLabel: 't (s)', onSeek: seek, cursor: S.t });
    $('c-leg').innerHTML = series.map((s) => `<span class="lg"><i style="background:${s.color}"></i>${esc(s.name)}</span>`).join('');
    const rows = await Promise.all(eps.map((x) => (x ? metricsFor(x) : null)));
    $('c-tab').innerHTML = `<table><thead><tr><th>method</th>${Object.values(MET).map(([l]) => `<th class="num">${esc(l)}</th>`).join('')}<th></th></tr></thead><tbody>${entries.map((e, i) => {
      const r = rows[i];
      return `<tr><td><span class="cdot" style="background:${col(e.method, i)}"></span><b>${esc(e.method)}</b> <span class="muted">${esc(e.scenario)}</span></td>${Object.entries(MET).map(([k, [, d]]) => `<td class="num">${r && r[k] !== '' && r[k] != null ? fmt(Number(r[k]), d) : '<span class="muted">—</span>'}</td>`).join('')}<td>${e.id === me.id ? '<span class="tag">open</span>' : `<button class="btn" data-open="${esc(e.id)}">open</button>`}</td></tr>`;
    }).join('')}</tbody></table><div class="muted" style="margin-top:6px">One episode per method: a single seed is an example, not evidence; the Campaign summary aggregates the 10 seeds.</div>`;
    $('c-tab').onclick = (ev) => {
      const b = ev.target.closest('[data-open]'); if (!b) return;
      const u = new URL(location.href); u.searchParams.set('ep', b.dataset.open); u.searchParams.set('t', String(Math.round(S.t))); u.hash = 'overview'; location.href = u.toString();
    };
  },

  async campaign(host) {
    this.camp = this.camp || (S.ep?.controllers?.length === 2 ? 'B2' : 'B'); this.met = this.met || 'overload_time_s';
    host.innerHTML = `<div class="card tight"><div class="inline" style="flex-wrap:wrap"><span class="title">Campaign</span><div class="toggle" id="c-camp">${Object.entries(CAMP).map(([k, l]) => `<button data-k="${k}" class="${k === this.camp ? 'on' : ''}">${esc(l)}</button>`).join('')}</div>
      <select class="select" id="c-met">${Object.entries(MET).map(([k, [l]]) => `<option value="${k}" ${k === this.met ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></div></div>`
      + card('Per workload: median, bar = min–max over 10 seeds', '<div class="legend" id="c-cleg"></div><div class="chart tall" id="c-cc"></div>', `results/campaign/${this.camp}/summary.csv`)
      + card('Table', '<div id="c-ct">Loading…</div>');
    $('c-camp').onclick = (e) => { const b = e.target.closest('[data-k]'); if (b) { this.camp = b.dataset.k; this.campaign(host); } };
    $('c-met').onchange = () => { this.met = $('c-met').value; this.campaign(host); };
    let rows;
    try { rows = parseCSV(await getText(`${S.set.results}campaign/${this.camp}/summary.csv`)); } catch (e) { $('c-cc').innerHTML = `<div class="empty">Cannot read results/campaign/${esc(this.camp)}/summary.csv (${esc(e.message)})</div>`; $('c-ct').innerHTML = ''; return; }
    const sub = rows.filter((r) => r.metric === this.met), [label, dg] = MET[this.met];
    const methods = [...new Set(sub.map((r) => r.method))].sort((a, b) => (a === 'full' ? -1 : b === 'full' ? 1 : a.localeCompare(b)));
    const wl = [...new Set(sub.map((r) => r.workload))];
    const get = (m, w, k) => { const r = sub.find((x) => x.method === m && x.workload === w); return r && r[k] !== '' ? Number(r[k]) : null; };
    const groups = methods.map((m, i) => ({ name: m, color: col(m, i), values: wl.map((w) => get(m, w, 'median')), lo: wl.map((w) => get(m, w, 'min')), hi: wl.map((w) => get(m, w, 'max')) }));
    $('c-cleg').innerHTML = groups.map((g) => `<span class="lg"><i style="background:${g.color}"></i>${esc(g.name)}</span>`).join('');
    barChart($('c-cc'), { cats: wl, groups, yLabel: label, fmtY: (v) => fmt(v, Math.abs(v) < 10 ? Math.max(1, dg) : 0) });
    $('c-ct').innerHTML = `<table><thead><tr><th>workload</th>${methods.map((m) => `<th class="num">${esc(m)}</th>`).join('')}</tr></thead><tbody>${wl.map((w) => `<tr><td>${esc(w)}</td>${methods.map((m) => { const v = get(m, w, 'median'); return `<td class="num">${v == null ? '—' : `${fmt(v, dg)} <span class="muted">[${fmt(get(m, w, 'min'), dg)}, ${fmt(get(m, w, 'max'), dg)}]</span>`}</td>`; }).join('')}</tr>`).join('')}</tbody></table>
      <div class="muted" style="margin-top:6px">median [min, max] over the seeds of each workload. Paired tests are on the Evaluation Results page (RQ2, RQ4).</div>`;
  },

  v1(host) {
    this.m = this.m ?? 0;
    const d = R1.rq2;
    host.innerHTML = card('Metric across methods, 4C40S (v1 report: median over workload medians)', `<select class="select" id="c-sel">${d.t11.map((r, i) => `<option value="${i}" ${i === this.m ? 'selected' : ''}>${esc(r[0])}</option>`).join('')}</select><div class="chart" id="c-ch"></div><div class="muted">${esc(R1.src)}, Table 11. Kept for traceability; the numbers of the thesis are in Campaign summary and Evaluation Results v2.</div>`);
    const draw = () => { const r = d.t11[this.m]; barChart($('c-ch'), { cats: d.methods, yLabel: r[0], fmtY: (v) => fmt(v, 3), groups: [{ name: r[0], color: '#32b8ff', values: r[1] }] }); };
    draw();
    $('c-sel').onchange = () => { this.m = Number($('c-sel').value); draw(); };
  },
};
