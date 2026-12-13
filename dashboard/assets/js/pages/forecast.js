// Forecast & Risk: measured U against the forecast made h seconds earlier, the upper bound
// Û + m_f that raises the alarm, and how well the forecast did in this episode.
import { S, frameAt, forecastAt, seek } from '../store.js';
import { lineChart } from '../chart.js';
import { $, bisect, ctlColor, esc, fmt, pct, upper } from '../util.js';
import { bands } from './common.js';

const H_DEFAULT = 3;   // configs/forecasting/forecast.yaml (provisional) when the file lacks it

/** Per controller: forecast made at t_i scored against the measured U at t_i + h. */
function score(ep, cid, h) {
  const F = ep.forecast, fr = ep.frames;
  let n = 0, se = 0, sp = 0, cov = 0, alarm = 0, over = 0, miss = 0, fa = 0, ood = 0;
  F.t.forEach((t, i) => {
    const p = F.u_hat[cid][i], up = F.upper[cid][i];
    if (p == null) return;
    const j = bisect(fr.t, t + h), k = bisect(fr.t, t);
    if (j < 0 || k < 0 || Math.abs(fr.t[j] - (t + h)) > 0.75) return;
    const y = fr.u[cid][j], now = fr.u[cid][k];
    if (y == null || now == null) return;
    n++; se += (y - p) ** 2; sp += (y - now) ** 2;
    if (y <= up + 1e-9) cov++;
    if (F.ood[cid][i]) ood++;
    const a = up >= 1 || now >= 1;
    if (a) alarm++;
    if (y >= 1) { over++; if (!a) miss++; } else if (a) fa++;
  });
  const rmse = n ? Math.sqrt(se / n) : null, rp = n ? Math.sqrt(sp / n) : null;
  return { n, rmse, rp, ratio: rmse != null && rp ? rmse / rp : null, cov: n ? cov / n : null, alarm, over, miss, fa, ood };
}

