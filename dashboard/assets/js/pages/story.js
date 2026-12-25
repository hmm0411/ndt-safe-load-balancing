// Live Story: the closed loop on one screen. Seven stages (telemetry → twin → forecast → candidates → Safety Gate
// → execution → feedback) each with its current verdict in one line, the real network, the current decision,
// U over the run and the last events. Every stage links to its detail tab; every value comes from the recording
// or the running episode (same data as the other tabs).
import { S, frameAt, forecastAt, decisionAt, seek } from '../store.js';
import { TreeTopology } from '../tree.js';
import { lineChart } from '../chart.js';
import { $, esc, fmt, upper } from '../util.js';
import { bands, controllerPop, execMarkers, switchPop, uSeries } from './common.js';
import { overviewV2 } from './overviewv2.js';
import { twinWhy } from '../twinwhy.js';
import { outcomeTime } from './calibprogress.js';

const CSS = `.st7{display:grid;grid-template-columns:repeat(7,1fr);gap:8px;margin-bottom:12px}
@media(max-width:1200px){.st7{grid-template-columns:repeat(4,1fr)}}@media(max-width:700px){.st7{grid-template-columns:1fr 1fr}}
.st7 .lamp{border:1px solid var(--line);border-radius:10px;padding:8px 10px;cursor:pointer;background:var(--panel);min-height:96px;position:relative}
.st7 .lamp:hover{border-color:var(--cyan)}
.st7 .lamp .k{font-size:11px;color:var(--muted);text-transform:uppercase;letter-spacing:.05em}
.st7 .lamp .n{position:absolute;right:8px;top:6px;font-size:11px;color:var(--muted)}
.st7 .lamp .v{font-weight:700;margin:4px 0 2px;font-size:14px}.st7 .lamp .d{font-size:12px;color:var(--muted);line-height:1.35}
.st7 .lamp.ok{border-left:4px solid #35d39b}.st7 .lamp.warn{border-left:4px solid #f3c24f}.st7 .lamp.bad{border-left:4px solid #ff6b6b}.st7 .lamp.mute{opacity:.6;border-left:4px solid var(--line)}
.sty2{display:grid;grid-template-columns:3fr 2fr;gap:12px;margin-bottom:12px}@media(max-width:1000px){.sty2{grid-template-columns:1fr}}
.sty-ev{max-height:260px;overflow:auto}.sty-ev div{padding:3px 0;border-bottom:1px solid var(--line);cursor:pointer;font-size:13px}.sty-ev div.fut{opacity:.35}
.ubar{display:grid;grid-template-columns:44px 1fr 64px;gap:8px;align-items:center;margin:5px 0;font-size:13px}
.ubar .tr{position:relative;height:12px;background:var(--panel2);border-radius:6px}.ubar .fl{position:absolute;left:0;top:0;bottom:0;border-radius:6px}
.ubar .up{position:absolute;top:-3px;bottom:-3px;width:2px;background:var(--text)}.ubar .one{position:absolute;top:-4px;bottom:-4px;width:1px;background:#ff6b6b}`;

const SCALE = 1.3;  // U axis of the bars: 0 .. 1.3
const pctU = (u) => `${Math.max(0, Math.min(100, (100 * (u ?? 0)) / SCALE))}%`;

