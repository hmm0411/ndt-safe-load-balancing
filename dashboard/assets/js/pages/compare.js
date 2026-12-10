// Method Comparison: aggregate mode from the v1 report; episode mode is the Overview "Compare with" (same workload and seed).
import { $, esc, fmt } from '../util.js';
import { barChart } from '../chart.js';
import { R1 } from '../report_v1.js';

const COL = ['#32b8ff', '#7d8fa3', '#5d6f84', '#9aabbd', '#b6c4d3'];

export const compare = {
  id: 'compare', title: 'Method Comparison', sub: 'Full against Static, Threshold, Forecast-only and No-feedback: one episode pair, or the aggregate over seeds',
  mount(root) {
    this.mode = this.mode || 'agg'; this.m = this.m ?? 0;
    const d = R1.rq2;
    const tabs = `<div class="card tight"><div class="inline"><span class="title">Mode</span><div class="toggle" id="c-mode"><button data-m="ep" class="${this.mode === 'ep' ? 'on' : ''}">Episode comparison</button><button data-m="agg" class="${this.mode === 'agg' ? 'on' : ''}">Aggregate comparison</button></div></div></div>`;
    if (this.mode === 'ep') {
      root.innerHTML = `${tabs}<div class="card section"><div class="head"><span class="title">Two episodes, same topology, workload and seed</span></div><p>Pick an episode in the bar above, open Overview and use <b>Compare with</b>: it puts another method of the same workload and seed on the same clock, with its own migration markers. Replays are recorded, so no second LIVE stack is needed.</p><button class="btn primary" data-goto="overview">Open Overview</button></div>`;
    } else {
      root.innerHTML = `${tabs}<div class="card section"><div class="head"><span class="title">Metric across methods, 4C40S (median over workload medians)</span><select class="select" id="c-sel">${d.t11.map((r, i) => `<option value="${i}" ${i === this.m ? 'selected' : ''}>${esc(r[0])}</option>`).join('')}</select></div><div class="chart" id="c-ch"></div><div class="muted">${esc(R1.src)}, Table 11. Lower is better for M2, exposure, peak U and M3. Full v2 is not shown: PENDING RESULTS.</div></div>`
        + `<div class="card section"><div class="head"><span class="title">Full vs Threshold, M2 by workload</span></div><div class="muted"><span class="cdot" style="background:#32b8ff"></span> Full &nbsp; <span class="cdot" style="background:#7d8fa3"></span> Threshold</div><div class="chart" id="c-wl"></div><div class="muted">${esc(d.note)} Fig. 10; the report says this is descriptive, not a significance claim over all five workloads.</div></div>`
        + `<div class="card section"><div class="head"><span class="title">Statistics (Full vs baseline)</span></div><table><thead><tr><th>Baseline</th><th>Zero pairs</th><th>Median diff (s)</th><th>r_rb</th><th>p raw</th><th>p Holm</th></tr></thead><tbody>${d.stats.map((r) => `<tr>${r.map((c, i) => `<td class="">${esc(String(c))}</td>`).join('')}</tr>`).join('')}</tbody></table><div class="muted" style="margin-top:8px">50 paired workload x seed episodes on 4C40S, Wilcoxon signed-rank, Holm correction; positive r_rb favours Full. Ablations are exploratory.</div></div>`;
      const draw = () => {
        const r = d.t11[this.m];
        barChart($('c-ch'), { cats: d.methods, yLabel: r[0], fmtY: (v) => fmt(v, 3), groups: [{ name: r[0], color: COL[0], values: r[1] }] });
      };
      draw();
      $('c-sel').onchange = () => { this.m = Number($('c-sel').value); draw(); };
      barChart($('c-wl'), { cats: d.wl, yLabel: 'M2 (s)', groups: [{ name: 'Full', color: COL[0], values: d.full }, { name: 'Threshold', color: COL[1], values: d.thr }] });
    }
    $('c-mode').onclick = (e) => { const b = e.target.closest('[data-m]'); if (b) { this.mode = b.dataset.m; this.mount(root); } };
  },
};
