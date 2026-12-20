// Readability layer (Tuan 19 items 1 and 15): data-kind legend, one guide for metrics, statuses, colours and data
// sources, controller colours shared with the thesis figures, and a Present mode that stays readable from the back
// of a room. Additive only: it styles and annotates what the pages already draw, it changes no number.
import { S } from './store.js';

const $ = (i) => document.getElementById(i);
const CSS = `
:root{--c1:#338ced;--c2:#e76624;--c3:#00a888;--c4:#d28e05}
html.light{--c1:#257de0;--c2:#f47230;--c3:#00b894;--c4:#f2a600}
.dk-bar{display:flex;flex-wrap:wrap;gap:14px;align-items:center;font-size:11.5px;color:var(--muted);margin:2px 0 0}
.dk-bar b{color:var(--text);font-weight:600}
.dk-i{display:inline-flex;align-items:center;gap:6px}
.dk-sw{display:inline-block;width:22px;height:0;border-top:2px solid var(--text)}
.dk-sw.p{border-top-style:dashed}.dk-sw.h{border-top-color:var(--muted);opacity:.6}
.dk-mode{padding:1px 7px;border:1px solid var(--line);border-radius:999px;color:var(--text)}
#gdModal{position:fixed;inset:0;background:rgba(3,7,12,.62);display:none;z-index:9000;align-items:flex-start;justify-content:center;overflow:auto;padding:40px 16px}
#gdModal.on{display:flex}
#gdModal .gd{background:var(--panel);border:1px solid var(--line);border-radius:12px;max-width:1080px;width:100%;padding:22px 26px;color:var(--text)}
#gdModal h3{margin:18px 0 8px;font-size:14px;letter-spacing:.05em;text-transform:uppercase;color:var(--muted)}
#gdModal table{width:100%;border-collapse:collapse;font-size:13px}
#gdModal td{border-top:1px solid var(--line);padding:6px 8px;vertical-align:top}
#gdModal td:first-child{white-space:nowrap;font-weight:600;width:210px}
#gdModal .x{float:right}
.gd-dot{display:inline-block;width:10px;height:10px;border-radius:50%;margin-right:6px;vertical-align:-1px}
/* Present mode: readable from a distance; secondary notes are said aloud, not printed small */
body.present .content{font-size:16px}
body.present .content .muted,body.present .content .note,body.present .content .tag,body.present .content th,
body.present .content td,body.present .content .label,body.present .content .kv,body.present .content small{font-size:14px !important}
body.present .content .title{font-size:15px !important}
body.present .content .metric-box .value,body.present .content .kpi .value{font-size:34px !important}
body.present svg text.pps-note,body.present #o3nr,body.present .dk-bar .dk-long{display:none}
body.present .content .lt,body.present .content .lgnote{display:none !important}
`;
const st = document.createElement('style'); st.id = 'polish-css'; st.textContent = CSS; document.head.appendChild(st);

