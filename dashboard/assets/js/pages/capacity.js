// Capacity card of the Controllers tab (N4, Tuan 19 item 9): where c_safe comes from and how U is computed.
// Reads the benchmark file the experiments used (data/benchmarks/, copied next to the dashboard) and checks that the
// open episode used the same c_safe. Nothing is recomputed: the numbers are the file's.
import { S } from '../store.js';
import { esc, fmt, ctlColor, upper, getJSON } from '../util.js';

const FILE = (n) => (n > 2 ? 'controller_capacity_v5_noprobe.json' : 'controller_capacity.json');
const FIG = { 4: 'figures/chapter5/fig5_capacity_4c.png' };
const cache = {};

export async function capacityCard(host) {
  const ep = S.ep, n = ep.controllers.length, file = FILE(n);
  host.innerHTML = '<div class="card section"><div class="head"><span class="title">Capacity: c_safe and how U is computed</span></div><div class="muted">Loading…</div></div>';
  let b = null;
  try { b = cache[file] || (cache[file] = await getJSON(`../data/benchmarks/${file}`)); } catch (_) { b = null; }
  const C = b?.controllers || {}, M = b?.method || {};
  const same = ep.controllers.every((c) => C[c] && Math.abs(C[c].c_safe_pps - ep.capacity[c]) < 0.01);
  const ref = M.safe_reference_rate_fps;
  const rows = ep.controllers.map((c) => {
    const x = C[c] || {}, r = x.safe_reference || {};
    return `<tr><td><span class="cdot" style="background:${ctlColor(ep, c)}"></span>${esc(upper(c))}</td>
      <td class="num"><b>${fmt(ep.capacity[c], 1)}</b></td>
      <td class="num">${r.processed_mean_pps != null ? `${fmt(r.processed_mean_pps, 1)} ± ${fmt(r.processed_std_pps, 1)} (n = ${r.sample_count})` : '—'}</td>
      <td class="num">${fmt(x.c_critical_pps, 0)}</td>
      <td class="num">${x.setup_knee_rate_fps ?? (M.setup_knee_rate_fps || {})[c] ?? '—'}</td>
      <td class="num">${x.highest_healthy_rate_fps ?? '—'}</td></tr>`;
  }).join('');
  const fig = FIG[n] ? `<figure style="margin:0"><img src="${S.set.results + FIG[n]}" alt="Capacity benchmark of the four controllers" style="width:100%;border-radius:8px;background:#fff" loading="lazy" onerror="this.parentNode.innerHTML='<div class=&quot;muted&quot;>Figure not found under results/.</div>'"><figcaption class="muted" style="margin-top:4px">Benchmark figure of Chapter 5 (fig5_capacity_4c).</figcaption></figure>`
    : '<div class="muted">The thesis has no capacity figure for the 2-controller topology; the table comes from the benchmark file.</div>';
  host.innerHTML = `<div class="card section"><div class="head"><span class="title">Capacity: c_safe and how U is computed</span><span class="muted">${b ? `benchmark ${esc(M.experiment || file)} · data/benchmarks/${esc(file)}` : 'benchmark file not found: values from the episode'}</span></div>
    <div class="grid g2"><div>
      <div class="x-why" style="font-size:15px;margin:2px 0 10px"><b>U = λ / c_safe</b>, where λ is the Packet-In rate the controller actually processed (per second) and c_safe its safe capacity. U ≥ 1 is overload.</div>
      <table><thead><tr><th>controller</th><th class="num">c_safe (pps)</th><th class="num">processed at ${ref ?? 90} new flows/s</th><th class="num">critical capacity (pps)</th><th class="num">setup knee (flows/s)</th><th class="num">highest healthy rate</th></tr></thead><tbody>${rows}</tbody></table>
      <div class="muted" style="margin-top:8px">c_safe: ${esc(M.safe_definition || 'safe capacity of the benchmark')}${M.repeats_per_rate ? `, ${M.repeats_per_rate} repeats per rate` : ''}${M.student_t ? `, t = ${M.student_t}` : ''}. The reference load is ${ref ?? 90} new flows per second.
</div>
      ${b ? `<div style="margin-top:8px">${same ? '<span class="tag ok">MATCH</span> The open episode uses exactly these c_safe values.' : '<span class="tag warn">DIFFERENT</span> The open episode uses other c_safe values than this file; the c_safe column shows the episode values.'}</div>` : ''}
    </div><div>${fig}</div></div></div>`;
}