function lamps(ep, t) {
  const f = frameAt(ep, t), fc = forecastAt(ep, t), d = decisionAt(ep, t), why = twinWhy(ep, t), C = ep.controllers;
  const warm = t < (ep.episode?.warmup_s || 0);
  const last = [...(ep.exec || [])].reverse().find((x) => x.t <= t);
  // Feedback is shown only once it was measured (settle time and 5 post snapshots: outcomeTime), never earlier.
  const fbk = [...(ep.exec || [])].reverse().find((x) => x.t <= t && x.margin_feedback && (outcomeTime(ep, x) ?? Infinity) <= t);
  const out = [];
  // 1 Telemetry
  out.push(['Telemetry', f.fresh === false || f.complete === false ? 'bad' : 'ok',
    f.fresh === false ? 'stale' : f.complete === false ? 'incomplete' : 'every 1 s',
    `${C.length} controllers, ${ep.switches.length} switches · snapshot ${esc(f.id || '—')}`, 'controllers']);
  // 2 Twin / Hard Gate
  out.push(['Digital twin · Hard Gate', why.valid ? 'ok' : 'bad', why.short, esc(why.text), 'twin']);
  // 3 Forecast
  if (!fc || !C.some((c) => fc.upper[c] != null)) out.push(['Forecast Û(t+h)', 'mute', why.valid ? 'not ready' : 'paused', why.valid ? 'needs a contiguous run of valid snapshots first' : 'no forecast while the twin is invalid; it restarts after a run of valid snapshots', 'forecast']);
  else {
    const risk = C.filter((c) => fc.upper[c] != null && fc.upper[c] >= 1), ood = C.filter((c) => fc.ood[c]);
    const mx = C.reduce((a, c) => (fc.upper[c] != null && (a == null || fc.upper[c] > fc.upper[a]) ? c : a), null);
    out.push(['Forecast Û(t+h)', risk.length ? 'warn' : 'ok', risk.length ? `risk: ${risk.map(upper).join(', ')}` : 'no risk',
      `highest Û + m_f: ${mx ? `${upper(mx)} ${fmt(fc.uHat[mx])} + ${fmt(fc.margin[mx])} = ${fmt(fc.upper[mx])}` : '—'}${ood.length ? ` · OOD ${ood.map(upper).join(', ')} → persistence` : ''}`, 'forecast']);
  }
  // 4 Candidates + outcome model, 5 Safety Gate + ranking
  const fu = d?.funnel || {};
  if (!d) {
    out.push(['Candidates · what-if', 'mute', 'warm-up', 'no decision cycle yet', 'gate']);
    out.push(['Safety Gate · ranking', 'mute', 'warm-up', 'no decision cycle yet', 'gate']);
  } else if (!fu.evaluated && !fu.raw) {
    const why2 = d.status === 'NO_RISK' ? 'no controller at risk: nothing to move' : d.status === 'DEFERRED' ? `cooldown after the last migration (${esc(d.detail || '')})`
      : d.status === 'INVALID_SNAPSHOT' ? 'blocked by the Hard Gate' : d.status === 'KILL_SWITCH' ? 'automatic decisions paused by the operator' : esc(d.detail || d.status);
    const cls = d.status === 'NO_RISK' ? 'mute' : d.status === 'INVALID_SNAPSHOT' ? 'bad' : 'warn';
    out.push(['Candidates · what-if', cls, d.status === 'NO_RISK' ? 'not needed' : 'not generated', why2, 'gate']);
    out.push(['Safety Gate · ranking', cls, esc(d.status), `${d.mode === 'dry_run' || d.mode === 'DRY_RUN' ? 'dry run (warm-up) · ' : ''}${why2}`, 'gate']);
  } else {
    out.push(['Candidates · what-if', 'ok', `${fu.evaluated ?? fu.raw} evaluated`, `switch × destination moves of the at-risk controller${(d.at_risk || []).length > 1 ? 's' : ''} ${(d.at_risk || []).map(upper).join(', ')}; outcome model predicts U after each move`, 'gate']);
    const rj = Object.entries(d.reasons || {}).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([k, v]) => `${v} ${k.toLowerCase().replace(/_/g, ' ')}`).join(', ');
    const s = d.selected;
    out.push(['Safety Gate · ranking', s ? 'ok' : 'warn', s ? `${esc(s.switch)} ${upper(s.src)} → ${upper(s.dst)}` : esc(d.status),
      `${fu.safe ?? '—'} of ${fu.evaluated ?? fu.raw} safe${rj ? ` · rejected: ${esc(rj)}` : ''}${s ? ` · Û_dst ${fmt(s.pred_dst)} + m_U ${fmt(s.margin)} ≤ 1` : ' · NO_MIGRATION kept'}${d.mode === 'dry_run' || d.mode === 'DRY_RUN' ? ' · dry run (warm-up)' : ''}`, 'gate']);
  }
  // 6 Execution
  if (!last) out.push(['Execution', 'mute', warm ? 'warm-up' : 'none yet', 'Role Request → Barrier → verification → commit or rollback', 'execution']);
  else {
    const tx = last.transaction || {}, s = last.selected || {}, now = t - last.t < 3;
    out.push(['Execution', last.status === 'COMMITTED' ? 'ok' : 'bad', now ? 'in progress' : esc(last.status),
      `${esc(s.switch || '')} ${upper(s.src)} → ${upper(s.dst)} at t = ${fmt(last.t, 1)} s${tx.duration_s != null ? ` · ${fmt(tx.duration_s, 2)} s` : ''}${tx.failure_reason ? ` · ${esc(tx.failure_reason)}` : ''}`, 'execution']);
  }
  // 7 Feedback & calibration
  const waitFb = last && last !== fbk && last.status === 'COMMITTED' ? outcomeTime(ep, last) : null;
  if (waitFb != null && waitFb > t) out.push(['Feedback · calibration', 'warn', 'measuring', `${upper(last.selected?.dst)} after ${esc(last.selected?.switch || '')}: result at t = ${fmt(waitFb, 0)} s (settle time, then 5 valid snapshots)${fbk ? ` · previous: m_U ${fmt(fbk.margin_feedback.margin?.value, 4)}` : ''}`, 'calibration']);
  else if (!fbk) out.push(['Feedback · calibration', 'mute', last ? 'waiting' : 'none yet', last ? 'measured after the settle time of the last migration' : 'starts after the first migration', 'calibration']);
  else {
    const mf = fbk.margin_feedback, ap = fbk.actual_post || {}, s = fbk.selected || {};
    out.push(['Feedback · calibration', mf.covered ? 'ok' : 'warn', mf.covered ? 'covered' : 'margin missed',
      `${upper(s.dst)}: predicted ${fmt(s.pred_dst)}, measured ${fmt(ap.u_dst)} · m_U now ${fmt(mf.margin?.value, 4)} (${mf.margin?.updates ?? '—'} updates)`, 'calibration']);
  }
  return out;
}

