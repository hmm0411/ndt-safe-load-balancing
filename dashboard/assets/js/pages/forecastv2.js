// Forecast & Risk: adds the controller state (NORMAL / PREDICTED RISK / OVERLOADED / UNKNOWN / DISCONNECTED) and a model status panel above the existing charts.
// State rules use recorded fields only; replay has no controller connectivity, so DISCONNECTED is never inferred.
import { S, frameAt, forecastAt, seek } from '../store.js';
import { $, esc, fmt, upper } from '../util.js';
import { forecast } from './forecast.js';

const COL = { NORMAL: '#35d39b', 'PREDICTED RISK': '#f3c24f', OVERLOADED: '#ff6b6b', UNKNOWN: '#6f849b', DISCONNECTED: '#a56bff' };
const NR = '<span class="tag">NOT RECORDED</span>';

/** State of controller c at episode index i of the forecast series; frames are sampled at forecast time. */
function stateAt(ep, c, t) {
  const f = frameAt(ep, t), i = ep.forecast.t.length ? bis(ep.forecast.t, t) : -1, F = ep.forecast;
  if (!f || !f.valid) return 'UNKNOWN';
  const u = f.u?.[c];
  if (u != null && u >= 1) return 'OVERLOADED';
  if (i < 0 || F.u_hat[c][i] == null) return 'UNKNOWN';
  if (F.risk[c][i] || (F.upper[c][i] != null && F.upper[c][i] >= 1)) return 'PREDICTED RISK';
  return 'NORMAL';
}
function bis(a, t) { let lo = 0, hi = a.length - 1, r = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (a[m] <= t) { r = m; lo = m + 1; } else hi = m - 1; } return r; }

export const forecastV2 = {
  id: 'forecast', title: 'Forecast & Risk', sub: forecast.sub,
  mount(root) {
    root.innerHTML = '<div class="card"><div class="head"><span class="title">Controller state</span><span class="muted">per controller, from the twin snapshot and the forecast at the same time</span></div><div id="fv-now"></div><div id="fv-strip"></div><div id="fv-legend" class="muted" style="margin-top:6px"></div></div><div class="card section"><div class="head"><span class="title">Model status</span></div><div id="fv-model"></div></div><div id="fv-old" class="section"></div>';
    forecast.mount($('fv-old'));
    const ep = S.ep, T = ep.duration || 1, N = 160;
    $('fv-strip').innerHTML = ep.controllers.map((c) => {
      const segs = Array.from({ length: N }, (_, k) => { const t = (k + 0.5) * T / N; return `<i data-t="${t.toFixed(2)}" style="flex:1;background:${COL[stateAt(ep, c, t)]}" title="${upper(c)} · t=${fmt(t, 0)} s · ${stateAt(ep, c, t)}"></i>`; }).join('');
      return `<div style="display:grid;grid-template-columns:42px 1fr;gap:8px;align-items:center;margin:4px 0"><b>${upper(c)}</b><div class="sg" style="display:flex;height:14px;border-radius:4px;overflow:hidden">${segs}</div></div>`;
    }).join('');
    $('fv-strip').onclick = (e) => { const i = e.target.closest('[data-t]'); if (i) seek(+i.dataset.t); };
    $('fv-legend').innerHTML = Object.entries(COL).map(([k, v]) => `<span style="margin-right:12px"><i style="display:inline-block;width:10px;height:10px;border-radius:2px;background:${v};margin-right:4px"></i>${k}</span>`).join('') + '<br>OVERLOADED = measured U ≥ 1. PREDICTED RISK = forecast upper bound Û + m_f ≥ 1 or the recorded risk flag. UNKNOWN = twin snapshot invalid or no forecast. DISCONNECTED is not recorded in replay, so it is never shown from replay data; in LIVE a frozen or killed controller makes the twin INVALID and shows as UNKNOWN. Click a bar to jump to that time.';
    this.key = null;
    this.update(S.t);
  },
  update(t) {
    forecast.update(t);
    const ep = S.ep, F = ep.forecast, fc = forecastAt(ep, t), i = bis(F.t, t);
    const now = ep.controllers.map((c) => { const s = stateAt(ep, c, t); return `<span class="tag" style="border-color:${COL[s]};color:${COL[s]};margin-right:8px">${upper(c)} · ${s}</span>`; }).join('');
    $('fv-now').innerHTML = `<div>${now}</div>`;
    const lag = i < 0 ? null : t - F.t[i];
    $('fv-model').innerHTML = `<div class="kv"><span>model version</span><b class="mono">${esc(F.model_version || 'NOT RECORDED')}</b>`
      + `<span>horizon h</span><b>${F.horizon_s == null ? 'NOT RECORDED' : fmt(F.horizon_s, 0) + ' s'}</b>`
      + `<span>last forecast</span><b>${i < 0 ? 'none yet' : 't = ' + fmt(F.t[i], 1) + ' s (' + fmt(lag, 1) + ' s ago)'}</b>`
      + ep.controllers.map((c) => `<span>${upper(c)} status · OOD</span><b>${i < 0 ? '—' : esc(String(F.status?.[c]?.[i] ?? 'NOT RECORDED')) + ' · ' + (F.ood[c][i] ? '<span class="yellow">OOD → fallback to persistence</span>' : 'in range')}</b>`).join('')
      + `<span>feature set / training window</span><b>${NR}</b><span>fallback model</span><b>persistence U(t+h) ≈ U(t), as the existing forecast page states</b></div>`
      + `<div class="muted" style="margin-top:6px">Status strings are shown exactly as recorded. Feature version and training window are not stored with the episode.</div>`;
    const fb = i >= 0 ? ep.controllers.filter((c) => F.ood[c][i]) : [];
    $('fv-model').innerHTML += i < 0 ? '' : fb.length ? `<div style="margin-top:10px;border:1px solid #f3a14f;border-radius:8px;padding:8px 12px"><b>Fallback activated</b> for ${fb.map((c) => upper(c)).join(', ')}<div>Active predictor: Persistence</div><div class="muted">The primary model (${esc(F.model_version || 'version NOT RECORDED')}) is not used for this prediction because the input is out of distribution.</div></div>` : '<div class="muted" style="margin-top:10px">Input distribution: in range for every controller, so the primary model is used.</div>';
  },
};