const ROWS = (r) => `<table>${r.map(([k, v]) => `<tr><td>${k}</td><td>${v}</td></tr>`).join('')}</table>`;
const dot = (v) => `<span class="gd-dot" style="background:var(${v})"></span>`;
const GUIDE = `<div class="gd"><button class="btn x" id="gdClose">✕ Close</button><h2 style="margin:0">Guide: how to read the dashboard</h2>
<h3>Data kinds</h3>${ROWS([
  ['Measured', 'Solid line or plain number. Taken from the controllers (REPLAY: recorded in the episode; LIVE: read now).'],
  ['Predicted', 'Dashed line, hat symbol (Û). Output of the forecast or outcome model; it is never shown as a measurement.'],
  ['Historical', 'Grey, or the part of a chart left of the cursor. Past samples of the open episode.'],
  ['Aggregated', 'Evaluation Results and Campaign Files: numbers read from files in results/, computed by the analysis scripts over many episodes.'],
])}
<h3>Metrics</h3>${ROWS([
  ['U', 'Processed Packet-In rate / c_safe. U ≥ 1 means overload.'],
  ['c_safe', 'Safe capacity of a controller in Packet-In per second, measured by the capacity benchmark (about 921 to 927 for 4C40S).'],
  ['Û(t+h), h = 3 s', 'Forecast of U three seconds ahead.'],
  ['m_f', 'Forecast margin. Risk when Û + m_f ≥ 1 or when the measured U ≥ 1.'],
  ['Û_dst, m_U', 'Predicted destination load after a migration and its margin. The Safety Gate needs Û_dst + m_U ≤ 1.'],
  ['Valid', 'Fresh ∧ Complete ∧ Consistent (∧ Recovered). Without it no decision is made: INVALID_SNAPSHOT.'],
  ['Twinning rate', 'Share of valid snapshots in the last 60 s.'],
  ['M2', 'Overload time: seconds in which at least one controller has U ≥ 1.'],
  ['OE', 'Overload exposure: sum over controllers and time of max(0, U − 1) · dt.'],
  ['M3', 'Imbalance: time average of the standard deviation of U across controllers.'],
])}
<h3>Decision statuses (one per cycle)</h3>${ROWS([
  ['WARM-UP / DRY-RUN', 'First 30 s of an episode: the loop runs but nothing is executed.'],
  ['INVALID_SNAPSHOT', 'The Hard Gate failed; the cycle stops.'],
  ['NO_RISK', 'No controller at risk; nothing to do.'],
  ['DEFERRED', 'A transaction is running or the cooldown is active.'],
  ['NO_SAFE_ACTION', 'No candidate passed the Safety Gate; NO_MIGRATION is kept.'],
  ['NO_BENEFICIAL_ACTION', 'Safe candidates exist but none improves the load.'],
  ['ABORT_STALE_DECISION', 'The re-check on the newest snapshot failed just before execution.'],
  ['COMMITTED / RESTORED / FAILED', 'Migration done and verified / rolled back to the source / error (FAILED not tested).'],
])}
<h3>Markers used in tables</h3>${ROWS([
  ['PASS / FAIL', 'A Safety Gate check passed or failed. One FAIL rejects the candidate (no compensation).'],
  ['SKIPPED · NOT_CONFIGURED', 'The check exists but the policy sets no limit (quality_policy, dst_response in policy 4c-v1).'],
  ['SKIPPED · NOT_AVAILABLE', 'The input of the check was not available at that decision.'],
  ['NOT REACHED', 'The cycle stopped at an earlier step, by design.'],
  ['NOT RECORDED', 'The source data has no such field. The dashboard never fills or estimates it.'],
])}
<h3>Colours</h3>${ROWS([
  ['Controllers', `${dot('--c1')}C1 ${dot('--c2')}C2 ${dot('--c3')}C3 ${dot('--c4')}C4, the same colours as the thesis figures. Controllers are always labelled by name too.`],
  ['Status', `${dot('--green')}ok / valid / committed ${dot('--yellow')}warning ${dot('--orange')}risk ${dot('--red')}failure or invalid. Every status also has a text label.`],
])}
<h3>Data sources</h3>${ROWS([
  ['REPLAY', 'data/replay/&lt;set&gt;/episodes/*.json, exported from the run folders (snapshots, forecasts, decision records, faults). Values are copied; only U is recomputed with the run formula.'],
  ['LIVE', 'Orchestrator API through the local proxy: twin state and forecast every 1 s, health and transactions every 2 s.'],
  ['Results', 'results/campaign, results/sensitivity: written by the analysis scripts from the same episodes.'],
  ['Models', 'data/models/&lt;version&gt;/*.json: frozen artifacts (forecast-models-v4, post-migration-v2 for 4C40S).'],
])}</div>`;

function guide() {
  let m = $('gdModal');
  if (!m) { m = document.createElement('div'); m.id = 'gdModal'; m.innerHTML = GUIDE; document.body.appendChild(m);
    m.onclick = (e) => { if (e.target === m || e.target.id === 'gdClose') m.classList.remove('on'); }; }
  m.classList.add('on');
}
function bar() {
  const tb = document.querySelector('.tbar') || $('track')?.parentElement; if (!tb) return;
  let b = $('dkBar');
  if (!b) { b = document.createElement('div'); b.id = 'dkBar'; b.className = 'dk-bar'; tb.appendChild(b); }
  const live = S.set.mode === 'live';
  const html = `<span class="dk-mode">${live ? 'LIVE · measured now' : 'REPLAY · recorded episode'}</span>`
    + '<span class="dk-i"><i class="dk-sw"></i>measured</span><span class="dk-i"><i class="dk-sw p"></i>predicted</span>'
    + '<span class="dk-i"><i class="dk-sw h"></i>history</span>'
    + `<span class="dk-long">${live ? 'Numbers come from the running system.' : 'Every number comes from the episode file; nothing is simulated.'}</span>`;
  if (b.dataset.h !== html) { b.dataset.h = html; b.innerHTML = html; }
}
function button() {
  if ($('btnGuide')) return true;
  const host = $('btnPresent'); if (!host) return false;
  host.insertAdjacentHTML('beforebegin', '<button class="btn" id="btnGuide" title="Metrics, statuses, colours and data sources (g)">? Guide</button>');
  $('btnGuide').onclick = guide; return true;
}
document.addEventListener('keydown', (e) => {
  if (e.target.closest('input,select,textarea')) return;
  if (e.key === 'g') guide(); else if (e.key === 'Escape') $('gdModal')?.classList.remove('on');
});
let q = 0;
const tick = () => { if (q) return; q = requestAnimationFrame(() => { q = 0; button(); bar(); }); };
const boot = setInterval(() => { if (button() && $('page')) { clearInterval(boot); new MutationObserver(tick).observe(document.body, { childList: true, subtree: true }); tick(); } }, 80);
