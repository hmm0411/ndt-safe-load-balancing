// Evaluation Results by research question (RQ1-RQ5), from the v1 evaluation report. v2 has no complete results yet.
import { $, esc, fmt } from '../util.js';
import { barChart, hbars } from '../chart.js';
import { R1 } from '../report_v1.js';
import { PAGES2, draw2, head2 } from './evalv2.js';
import { R2 } from '../report_v2.js';
const R2x = (rq) => R2[rq.toLowerCase()];

const C = { full: '#32b8ff', base: '#7d8fa3', warn: '#f39a52', ok: '#35d39b' };
const tbl = (head, rows) => `<table><thead><tr>${head.map((h, i) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c, i) => `<td class="">${c == null ? 'not reported' : esc(String(c))}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
const card = (t, body, foot = '') => `<div class="card section"><div class="head"><span class="title">${esc(t)}</span></div>${body}${foot ? `<div class="muted" style="margin-top:8px">${esc(foot)}</div>` : ''}</div>`;
const leg = (a, b) => `<div class="muted"><span class="cdot" style="background:${C.full}"></span> ${a} &nbsp; <span class="cdot" style="background:${C.base}"></span> ${b}</div>`;
const ans = (t) => `<div class="alert" style="margin-top:12px"><b>Answer, with its limits.</b> ${esc(t)}</div>`;
const kp = (l, v, u = '') => `<div class="metric-box"><div class="label">${esc(l)}</div><div class="value">${esc(String(v))}${u ? ` <small>${esc(u)}</small>` : ''}</div></div>`;
const RQ = { RQ1: 'Twin state quality', RQ2: 'Load balancing', RQ3: 'Safety and faults', RQ4: 'Components', RQ5: 'Overhead' };

const PAGES = {
  RQ1(d) {
    return card('Safe capacity and valid snapshots', `<div class="kpis">${d.capacity.map(([k, v]) => kp(`Safe capacity ${k}`, v, 'pps/controller')).join('')}${d.valid.map(([k, v]) => kp(`Valid snapshots ${k}`, fmt(v, 2), '%')).join('')}</div><div class="muted" style="margin-top:8px">${esc(d.blocked)}. Valid = Fresh and Complete and Consistent, twinning rate at least 0.95 over 60 s.</div>`, `${R1.src}: ${d.src}`)
      + card('How long the Hard Gate stays closed after a fault ends (median of 10 seeds)', '<div id="e-gc"></div>', 'Recovery cost: the source can stay overloaded while the twinning window refills.')
      + card('Do faulty states reach a decision?', tbl(['Case', 'Observation', 'Episodes'], d.gateRows))
      + ans('Strong evidence that invalid data is blocked. Fidelity against an independent source (role or ownership counters with timestamps) is not measured; Recovery Gate v2 is not in the v1 results.');
  },
  RQ2(d) {
    const h = d.hot;
    return card('M2 (overload time) median by workload, 4C40S, 10 seeds', leg('Full', 'Threshold') + '<div class="chart" id="e-m2"></div>', d.note)
      + card('Hot-switch on both topologies', leg('Full', 'Threshold') + '<div class="chart" id="e-hot"></div>', `Reduction vs Threshold: ${h.cats.map((c, i) => `${c} ${h.red[i]} (Full better in ${h.seeds[i]} seeds)`).join(', ')}`)
      + card('Main paired test (Full vs baseline, 50 pairs)', tbl(['Baseline', 'Zero pairs', 'Median diff (s)', 'r_rb', 'p raw', 'p Holm'], d.stats), 'Wilcoxon signed-rank, Holm over 4 comparisons. p of 0.05 or more is not read as equivalent.')
      + ans('Full beats Static and Forecast-only significantly. Against Threshold the raw p is 0.039 but Holm gives 0.078, so no significant gain overall; the gain is clear on hot-switch only. No-feedback shows no difference (p 0.31). ' + d.src);
  },
  RQ3(d) {
    return card('Fault scenarios D1-D6 (episodes meeting the pre-declared criterion, of 10)', tbl(['Fault', 'Scenario', 'Passed', 'Meaning'], d.faults.map((r) => [r[0], r[1], `${r[2]}/10`, r[3]])), '54 of 60 episodes (90%) pass; 20/20 D4 and D6 transactions are rolled back (RESTORED).')
      + card('D6v: why verification matters', tbl(['Configuration', 'Result'], d.d6v))
      + card('D7, target load 0.9: refusing to act', tbl(['Metric', 'Full', 'Threshold'], d.d7), 'Full never commits an unsafe migration, so unsafe per COMMITTED is undefined for Full (not 0%). Holm p for D7 at 0.9: 0.156, not significant.')
      + card('Why candidates were rejected at target load 0.8 (960 evaluated)', '<div id="e-rj"></div>', 'Rule: forecast upper bound at the destination + m_f >= 1.')
      + ans('Strongest evidence: blocking bad data and verifying or rolling back transactions. D7 shows a trade-off: Full keeps ownership (M2 211 s) while Threshold lowers M2 but causes unsafe migrations. R95 is not measured validly. ' + d.src);
  },
  RQ4(d) {
    return card('Ablation (change in M2 vs Full, effect size, raw p)', tbl(['Variant', 'Delta M2 (s)', 'r_rb', 'p raw'], d.abl))
      + `<div class="grid g2"><div class="card section"><div class="head"><span class="title">Without uncertainty margin (M2 s)</span></div><div class="chart" id="e-mg"></div></div><div class="card section"><div class="head"><span class="title">Cooldown 37 s vs 0 s (M2 s)</span></div><div class="chart" id="e-cd"></div></div></div>`
      + card('Cost of removing cooldown', tbl(['Metric', 'Full', 'No cooldown'], d.cdRows))
      + card('Feedback and calibration', `<div class="kpis">${kp('m_U start of episode', d.fb.before)}${kp('m_U after episode', d.fb.after)}${kp('m_U updates', `${d.fb.updates} / 50 ep`)}${kp('Mean updates per episode', d.fb.perEp)}${kp('Full vs no-feedback p', d.fb.p)}</div>`, 'Only the two margin values are reported; there is no per-update series in the report.')
      + ans('The uncertainty margin, Hard Gate and verification have clear evidence. Ranking and cooldown support stability. The ML outcome model lowers error but shows no M2 gain (Analytical-only p 0.85). Feedback works but is not shown to help. ' + d.src);
  },
  RQ5() {
    const d = R1.rq5;
    return card('Compute time, P95 (ms)', '<div id="e-ms"></div>', 'Decision time on 4C is about 0.865% of the 1 s cycle.')
      + card('Execution time', `<div class="kpis">${kp('Migration transaction P95', d.tx, 's')}${kp('State stabilisation P95', d.stab, 's')}</div><div class="muted" style="margin-top:8px">Stabilisation is five valid snapshots after a migration and is not the transaction latency.</div>`)
      + card('CPU and RAM per process', '<div class="empty">PENDING RESULTS: the v1 source has host load average only, no per-process CPU or RAM.</div>')
      + ans('Decision cost is small against the 1 s cycle; execution and recovery cost more. There is not enough data for a resource-overhead conclusion. ' + d.src);
  },
};

