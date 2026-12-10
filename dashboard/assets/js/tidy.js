// Compact interface layer (reversible): one-line status bar with a Details button, collapsible notes and reference cards,
// not-recorded items merged into one line, two-tier menu, tighter Present mode. Nothing is deleted, only hidden or folded.
import { S, saveSettings } from './store.js';
const $ = (i) => document.getElementById(i);
const HIDE = [1, 3, 4, 8, 10, 11].map((n) => `body.tidy:not(.det) .sbar .sb:nth-child(${n})`).join(',');
const CSS = `
body.tidy .sbar{height:auto;min-height:26px;padding:3px 18px;flex-wrap:nowrap;overflow:hidden}
${HIDE}{display:none}
body.tidy:not(.det) #epPill,body.tidy:not(.det) #scalePill,body.tidy:not(.det) #runPill{display:none}
body.tidy.det .sbar{flex-wrap:wrap}
body.tidy header .btn{white-space:nowrap}
body.tidy #btnDetails{min-width:96px}
body.tidy #btnTidy{min-width:118px}
body.tidy.det header{flex-wrap:wrap;height:auto;min-height:72px;padding-top:8px;padding-bottom:8px;row-gap:6px}
body.tidy.det header::after{content:'';order:2;flex-basis:100%;height:0}
body.tidy.det #epPill,body.tidy.det #scalePill,body.tidy.det #runPill{order:3}
body.tidy .lt:not(.open){white-space:nowrap;overflow:hidden;text-overflow:ellipsis;cursor:pointer}
body.tidy .lt::before{content:'\\24D8 ';color:var(--cyan)}
body.tidy .lt{display:none}
body.tidy .card.cc.cl > :not(.head){display:none}
body.tidy .card.cc > .head{cursor:pointer}
body.tidy .card.cc > .head .title::after{content:' \\25BE';color:var(--muted)}
body.tidy .card.cc.cl > .head .title::after{content:' \\25B8'}
body.tidy #o3k .metric-box:has(.tag){display:none}
body.tidy .cc > .card{margin-top:8px}
body.tidy .card.cc{margin:8px 0}
body.tidy .card.cc.cl{padding:9px 14px}
body.tidy .card.cc.cl > .head{margin:0}
body.tidy #jumpbar .btn{padding:3px 9px;font-size:11px}
body.tidy .tlegend{font-size:10px;margin-top:2px}
body.tidy:not(.det) .tlegend,body.tidy:not(.det) #jumpbar,body.tidy:not(.det) .dual-panel > .inline{display:none}
body.tidy .lgnote{display:none}
body.present .lt,body.present #jumpbar,body.present .card.cc{display:none}
body.present header .pill:not(#modePill),body.present #btnDetails,body.present #btnTidy{display:none}
`;
const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
const body = document.body;
function apply() { body.classList.toggle('tidy', S.set.tidy !== false); const b = $('btnTidy'); if (b) b.textContent = S.set.tidy !== false ? '▤ Compact: on' : '▤ Compact: off'; }
function theme() { document.documentElement.classList.toggle('light', S.set.theme === 'light'); const b = $('btnTheme'); if (b) b.textContent = S.set.theme === 'light' ? '☀ Light' : '☾ Dark'; }
function buttons() {
  const host = $('btnPresent'); if (!host || $('btnTidy')) return !!$('btnTidy');
  host.insertAdjacentHTML('beforebegin', '<button class="btn" id="btnDetails" title="Show the other status items">Details</button><button class="btn" id="btnTidy" title="Switch the compact layout on or off"></button><button class="btn" id="btnTheme" title="Switch between the dark and the light theme"></button>');
  $('btnDetails').onclick = () => body.classList.toggle('det');
  $('btnTidy').onclick = () => { S.set.tidy = S.set.tidy === false; saveSettings(); apply(); };
  $('btnTheme').onclick = () => { S.set.theme = S.set.theme === 'light' ? 'dark' : 'light'; saveSettings(); theme(); };
  theme();
  apply(); return true;
}
const FOLD = {
  overview: ['state of the system', 'compare with', 'episode outcome', '#ov-gl|Summary: forecast, model, safety gate, execution, calibration, events'],
  gate: ['candidate gate layers', 'candidate rejection reasons', 'no_migration reason codes', 'decision trace', 'ranking breakdown', 'how to read it'],
  forecast: ['model status'],
};
const opened = new Set();
function shell(el, label) {
  const w = document.createElement('div'); w.className = `card section cc${opened.has(label) ? '' : ' cl'}`;
  w.innerHTML = '<div class="head"><span class="title"></span><span class="muted">click to open</span></div>'; w.querySelector('.title').textContent = label;
  w.firstChild.onclick = () => { w.classList.toggle('cl'); w.classList.contains('cl') ? opened.delete(label) : opened.add(label); };
  el.before(w); w.appendChild(el);
}
function cards() {
  document.querySelectorAll('#page .muted:not(.lt), #page .note:not(.lt)').forEach((e) => { if (e.children.length <= 3 && e.textContent.length > 120 && !e.closest('table')) e.classList.add('lt'); });
  const id = document.querySelector('#nav button.active')?.dataset.page, list = FOLD[id] || [];
  list.filter((k) => k[0] === '#').forEach((k) => { const [sel, label] = k.split('|'), el = document.querySelector(`#page ${sel}`); if (el && !el.closest('.cc')) shell(el, label); });
  document.querySelectorAll('#page .card:not(.cc)').forEach((c) => {
    if (c.closest('.cc')) return;
    const t = c.querySelector('.title')?.textContent.trim().toLowerCase(); if (!t) return;
    const k = list.find((x) => x[0] !== '#' && t.startsWith(x)); if (k) shell(c, c.querySelector('.title').textContent.trim().replace(/ at t = .*/, ''));
  });
}
function nr() {
  const k = $('o3k'); if (!k) return;
  const labs = [...k.querySelectorAll('.metric-box')].filter((b) => b.querySelector('.tag')).map((b) => b.querySelector('.label')?.textContent.trim()).filter(Boolean);
  if ($('page')?.textContent.includes('role unavailable')) labs.push('Observed role');
  const txt = labs.length ? `Not recorded in this ${S.set.mode === 'live' ? 'run' : 'replay'}: ${labs.join(', ')}` : '';
  let e = $('o3nr'); if (!e) { e = document.createElement('div'); e.id = 'o3nr'; e.className = 'muted'; e.style.margin = '6px 0'; k.after(e); }
  if (e.dataset.t !== txt) { e.dataset.t = txt; e.textContent = txt; }
}
function fixSticky() {
  const hd = document.querySelector('header'), sb = $('sbar'); if (!hd || !sb) return;
  const f = () => { sb.style.top = hd.offsetHeight + 'px'; document.documentElement.style.setProperty('--hs', (hd.offsetHeight + sb.offsetHeight) + 'px'); };
  if (window.ResizeObserver) { const ro = new ResizeObserver(f); ro.observe(hd); ro.observe(sb); } f();
}
const GLOSS = {
  'u': 'U = processed Packet-In rate / c_safe. U >= 1 means the controller is overloaded.',
  'c_safe': 'c_safe = safe capacity of a controller in Packet-In per second. U is measured against it.',
  'safe capacity': 'Safe capacity c_safe in Packet-In per second. U is measured against it.',
  'source u': 'Utilization U of the controller that currently owns the switch.',
  'm_f': 'm_f = forecast margin: one-sided uncertainty added to the forecast. Upper bound = forecast + m_f.',
  'm_u': 'm_U = outcome margin: uncertainty added to the predicted destination U after a migration.',
  'm_u used': 'm_U used when the decision was made. Compare it with the observed error.',
  'ood': 'OOD = out of distribution: the forecast input is outside what the model was trained on, so a fallback predictor is used.',
  'twinning rate': 'Share of valid Twin snapshots in the recent window.',
  'quality score': 'Weighted data-quality score of the Twin snapshot (consistency, completeness, freshness, jitter, collection, twinning).',
  'covered by margin': 'Coverage: whether the observed error stayed within the margin that was used.',
  'cooldown': 'Cooldown: a switch or controller pair is not migrated again until a waiting time has passed.',
  'hard gate': 'Hard Gate = Fresh and Complete and Consistent. If it fails the Twin is invalid and no decision is made.',
  'm2': 'M2 = overload time: seconds in which at least one controller has U >= 1. Overload exposure OE = sum over controllers and time of max(0, U-1) x dt.',
  'm2 (s)': 'M2 = overload time: seconds in which at least one controller has U >= 1. Overload exposure OE = sum over controllers and time of max(0, U-1) x dt.',
  'overload time m2 (s)': 'M2 = overload time: seconds in which at least one controller has U >= 1. Overload exposure OE = sum over controllers and time of max(0, U-1) x dt.',
  'm2 (overload time) median by workload, 4c40s, 10 seeds': 'M2 = overload time: seconds in which at least one controller has U >= 1. Overload exposure OE = sum over controllers and time of max(0, U-1) x dt.',
  'm3': 'M3 = imbalance: time average of the standard deviation of U across controllers.',
  'mean imbalance m3': 'M3 = imbalance: time average of the standard deviation of U across controllers.',
  'imbalance m3': 'M3 = imbalance: time average of the standard deviation of U across controllers.',
};
function tips() {
  document.querySelectorAll('#page th, #page .title, #page .muted, #page .kpi div, #page td, #page b').forEach((el) => {
    if (el.title || el.children.length) return;
    const g = GLOSS[el.textContent.trim().toLowerCase()]; if (g) { el.title = g; el.style.cursor = 'help'; }
  });
}
let sched = 0;
const tick = () => { if (sched) return; sched = requestAnimationFrame(() => { sched = 0; buttons(); cards(); nr(); tips(); }); };
document.addEventListener('click', (e) => { const n = e.target.closest('.lt'); if (n && body.classList.contains('tidy')) n.classList.toggle('open'); });
const boot = setInterval(() => { const a = buttons(), p = $('page'); if (p && !p._tidy) { p._tidy = 1; new MutationObserver(tick).observe(p, { childList: true, subtree: true }); } apply(); if (a && p) { clearInterval(boot); tick(); fixSticky(); } }, 60);