export const story = {
  id: 'story', title: 'Live Story', sub: 'The closed loop on one screen: each stage with its current verdict; click a stage for its details',
  async mount(root) {
    const ep = S.ep;
    if (!document.getElementById('sty-css')) { const s = document.createElement('style'); s.id = 'sty-css'; s.textContent = CSS; document.head.appendChild(s); }
    root.innerHTML = `<div class="st7" id="sty-l"></div>
      <div class="sty2"><div class="card dual-panel"><div class="panel-head"><span class="panel-tag">REAL NETWORK · ${esc(ep.episode.method || '')} · ${esc(ep.episode.workload || '')}</span><span class="muted">owner of each switch and Packet-In at t; click a controller or switch</span></div><div class="topo" id="sty-topo"></div></div>
      <div><div class="card section"><div class="head"><span class="title">Controllers now</span><span class="muted">bar: measured U · tick: forecast Û + m_f · red line: U = 1</span></div><div id="sty-u"></div></div>
      <div class="card tight" id="o3c"></div></div></div>
      <div class="sty2"><div class="card section"><div class="head"><span class="title">U over the run</span><span class="muted">grey: warm-up · dots: migrations · click to seek</span></div><div class="chart" id="sty-ch"></div></div>
      <div class="card section"><div class="head"><span class="title">Events</span><span class="muted">click to jump</span></div><div class="sty-ev" id="sty-ev"></div></div></div>`;
    $('sty-l').onclick = (e) => { const b = e.target.closest('[data-goto]'); if (b) location.hash = b.dataset.goto; };
    $('sty-ev').onclick = (e) => { const b = e.target.closest('[data-t]'); if (b) seek(Number(b.dataset.t)); };
    this.topo = new TreeTopology($('sty-topo'), ep, { onCtl: (cid, ev) => controllerPop(ev, ep, cid), onSw: (sid, ev) => switchPop(ev, ep, sid) });
    this.chartAt = 0; this.chart(ep);
    this.key = null; this.update(S.t);
  },
  chart(ep) {
    this.ch = lineChart($('sty-ch'), { x: ep.frames.t, series: uSeries(ep), refs: [{ y: 1, label: 'U = 1' }], bands: bands(ep), markers: execMarkers(ep),
      xLabel: 't (s)', yLabel: 'U', yMin: 0, onSeek: seek, cursor: S.t, xRange: [0, Math.max(ep.duration, 1)] });
    this.chartAt = Date.now();
  },
  update(t) {
    const ep = S.ep; if (!ep || !$('sty-l')) return;
    this.topo?.update(t);
    if (ep.live && Date.now() - this.chartAt > 2000) this.chart(ep);
    this.ch?.setCursor(t);
    const f = frameAt(ep, t), key = `${ep.episode.id}|${f.i}|${ep.decisions.length}|${Math.round(t * 2)}`;
    if (key === this.key) return;
    this.key = key;
    $('sty-l').innerHTML = lamps(ep, t).map(([k, cls, v, d, go], i) => `<div class="lamp ${cls}" data-goto="${go}" title="open the ${esc(go)} tab"><span class="n">${i + 1}</span><div class="k">${esc(k)}</div><div class="v">${v}</div><div class="d">${d}</div></div>`).join('');
    const fc = forecastAt(ep, t);
    $('sty-u').innerHTML = ep.controllers.map((c) => {
      const u = f.u[c], up = fc?.upper?.[c], col = u == null ? 'var(--line)' : u >= 1 ? '#ff6b6b' : u >= S.set.warnU ? '#f3c24f' : '#35d39b';
      return `<div class="ubar"><b>${upper(c)}</b><div class="tr"><div class="fl" style="width:${pctU(u)};background:${col}"></div><div class="one" style="left:${pctU(1)}"></div>${up != null ? `<div class="up" style="left:${pctU(up)}" title="Û + m_f = ${fmt(up)}"></div>` : ''}</div><span class="mono">${fmt(u)}${up != null ? ` / ${fmt(up)}` : ''}</span></div>`;
    }).join('');
    overviewV2.cur(ep, t);
    const evs = (ep.events || []).filter((e) => e.t != null && e.t >= 0 && e.kind !== 'warmup_end');
    $('sty-ev').innerHTML = evs.length ? evs.map((e) => `<div data-t="${e.t}" class="${e.t > t ? 'fut' : ''}"><span class="mono">${fmt(e.t, 1)} s</span> · <span class="tag ${e.kind === 'committed' ? 'ok' : e.kind === 'invalid' || e.kind === 'failed' ? 'bad' : e.kind === 'risk' ? 'warn' : ''}">${esc(e.kind)}</span> ${esc(e.text)}</div>`).join('') : '<div class="muted">No events yet.</div>';
  },
};
