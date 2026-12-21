// Results of the evaluation campaign, read from results/ (the same files the thesis cites).
import { S } from '../store.js';
import { barChart, lineChart } from '../chart.js';
import { $, esc, fmt, getJSON, getText, md, parseCSV } from '../util.js';

const SCEN = {
  B: { title: 'B · Full vs baselines (4C × 40 switches)', summary: 'campaign/B/summary.csv', report: 'campaign/B/report.md', figs: ['campaign/B/fig_B_overload_time.png', 'campaign/B/fig_B_paired_improvement.png'] },
  C: { title: 'C · Ablations of Full', summary: 'campaign/C/summary.csv', report: 'campaign/C/report.md', figs: ['campaign/C/fig_C_overload_time.png', 'campaign/C/fig_C_paired_improvement.png'] },
  B2: { title: 'B2 · 2C × 20 switches', summary: 'campaign/B2/summary.csv', report: 'campaign/B2/report.md', figs: ['campaign/B2/fig_B2_overload_time.png', 'campaign/B2/fig_B2_paired_improvement.png'] },
  D: { title: 'D · Faults and fault ablations (DA)', report: 'campaign/D/report.md', figs: ['campaign/D/fig_D7_unsafe_by_level.png'] },
  F: { title: 'F · Ranking oracle (regret)', report: 'campaign/F/report.md', figs: [] },
  G: { title: 'G · Sensitivity of m_f (α) and of the horizon h', report: 'sensitivity/margin_alpha.md', report2: 'sensitivity/horizon.md', figs: [] },
  V: { title: 'V · Recovery Gate and state-aware cooldown (v2, seeds 9961-9970)', report: 'campaign/V/v2_main.md', report2: 'campaign/V/resources.md', figs: ['figures/chapter5/fig5_V_recovery.png', 'figures/chapter5/fig5_V_cooldown.png'] },
  VX: { title: 'VX · Flapping telemetry (d8) and cooldown strategies', report: 'campaign/v2_vx.md', figs: ['figures/chapter5/fig5_VX_d8.png', 'figures/chapter5/fig5_VX_cooldown.png'] },
  VL: { title: 'VL · Long run (1,200 s): fixed and adaptive margins', report: 'campaign/VL/vl_feedback.md', figs: ['figures/chapter5/fig5_VL_feedback.png'] },
  VG: { title: 'VG · Safety Gate re-score at a high destination load', report: 'sensitivity/gate_rescore.md', figs: ['figures/chapter5/fig5_VG_gate.png'] },
  M2: { title: 'M2 audit · overload time counted in real time (4C and 2C)', report: 'sensitivity/m2_dt_audit/m2_dt_audit.md', report2: 'sensitivity/m2_dt_audit_2c/m2_dt_audit.md', figs: ['figures/chapter5/fig5_M2_audit.png'] },
};
const METRICS = { overload_time_s: 'Overload time M2 (s)', overload_exposure_us: 'Overload exposure (U·s above 1)', max_u: 'Peak U', mean_imbalance: 'Mean imbalance M3', migrations: 'Migrations', unsafe_migrations: 'Unsafe migrations', ping_pongs: 'Ping-pongs', decision_p95_ms: 'Decision time p95 (ms)' };
const GREYS = ['#5d6f84', '#7d8fa3', '#9aabbd', '#4a5b6e', '#b6c4d3', '#6f7f91', '#8b9bb0'];
const methodColor = (m, i) => (m === 'full' ? 'var(--cyan)' : GREYS[i % GREYS.length]);