export const forecast = {
  id: 'forecast', title: 'Forecast & Risk', sub: 'Future load Û(t+h), error margin m_f, and the early overload alarm Û + m_f ≥ 1',
  mount(root) {
    const ep = S.ep, h = ep.forecast.horizon_s ?? H_DEFAULT;
    this.sel = this.sel && ep.controllers.includes(this.sel) ? this.sel : (ep.exec[0]?.selected?.src || ep.controllers[0]);
    root.innerHTML = `<div class="card tight"><div class="inline"><span class="title">Controller</span><div class="toggle" id="fc-sel">${ep.controllers.map((c) => `<button data-c="${c}" class="${c === this.sel ? 'on' : ''}">${upper(c)}</button>`).join('')}<button data-c="*" class="${this.sel === '*' ? 'on' : ''}">All</button></div>
      <span class="title" style="margin-left:14px">Chart size</span><div class="toggle" id="fc-zoom">${[[1, 'Normal'], [1.4, 'Large'], [1.9, 'Huge']].map(([z, l]) => `<button data-z="${z}" class="${(this.zoom || 1) === z ? 'on' : ''}">${l}</button>`).join('')}</div>
      <span class="note">Model <b class="mono">${esc(ep.forecast.model_version || '—')}</b> (frozen, chosen on validation) · horizon h = ${h} s${ep.forecast.horizon_s == null ? ' (config value; not stored in this file)' : ''} · the dashed line is the forecast plotted at the time it is about (t + h), so it can be compared with the measured line directly.</span></div></div>
      <div id="fc-charts" class="section"></div>
      <div class="card section"><div class="head"><span class="title">How the forecast did in this episode</span><span class="muted">scored like the offline evaluation: model vs persistence (U(t+h) ≈ U(t)); coverage = share of U(t+h) ≤ Û + m_f</span></div><div id="fc-score"></div>
      <div class="note" style="margin-top:6px">One episode is a small sample; the thesis numbers come from the test split (results/coverage, data/models). OOD = a feature outside the training range, the forecast then falls back to persistence.</div></div>`;
    $('fc-sel').addEventListener('click', (e) => { const b = e.target.closest('[data-c]'); if (b) { this.sel = b.dataset.c; this.mount(root); } });
    $('fc-zoom').addEventListener('click', (e) => { const b = e.target.closest('[data-z]'); if (b) { this.zoom = Number(b.dataset.z); this.mount(root); } });
    const list = this.sel === '*' ? ep.controllers : [this.sel];
    $('fc-charts').innerHTML = `<div class="grid ${list.length > 1 ? 'g2' : ''}">${list.map((c) => `<div class="card"><div class="head"><span class="title"><span class="cdot" style="background:${ctlColor(ep, c)}"></span>${upper(c)}</span><span class="muted" id="fc-now-${c}"></span></div><div class="legend"><span class="lg"><i style="background:${ctlColor(ep, c)}"></i>measured U</span><span class="lg"><i class="dot-ring"></i>forecast Û, made h = ${h} s earlier (dashed)</span><span class="lg"><i style="background:var(--purple)"></i>upper bound Û + m_f (dotted)</span><span class="lg"><i style="background:var(--purple);opacity:.35"></i>one-sided margin m_f (shaded)</span><span class="lg"><i style="background:var(--orange)"></i>OOD → persistence</span><span class="lg"><i style="background:var(--yellow)"></i>U = 1</span></div><div class="chart ${list.length > 1 ? 'tall' : 'xl'}" style="height:${Math.round((list.length > 1 ? 340 : 420) * (this.zoom || 1))}px" id="fc-${c}"></div><div class="muted" id="fc-why-${c}" style="margin-top:6px"></div></div>`).join('')}</div>`;
    const F = ep.forecast, shifted = F.t.map((t) => t + h);
    this.charts = list.map((c) => lineChart($(`fc-${c}`), {
      series: [
        { name: 'measured U', color: ctlColor(ep, c), values: ep.frames.u[c], x: ep.frames.t, width: 2.2 },
        { name: `forecast Û (made h=${h}s earlier)`, color: '#cfe3f5', values: F.u_hat[c], x: shifted, dash: '5 4', width: 1.6 },
        { name: 'upper bound Û + m_f', color: 'var(--purple)', values: F.upper[c], x: shifted, dash: '2 3', width: 1.6 },
      ],
      ribbons: [{ x: shifted, lo: F.u_hat[c], hi: F.upper[c], color: '#a56bff', opacity: 0.22 }],
      refs: [{ y: 1, label: 'U = 1' }], bands: bands(ep), xLabel: 't (s)', yLabel: 'U', yMin: 0, onSeek: seek, cursor: S.t, noLabels: true,
      markers: F.t.map((t, i) => (F.ood[c][i] ? { x: t + h, color: 'var(--orange)', pos: 'bottom' } : null)).filter(Boolean),
    }));
    const rows = ep.controllers.map((c) => [c, score(ep, c, h)]);
    $('fc-score').innerHTML = `<table><thead><tr><th>controller</th><th class="num">pairs</th><th class="num">RMSE model</th><th class="num">RMSE persistence</th><th class="num">ratio (&lt;1 better)</th><th class="num">coverage</th><th class="num">overload s</th><th class="num">missed</th><th class="num">false alarms</th><th class="num">OOD fallbacks</th></tr></thead><tbody>${rows.map(([c, s]) => `<tr><td><span class="cdot" style="background:${ctlColor(ep, c)}"></span>${upper(c)}</td><td class="num">${s.n}</td><td class="num">${fmt(s.rmse, 3)}</td><td class="num">${fmt(s.rp, 3)}</td><td class="num ${s.ratio != null && s.ratio < 1 ? 'green' : 'yellow'}">${fmt(s.ratio, 2)}</td><td class="num">${pct(s.cov)}</td><td class="num">${s.over}</td><td class="num">${s.miss}</td><td class="num">${s.fa}</td><td class="num">${s.ood}</td></tr>`).join('')}</tbody></table>`;
    this.update(S.t);
  },
  update(t) {
    const ep = S.ep, fc = forecastAt(ep, t), f = frameAt(ep, t);
    ep.controllers.forEach((c) => {
      const el = $(`fc-now-${c}`);
      const w = $(`fc-why-${c}`);
      if (w) w.innerHTML = !fc || fc.uHat[c] == null ? 'Risk reason: NOT RECORDED, no forecast value at this time.' : f.u[c] >= 1 ? '<b>Risk reason:</b> measured U is already ≥ 1 (overloaded).' : fc.upper[c] >= 1 ? '<b>Risk reason:</b> forecast upper bound Û + m_f is ≥ 1 although the current U is below 1.' + (fc.ood[c] ? ' The model was out of range, so Û is the persistence fallback.' : '') : 'No risk: the upper bound Û + m_f stays below 1.';
      if (el) el.innerHTML = fc ? `now U ${fmt(f.u[c])} · Û ${fmt(fc.uHat[c])} + m_f ${fmt(fc.margin[c], 3)} = <b class="${fc.upper[c] >= 1 ? 'red' : ''}">${fmt(fc.upper[c])}</b>${fc.ood[c] ? ' · <span class="yellow">OOD → persistence</span>' : ''}` : '';
    });
    this.charts.forEach((c) => c?.setCursor(t));
  },
};
