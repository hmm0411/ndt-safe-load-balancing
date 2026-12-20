// Evaluation Results v2: the same five research questions, numbers from Chapter 5 (report_v2.js).
import { $, esc, fmt } from '../util.js';
import { barChart, hbars } from '../chart.js';
import { R2 } from '../report_v2.js';

const C = { full: '#32b8ff', base: '#7d8fa3', warn: '#f39a52', ok: '#35d39b', g2: '#9aabbd', g3: '#5d6f84', g4: '#b6c4d3' };
const cell = (c) => (c == null ? 'not reported' : esc(typeof c === 'number' ? String(c) : c));
const tbl = (head, rows) => `<table><thead><tr>${head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${cell(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
const card = (t, body, foot = '') => `<div class="card section"><div class="head"><span class="title">${esc(t)}</span></div>${body}${foot ? `<div style="margin-top:8px">${esc(foot)}</div>` : ''}</div>`;
const leg = (items) => `<div class="legend">${items.map(([n, c]) => `<span class="lg"><i style="background:${c}"></i>${esc(n)}</span>`).join('')}</div>`;
const ans = (t) => `<div class="alert" style="margin-top:12px"><b>Answer, with its limits.</b> ${esc(t)}</div>`;
const kp = (l, v, u = '') => `<div class="metric-box"><div class="label">${esc(l)}</div><div class="value">${esc(String(v))}${u ? ` <small>${esc(u)}</small>` : ''}</div></div>`;
const g2 = (a, b) => `<div class="grid g2">${a}${b}</div>`;
const MCOL = { Full: C.full, Static: C.g3, Threshold: C.base, 'Forecast-only': C.g2, 'No feedback': C.g4 };

export const PAGES2 = {
  RQ1(d) {
    const m = R2.models;
    return card('Safe capacity per controller', tbl(['Topology', 'Controller', 'c_safe (pps)', 'Knee (flows/s)'], d.capacity), 'U = λ / c_safe, λ = processed Packet-In rate; U ≥ 1 is overload. Reference load 90 new flows/s, one-sided 95% lower bound.')
      + g2(card('State quality in normal operation', tbl(['Metric', '2C20S', '4C40S'], d.fidelity), d.blocked),
        card('Ready again after a fault ends (median, s)', leg([['60 s twinning window (v1)', C.warn], ['Recovery Gate (3 valid snapshots)', C.ok]]) + '<div class="chart" id="e2-rec"></div>', d.recovery.note))
      + card('Faulty state never reaches execution', `<div>${esc(d.faults)}.</div>`)
      + card('Flapping telemetry (VX): c2 frozen 5 s of every 10 s', tbl(['Metric', '60 s window', 'Recovery Gate'], d.vx), 'Decisions passing the Gate are not migrations. Unsafe cases here were decided on valid snapshots before the load rose (RQ3).')
      + card('Prediction models (Twin)', `<div class="chart" id="e2-fc"></div>${leg([['LR', C.g3], ['RF', C.g2], ['XGBoost (deployed)', C.full], ['MA(3)', C.base]])}<div style="margin:8px 0">${esc(m.forecastNote)}</div>`
        + g2(tbl(['Post-migration model', 'RMSE', 'm_U', 'Coverage'], m.outcome), tbl(['Model', 'Accepted', 'False-safe', 'False-unsafe', 'False accept', 'False reject'], m.safety))
        + `<div style="margin-top:8px"><b>${esc(m.closedLoop)}.</b></div>`, 'Chapter 5, section 5.3 (test split of 4C40S: forecast 2,672 rows, post-migration 150 samples)')
      + ans('Over 98% valid snapshots; every invalid one lies inside a transaction. Recovery Gate cuts the time to be ready from about 57 s to 2.5-4.9 s. Limits: the forecast is worse than Persistence on Hot-switch (handled by OOD fallback), m_f coverage is below 95% on the test split, and the ML outcome model over-predicts in the closed loop. ' + d.src);
  },
  RQ2(d) {
    return card('Full against each baseline, paired over 50 workload × seed (4C40S)', tbl(['Full vs', 'Win / tie / loss', 'Median gain (s)', 'Rank-biserial', 'p Holm'], d.stats), 'Gain = M2 of the baseline − M2 of Full. p ≥ 0.05 is not read as equivalence.')
      + card('M2 by workload, median and min–max over 10 seeds (4C40S)', leg(d.methods.filter((k) => k !== 'Static').map((k) => [k, MCOL[k]])) + '<div class="chart tall" id="e2-m2"></div>'
        + tbl(['Workload', ...d.methods], d.wl.map((w, i) => [w, ...d.methods.map((k) => { const x = d.m2[k][i]; return `${x[0]} [${x[1]}, ${x[2]}]`; })])),
        'Static is left out of the chart (Gradual 190 s, Oscillating 42 s would flatten the others); all five methods are in the table, median [min, max] in seconds.')
      + g2(card('Secondary metrics (4C40S)', tbl(d.secondaryHead, d.secondary), 'Median of the per-workload medians (report 03/12); ping-pong is the total over the 50 episodes of each method.'),
        card('2C20S and M2 audit', `<div>${esc(d.twoC)}</div><div style="margin-top:10px">${tbl(['Full vs', 'snapshot count (p Holm)', 'Δt real time (p Holm)'], d.audit)}</div>`, 'Conclusions do not change when M2 is measured in real time; D3 (controller stopped) is under-counted by about 14.6 s.'))
      + ans('Full improves M2 against Static and Forecast-only. On Hot-switch it evaluates every candidate and cuts M2 from 16.5 to 7.5 s against Threshold, but overall it is not shown to differ from Threshold or from NDT without feedback; on Gradual the limit is the 37 s cooldown. ' + d.src);
  },
  RQ3(d) {
    return card('Transaction faults: verification and rollback', tbl(['Fault', 'Test', 'Result'], d.tx), 'Without verification all 10 are recorded COMMITTED on a stopped target: the low M2 (11 s vs 206 s) is a wrong state, not a better result.')
      + card('Hard Gate on invalid data', `<div>${esc(d.hardGate)}</div><div style="margin-top:6px">${esc(d.d3)}</div>`)
      + g2(card('Destination close to overload (source 1.2, 10 seeds per level)', leg([['Full', C.full], ['Threshold', C.base]]) + '<div class="chart" id="e2-d7"></div>' + tbl(['Target load', ...d.d7.loads], [['Unsafe S1, Full', ...d.d7.s1Full], ['Unsafe S1, Threshold', ...d.d7.s1Thr]]), d.d7note),
        card('Why candidates were rejected at target load 0.80 (960 evaluated)', '<div id="e2-rj"></div>', d.rejectNote))
      + card('Predicted safe, still overloaded', `<div>${esc(d.unsafe)}</div>`)
      + ans('Strongest evidence: invalid data is blocked and failed transactions are verified and rolled back. Near overload Full refuses to act (M2 211 s) while Threshold lowers M2 with unsafe migrations. A prediction on a valid snapshot cannot foresee a load change after the decision: safety is risk reduction, not a guarantee. ' + d.src);
  },
  RQ4(d) {
    const c = d.cool;
    return card('Ablation: each variant against Full (50 pairs)', tbl(['Variant', 'Ties', 'Median gain of Full (s)', 'Rank-biserial', 'p (descriptive)'], d.abl), 'Zero margin removes m_f and m_U together; without m_f, risk is raised only when Û ≥ 1, later.')
      + card('Cooldown strategies (V, seeds 9961-9970): M2 median (s)', leg([['Fixed 37 s', C.base], ['State-aware', C.full], ['None', C.warn]]) + '<div class="chart" id="e2-cd"></div>'
        + tbl(['Workload', 'Migrations fixed / state / none', 'Ping-pong fixed / state / none'], c.wl.map((w, i) => [w, c.mig[i].join(' / '), c.pp[i].join(' / ')])), d.coolNote)
      + g2(card('Long run feedback (VL)', `<div>${esc(d.vl)}</div>`), card('Ranking quality (F)', `<div>${esc(d.rank)}</div><div style="margin-top:6px">Imbalance in the ranking is for the source–destination pair, not the whole network.</div>`))
      + g2(card('Sensitivity to α (offline)', tbl(['α', 'm_f', 'Coverage test', 'False alarm', 'Missed', 'Missed Hot-switch'], d.alpha)),
        card('Sensitivity to the horizon h (offline)', tbl(['h (s)', 'm_f', 'RMSE/Pers. test', 'False alarm', 'Missed', 'RMSE/Pers. Hot-switch', 'Missed Hot-switch'], d.horizon)))
      + ans('Uncertainty margin, recovery and cooldown change the control measurably; state-aware cooldown beats the fixed one (p Holm 0.0007) at the cost of more migrations. The ML outcome model, ranking and feedback help their own metrics but show no significant M2 gain. ' + d.src);
  },
  RQ5(d) {
    return g2(card('Decision time, P95 (ms)', '<div id="e2-ms"></div>', 'Against a 1,000 ms cycle; most of the time is the forecast step, the NDT pipeline adds under 1 ms.'),
      card('Collection and execution', tbl(['Quantity', 'Value'], d.tx), 'The budget is an estimate from component latencies, not an end-to-end P95.'))
      + card('CPU and RAM per process (decision phase)', tbl(['Process', 'CPU', 'Memory'], d.res), d.resNote)
      + ans('Decision cost is small against the 1 s cycle and resources stay moderate on the testbed. The loop budget (about 3.2 s) slightly exceeds the 3 s horizon, and no claim is made for larger networks. ' + d.src);
  },
};

export function draw2(rq) {
  const d = R2[rq.toLowerCase()];
  if (rq === 'RQ1') {
    barChart($('e2-rec'), { cats: d.recovery.cats, yLabel: 's', fmtY: (v) => fmt(v, 1), groups: [{ name: '60 s window', color: C.warn, values: d.recovery.win }, { name: 'Recovery Gate', color: C.ok, values: d.recovery.rk }] });
    const f = R2.models.forecast;
    barChart($('e2-fc'), { cats: f.wl, yLabel: 'RMSE / Persistence', fmtY: (v) => fmt(v, 2), refs: [{ y: 1 }], groups: [{ name: 'LR', color: C.g3, values: f.LR }, { name: 'RF', color: C.g2, values: f.RF }, { name: 'XGBoost', color: C.full, values: f.XGB }, { name: 'MA(3)', color: C.base, values: f.MA3 }] });
  }
  if (rq === 'RQ2') {
    barChart($('e2-m2'), { cats: d.wl, yLabel: 'M2 (s)', fmtY: (v) => fmt(v, v < 10 ? 1 : 0), groups: d.methods.filter((k) => k !== 'Static').map((k) => ({ name: k, color: MCOL[k], values: d.m2[k].map((x) => x[0]), lo: d.m2[k].map((x) => x[1]), hi: d.m2[k].map((x) => x[2]) })) });
  }
  if (rq === 'RQ3') {
    barChart($('e2-d7'), { cats: d.d7.loads, yLabel: 'M2 (s)', fmtY: (v) => fmt(v, 0), groups: [{ name: 'Full', color: C.full, values: d.d7.m2Full }, { name: 'Threshold', color: C.base, values: d.d7.m2Thr }] });
    hbars($('e2-rj'), d.reject.map(([l, v], i) => ({ label: l, value: v, color: i ? C.base : C.warn })), (v) => String(v));
  }
  if (rq === 'RQ4') {
    const c = d.cool;
    barChart($('e2-cd'), { cats: c.wl, yLabel: 'M2 (s)', fmtY: (v) => fmt(v, 1), groups: [{ name: 'Fixed 37 s', color: C.base, values: c.fixed }, { name: 'State-aware', color: C.full, values: c.state }, { name: 'None', color: C.warn, values: c.none }] });
  }
  if (rq === 'RQ5') hbars($('e2-ms'), d.ms.map(([l, v]) => ({ label: l, value: v, color: /no cooldown/.test(l) ? C.warn : C.full })), (v) => `${fmt(v, 2)} ms`);
}

export function head2() {
  const b = R2.episodes.byCampaign;
  return `${esc(R2.src)}. Episodes per campaign (${esc(R2.episodes.note)}): ${Object.entries(b).map(([k, v]) => `${k} ${v}`).join(', ')}. Seeds ${esc(R2.setup.seeds)}. Horizon ${esc(R2.setup.horizon)}, cooldown ${esc(R2.setup.cooldown)}.`;
}