function draw(rq) {
  const d = R1[rq.toLowerCase()], $$ = (i) => $(i);
  if (rq === 'RQ1') hbars($$('e-gc'), d.gateClosed.map(([l, v]) => ({ label: l, value: v, color: C.warn })), (v) => `${fmt(v, 1)} s`);
  if (rq === 'RQ2') {
    barChart($$('e-m2'), { cats: d.wl, yLabel: 'M2 (s)', groups: [{ name: 'Full', color: C.full, values: d.full }, { name: 'Threshold', color: C.base, values: d.thr }] });
    barChart($$('e-hot'), { cats: d.hot.cats, yLabel: 'M2 (s)', groups: [{ name: 'Full', color: C.full, values: d.hot.full }, { name: 'Threshold', color: C.base, values: d.hot.thr }] });
  }
  if (rq === 'RQ3') hbars($$('e-rj'), d.reject.map(([l, v]) => ({ label: l, value: v, color: l.startsWith('Dest') ? C.warn : C.base })), (v) => String(v));
  if (rq === 'RQ4') {
    barChart($$('e-mg'), { cats: d.margin.cats, groups: [{ name: 'Full', color: C.full, values: d.margin.full }, { name: 'No margin', color: C.warn, values: d.margin.none }] });
    barChart($$('e-cd'), { cats: d.margin.cats, groups: [{ name: 'Full, 37 s', color: C.full, values: d.cool.full }, { name: 'Cooldown 0 s', color: C.warn, values: d.cool.zero }] });
  }
  if (rq === 'RQ5') hbars($$('e-ms'), R1.rq5.ms.map(([l, v]) => ({ label: l, value: v, color: C.full })), (v) => `${fmt(v, 2)} ms`);
}

export const evalv1 = {
  id: 'evalv1', title: 'Evaluation Results', sub: 'Results by research question: v2 = Chapter 5 of the thesis, v1 = evaluation report 06/12 (kept for traceability)',
  mount(root) {
    this.rq = this.rq || 'RQ1'; this.ver = this.ver || 'v2';
    const head = `<div class="card tight"><div class="inline"><span class="title">System version</span><div class="toggle" id="e-ver">${['v1', 'v2'].map((v) => `<button data-v="${v}" class="${v === this.ver ? 'on' : ''}">${v}</button>`).join('')}</div>`
      + `<span class="title">Question</span><div class="toggle" id="e-rq">${Object.entries(RQ).map(([k, l]) => `<button data-k="${k}" class="${k === this.rq ? 'on' : ''}" title="${esc(l)}">${k} ${esc(l)}</button>`).join('')}</div></div>`
      + (this.ver === 'v2' ? `<div class="muted" style="margin-top:8px">${head2()}</div></div>` : `<div class="muted" style="margin-top:8px">${esc(R1.src)}. ${R1.episodes.total} episodes listed (B ${R1.episodes.byCampaign.B}, B2 ${R1.episodes.byCampaign.B2}, C ${R1.episodes.byCampaign.C}, D ${R1.episodes.byCampaign.D}, DA ${R1.episodes.byCampaign.DA}, DX ${R1.episodes.byCampaign.DX}, F ${R1.episodes.byCampaign.F}); the 600 of B/B2/C mix methods and ablations, they are not 600 Full runs. Capacity: ${esc(R1.setup.capacity)}. Seeds ${R1.setup.seeds}. Horizon ${R1.setup.horizon}, cooldown ${R1.setup.cooldown}.</div></div>`);
    const body = this.ver === 'v2' ? PAGES2[this.rq](R2x(this.rq)) : PAGES[this.rq](R1[this.rq.toLowerCase()]);
    root.innerHTML = `${head}<div id="e-body">${body}</div>`;
    $('e-ver').onclick = (e) => { const b = e.target.closest('[data-v]'); if (b) { this.ver = b.dataset.v; this.mount(root); } };
    $('e-rq').onclick = (e) => { const b = e.target.closest('[data-k]'); if (b) { this.rq = b.dataset.k; this.mount(root); } };
    if (this.ver === 'v1') draw(this.rq); else draw2(this.rq);
  },
};