export const results = {
  id: 'results', title: 'Results', sub: 'Campaign results from results/ (each number comes from a script and a committed file)',
  async mount(root) {
    this.sc = this.sc || 'B';
    root.innerHTML = `<div class="card tight"><div class="inline"><span class="title">Scenario</span><div class="toggle" id="rs-sc">${Object.keys(SCEN).map((k) => `<button data-k="${k}" class="${k === this.sc ? 'on' : ''}">${k}</button>`).join('')}</div><span class="note">${esc(SCEN[this.sc].title)} · source ${esc(S.set.results)}</span></div></div><div id="rs-body" class="section"></div>`;
    $('rs-sc').addEventListener('click', (e) => { const b = e.target.closest('[data-k]'); if (b) { this.sc = b.dataset.k; this.mount(root); } });
    const sc = SCEN[this.sc], body = $('rs-body'), R = S.set.results;
    let html = '';
    if (sc.summary) html += `<div class="card"><div class="head"><span class="title">Per workload: median and min–max over seeds</span><select class="select" id="rs-m">${Object.entries(METRICS).map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></div><div class="legend" id="rs-leg"></div><div class="chart tall" id="rs-chart"></div><div class="note">Bars = median, whiskers = min–max over the seeds. Full in blue, baselines in grey. Statistical tests are in the report below.</div></div>`;
    if (this.sc === 'G') html += '<div class="grid g2"><div class="card"><div class="head"><span class="title">m_f level α (test split, runtime rule)</span></div><div class="chart tall" id="rs-ga"></div></div><div class="card"><div class="head"><span class="title">Horizon h (test and hot-switch)</span></div><div class="chart tall" id="rs-gh"></div></div></div>';
    html += '<div class="card section"><div class="head"><span class="title">Report</span></div><div class="md" id="rs-md">Loading…</div></div>';
    if (sc.figs.length) html += `<div class="card section"><div class="head"><span class="title">Figures (as in the thesis)</span></div><div class="figs">${sc.figs.map((f) => `<figure><img src="${R + f}" alt="${esc(f)}" loading="lazy" onerror="this.parentNode.style.display='none'"><figcaption>${esc(f)}</figcaption></figure>`).join('')}</div></div>`;
    body.innerHTML = html;
    const fail = (e) => `<div class="empty">Cannot read ${esc(e.message)}.<br>Run the dashboard from the repo root (python3 -m http.server) and pull the results.</div>`;
    getText(R + sc.report).then(async (t) => { $('rs-md').innerHTML = md(t) + (sc.report2 ? md(await getText(R + sc.report2)) : ''); }).catch((e) => { $('rs-md').innerHTML = fail(e); });
    if (sc.summary) {
      try {
        const rows = parseCSV(await getText(R + sc.summary));
        const draw = () => {
          const m = $('rs-m').value, sub = rows.filter((r) => r.metric === m);
          const methods = [...new Set(sub.map((r) => r.method))], cats = [...new Set(sub.map((r) => r.workload))];
          const get = (me, w, k) => { const r = sub.find((x) => x.method === me && x.workload === w); return r && r[k] !== '' ? Number(r[k]) : null; };
          const groups = methods.map((me, i) => ({ name: me, color: methodColor(me, i), values: cats.map((w) => get(me, w, 'median')), lo: cats.map((w) => get(me, w, 'min')), hi: cats.map((w) => get(me, w, 'max')) }));
          $('rs-leg').innerHTML = groups.map((g) => `<span class="lg"><i style="background:${g.color}"></i>${esc(g.name)}</span>`).join('');
          barChart($('rs-chart'), { cats, groups, yLabel: METRICS[m], fmtY: (v) => fmt(v, Math.abs(v) < 10 ? 2 : 0) });
        };
        $('rs-m').addEventListener('change', draw);
        draw();
      } catch (e) { $('rs-chart').innerHTML = fail(e); }
    }
    if (this.sc === 'G') {
      try {
        const a = await getJSON(R + 'sensitivity/margin_alpha.json');
        const rows = a.rows.filter((r) => r.kind === 'abs');
        const x = rows.map((r) => r.alpha);
        lineChart($('rs-ga'), {
          x, xLabel: 'α', y: [0, 1], fmtY: (v) => fmt(v, 2), snap: 0.03,
          series: [
            { name: 'coverage', color: 'var(--cyan)', values: rows.map((r) => r.test.coverage_one_sided) },
            { name: 'false alarm rate', color: 'var(--orange)', values: rows.map((r) => r.test.runtime_rule.false_alarm_rate) },
            { name: 'missed overload rate', color: 'var(--red)', values: rows.map((r) => r.test.runtime_rule.missed_overload_rate) },
          ],
          refs: [{ y: 0.95, label: 'target coverage 0.95' }],
        });
        const h = await getJSON(R + 'sensitivity/horizon.json');
        barChart($('rs-gh'), {
          cats: h.rows.map((r) => `h = ${r.h} s`),
          groups: [
            { name: 'test false alarm', color: 'var(--orange)', values: h.rows.map((r) => r.test.runtime_rule.false_alarm_rate) },
            { name: 'test missed overload', color: 'var(--red)', values: h.rows.map((r) => r.test.runtime_rule.missed_overload_rate) },
            { name: 'hot-switch missed overload', color: '#9aabbd', values: h.rows.map((r) => r.unseen.runtime_rule.missed_overload_rate) },
          ],
          fmtY: (v) => fmt(v, 2), yLabel: 'rate',
        });
      } catch (e) { $('rs-ga').innerHTML = fail(e); }
    }
  },
  update() {},
};
