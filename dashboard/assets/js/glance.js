// "System at a glance": one clickable card per part of the system. Click a card = open the tab that explains it.
import { S, decisionAt, forecastAt } from './store.js';
import { ctlColor, esc, fmt, upper } from './util.js';

const CSS = `<style>
.gl{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;margin-top:14px}.gc[data-c=settings]{grid-column:1/-1}
.gc{cursor:pointer;transition:border-color .15s,transform .15s;margin:0}
.gc:hover{border-color:var(--cyan);transform:translateY(-1px)}
.gc .gh{display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;font-size:11px;letter-spacing:.06em;text-transform:uppercase;color:var(--muted)}
.gc .go{color:var(--cyan);text-transform:none;letter-spacing:0}
.gc .gr{display:flex;justify-content:space-between;align-items:center;gap:8px;font-size:12px;padding:2px 0}
.gc .gb{font-size:17px;font-weight:700;margin:2px 0 6px}
.gc .gt{font-size:11px;color:var(--muted);margin-top:6px;max-height:3.2em;overflow:hidden}
@media(max-width:1100px){.gl{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media(max-width:700px){.gl{grid-template-columns:1fr}}
</style>`;

const dot = (ep, c) => `<span class="cdot" style="background:${ctlColor(ep, c)}"></span>${esc(upper(c))}`;
const tag = (s, cls = '') => `<span class="tag ${cls}">${esc(s)}</span>`;
const row = (a, b) => `<div class="gr"><span>${a}</span><b>${b}</b></div>`;
const move = (ep, s) => `${esc(s.switch)}: ${dot(ep, s.src)} → ${dot(ep, s.dst)}`;

const forecast = (ep, t) => {
  const fc = forecastAt(ep, t);
  if (!fc) return '<div class="note">No forecast yet.</div>';
  return ep.controllers.map((c) => `<div class="gr"><span>${dot(ep, c)}</span><span class="mono">Û ${fmt(fc.uHat[c])} · upper ${fmt(fc.upper[c])}</span><span>${fc.risk[c] ? tag('RISK', 'bad') : tag('OK', 'ok')}${fc.ood[c] ? tag('OOD', 'warn') : ''}</span></div>`).join('');
};

const model = (ep) => {
  const F = ep.forecast;
  return `<div class="gb mono">${esc(F.model_version || '—')}</div>${row('horizon', `${fmt(F.horizon_s, 0)} s`)}${row('method', `<span class="mono">${esc(ep.episode.method)}</span>`)}<div class="gt">Frozen model: chosen once on the validation split, never switched during a run.</div>`;
};

const gate = (ep, t) => {
  const d = decisionAt(ep, t);
  if (!d) return '<div class="note">Warm-up: no decision yet.</div>';
  const fu = d.funnel || {}, rs = Object.entries(d.reasons || {}).sort((a, b) => b[1] - a[1]).slice(0, 3);
  return `<div class="gb">${d.selected ? move(ep, d.selected) : 'NO_MIGRATION'}</div>${row('decision', tag(d.status || '—'))}
    ${row('candidates / eligible / safe', `${fu.raw ?? '—'} / ${fu.eligible ?? '—'} / ${fu.safe ?? '—'}`)}
    <div class="gt">${rs.length ? `Rejected because: ${rs.map(([k, v]) => `${esc(k)} ×${v}`).join(', ')}` : 'No rejected candidate at this decision.'}</div>`;
};

const execution = (ep, t) => {
  const done = ep.exec.filter((d) => d.t <= t), last = done[done.length - 1], n = (s) => done.filter((d) => d.status === s).length;
  if (!last) return `<div class="note">No migration executed yet.</div>${row('committed / restored / failed', '0 / 0 / 0')}`;
  const tx = last.transaction || {};
  return `<div class="gb">${move(ep, last.selected)}</div>${row('last', `${tag(last.status || '—')} t = ${fmt(last.t, 1)} s`)}${row('duration', `${fmt(tx.duration_s, 2)} s`)}${row('committed / restored / failed', `${n('COMMITTED')} / ${n('RESTORED')} / ${n('FAILED')}`)}`;
};

const calibration = (ep, t) => {
  const last = [...ep.exec].reverse().find((d) => d.t <= t && d.actual_post && d.selected);
  if (!last) return '<div class="note">No executed migration to compare yet.</div>';
  const p = last.selected.pred_dst, o = last.actual_post.u_dst;
  return `${row('migration', move(ep, last.selected))}${row('predicted U_dst', fmt(p))}${row('observed U_dst', fmt(o))}${row('error (observed - predicted)', fmt(o - p, 3))}`;
};

const events = (ep, t) => {
  const list = ep.events.filter((e) => e.t <= t).slice(-3).reverse();
  if (!list.length) return '<div class="note">No event yet.</div>';
  return list.map((e) => `<div class="gr"><span class="mono">${fmt(e.t, 1)} s</span><span>${tag(e.kind)}</span></div><div class="gt" style="margin-top:0">${esc(e.text)}</div>`).join('');
};

const live = () => {
  const L = S.live || {}, age = L.lastOk ? (Date.now() - L.lastOk) / 1000 : null;
  return `<div class="gb">${L.ok ? tag('CONNECTED', 'ok') : tag('NO DATA', 'bad')}</div>${row('API', `<span class="mono">${esc(L.base || location.origin)}</span>`)}${row('last answer', age == null ? '—' : `${fmt(age, 1)} s ago`)}${row('snapshots kept', S.ep ? S.ep.frames.t.length : 0)}${L.error ? `<div class="gt" style="color:var(--red)">${esc(L.error)}</div>` : ''}`;
};

const CARDS = [
  ['forecast', 'Forecast & risk', 'Forecast', forecast], ['models', 'Model', 'Models', model], ['gate', 'Safety Gate', 'Safety Gate', gate],
  ['execution', 'Execution', 'Execution', execution], ['calibration', 'Calibration', 'Calibration', calibration], ['events', 'Events', 'Events', events],
];

export const glance = {
  html(ep) {
    const cards = ep.live ? [['settings', 'Orchestrator (LIVE)', 'Settings', live], ...CARDS] : CARDS;
    return `${CSS}<div class="gl" id="ov-gl">${cards.map(([id, title, tab]) => `<div class="card gc" data-goto="${id}" data-c="${id}" title="Open the ${tab} tab"><div class="gh"><span>${title}</span><span class="go">${tab} →</span></div><div class="gbody"></div></div>`).join('')}</div>`;
  },
  update(ep, t) {
    const host = document.getElementById('ov-gl');
    if (!host) return;
    [['settings', live], ...CARDS.map(([id, , , fn]) => [id, fn])].forEach(([id, fn]) => {
      const el = host.querySelector(`[data-c="${id}"] .gbody`);
      if (!el) return;
      const h = fn(ep, t);
      if (el._h !== h) { el._h = h; el.innerHTML = h; }
    });
  },
};
