// Export menu (CSV / JSON / PNG of what is on screen) and short explanations on technical terms.
import { S, decisionAt } from './store.js';
import { $, esc } from './util.js';

const GLOSS = {
  'Hard Gate': 'The twin snapshot is usable only if it is fresh AND complete AND consistent.',
  'Quality Score': 'Weighted score of the snapshot (quality-score-v1): consistency 0.30, completeness 0.25, freshness 0.20, jitter 0.10, collection 0.10, twinning 0.05.',
  'm_U': 'Error margin added to the predicted destination utilization (split conformal, one-sided).',
  'm_f': 'Error margin of the load forecast; Û + m_f is the upper bound that raises the early alarm.',
  'OOD': 'Out of distribution: a feature left its training range, so the forecast falls back to persistence.',
  'NO_MIGRATION': 'The system keeps the current ownership. It is always an available action.',
  'COMMITTED': 'The role change was verified on the target controller and kept.',
  'RESTORED': 'The role change failed verification and the previous ownership was restored.',
  'NOT RECORDED': 'This value was not stored in the recording, so it is not shown. It is never estimated.',
  'NOT REACHED': 'The decision stopped before this stage.',
  'SKIPPED': 'The check was not run (for example NOT_CONFIGURED). It is not a pass.',
  'twinning rate': 'Share of expected snapshots that the twin built successfully.',
  'U': 'Controller utilization = processed Packet-In rate / safe capacity. U ≥ 1 is overload.',
};

function download(name, mime, text) {
  const a = document.createElement('a'), url = URL.createObjectURL(new Blob([text], { type: mime }));
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000);
}
const csv = (rows) => rows.map((r) => r.map((v) => (v == null ? '' : /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : v)).join(',')).join('\n');

function exportPng(name) {
  const svg = [...document.querySelectorAll('main svg')].find((s) => s.getBoundingClientRect().width > 200 && s.getBoundingClientRect().top < innerHeight);
  if (!svg) return 'No chart is visible on this page.';
  const cs = getComputedStyle(document.documentElement);
  let x = new XMLSerializer().serializeToString(svg).replace(/var\((--[\w-]+)\)/g, (_, v) => cs.getPropertyValue(v).trim() || '#ccc');
  const w = svg.viewBox?.baseVal?.width || svg.clientWidth, h = svg.viewBox?.baseVal?.height || svg.clientHeight;
  const img = new Image();
  img.onload = () => { const c = document.createElement('canvas'); c.width = w * 2; c.height = h * 2; const g = c.getContext('2d'); g.fillStyle = '#09111b'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height); c.toBlob((b) => { const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = name; a.click(); }); };
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(x);
  return null;
}

function run(kind) {
  const ep = S.ep; if (!ep) return 'No episode is loaded.';
  const id = ep.episode?.id || 'episode', f = ep.frames, C = ep.controllers;
  if (kind === 'frames') return download(`${id}_frames.csv`, 'text/csv', csv([['t', 'snapshot_id', 'valid', 'fresh', 'complete', 'consistent', 'twinning_rate', 'quality_score', ...C.map((c) => 'u_' + c), ...C.map((c) => 'pps_' + c)], ...f.t.map((t, i) => [t, f.snapshot_id?.[i], f.valid?.[i], f.fresh?.[i], f.complete?.[i], f.consistent?.[i], f.twinning_rate?.[i], f.quality_score?.[i], ...C.map((c) => f.u[c]?.[i]), ...C.map((c) => f.pps?.[c]?.[i])])])), null;
  if (kind === 'events') return download(`${id}_events.csv`, 'text/csv', csv([['t', 'kind', 'text'], ...(ep.events || []).map((e) => [e.t, e.kind, e.text])])), null;
  if (kind === 'decisions') return download(`${id}_decisions.json`, 'application/json', JSON.stringify(ep.decisions, null, 2)), null;
  if (kind === 'decision') { const d = S.sel?.decision || decisionAt(ep, S.t); return d ? (download(`${id}_decision_t${d.t}.json`, 'application/json', JSON.stringify(d, null, 2)), null) : 'No decision at this time.'; }
  if (kind === 'png') return exportPng(`${id}_chart.png`);
  return null;
}

export function initTools() {
  const host = $('btnPresent'); if (!host || $('btnExport')) return;
  const b = document.createElement('button'); b.className = 'btn'; b.id = 'btnExport'; b.textContent = '⇩ Export'; b.title = 'Export the loaded episode (CSV, JSON, PNG)';
  host.before(b);
  const m = document.createElement('div'); m.id = 'exMenu'; m.style.cssText = 'position:fixed;z-index:60;display:none;background:#0d1a28;border:1px solid #223548;border-radius:8px;padding:6px;min-width:230px';
  m.innerHTML = [['frames', 'Frames (CSV): U, quality, twinning'], ['events', 'Events (CSV)'], ['decisions', 'All decisions (JSON)'], ['decision', 'Decision at the current time (JSON)'], ['png', 'Visible chart (PNG)']].map(([k, l]) => `<button class="btn" data-ex="${k}" style="display:block;width:100%;text-align:left;margin:2px 0">${l}</button>`).join('') + '<div id="exMsg" class="muted" style="padding:4px 6px"></div>';
  document.body.appendChild(m);
  b.onclick = (e) => { e.stopPropagation(); const r = b.getBoundingClientRect(); m.style.top = r.bottom + 6 + 'px'; m.style.left = Math.max(8, r.right - 230) + 'px'; m.style.display = m.style.display === 'none' ? 'block' : 'none'; $('exMsg').textContent = ''; };
  m.onclick = (e) => { const t = e.target.closest('[data-ex]'); if (t) { const msg = run(t.dataset.ex); $('exMsg').textContent = msg || 'Downloaded.'; } };
  document.addEventListener('click', (e) => { if (!m.contains(e.target) && e.target !== b) m.style.display = 'none'; });
  // Explanations: exact-text match on small labels, refreshed when the page changes.
  const apply = () => document.querySelectorAll('main th, main .title, main .tag, main label, main .kv > span, main .muted b').forEach((el) => {
    if (el.title || el.children.length > 1) return;
    const k = el.textContent.trim(); if (GLOSS[k]) el.title = GLOSS[k];
  });
  let pend = false;
  new MutationObserver(() => { if (!pend) { pend = true; setTimeout(() => { pend = false; apply(); }, 300); } }).observe(document.querySelector('main'), { childList: true, subtree: true });
  apply();
}
