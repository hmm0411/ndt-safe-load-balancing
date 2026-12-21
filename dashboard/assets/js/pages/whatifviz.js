// What-if, before and after on the topology (N1, Tuan 19 item 3).
// Two small topologies side by side: the SDN as measured (snapshot) and the Twin prediction for one candidate
// (the switch drawn under its destination). Pair imbalance before and after, the margin and the 11 Safety Gate checks.
// Every predicted number is the backend's or the record's; nothing is predicted here. Ownership is never changed.
import { S, frameAt, decisionAt, seek } from '../store.js';
import { esc, fmt, ctlColor, upper } from '../util.js';
import { checkResults, checksTable } from './gatechecks.js';

const NR = '<span class="tag">NOT RECORDED</span>';
const CSS = `.wv-grid{display:grid;grid-template-columns:minmax(0,1fr) 96px minmax(0,1fr);gap:0;align-items:stretch}.wv-grid svg{width:100%;height:auto;display:block}
.wv-side{border:1.5px solid var(--line);border-radius:12px;padding:10px 12px 6px;background:var(--panel2)}
.wv-side.after{border:1.5px dashed var(--cyan);background:rgba(50,184,255,.06)}
.wv-mid{display:flex;flex-direction:column;align-items:center;justify-content:center;color:var(--cyan);text-align:center;font-size:11px;font-weight:700;gap:2px}
.wv-mid b{font-size:30px;line-height:1}.wv-mid{font-size:13px;color:var(--muted);font-weight:600}.wv-mid em{font-style:normal;font-size:20px;font-weight:900;color:var(--text)}.wv-mid i{font-style:normal;font-weight:900}.wv-mid b{color:var(--cyan)}
.wv-cap{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px;flex-wrap:wrap}
.wv-badge{display:inline-block;border-radius:6px;padding:3px 10px;font-weight:800;font-size:13px;letter-spacing:.04em}
.wv-badge.b{background:#5d6f84;color:#fff}.wv-badge.a{background:var(--cyan);color:#05121d}
.wv-k{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;margin:12px 0}.wv-k div{border:1px solid var(--line);border-radius:8px;padding:8px 10px}
.wv-k span{display:block;color:var(--muted);font-size:12px}.wv-k b{font-size:20px}
.wv-ck{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px;margin-top:6px}
.wv-ck div{border:1px solid var(--line);border-radius:8px;padding:5px 8px;display:flex;justify-content:space-between;gap:6px;align-items:center;font-size:13px}
.wv-ck b{font-size:11px;border-radius:5px;padding:1px 6px}.wv-ck .p{background:#12452f;color:#78e0bb}.wv-ck .f{background:#4a1d22;color:#ff9c9c}.wv-ck .s{background:#3a3320;color:#f3c24f}.wv-ck .x{background:#1a2735;color:#8ea3b9}
@media (max-width:1100px){.wv-ck{grid-template-columns:repeat(2,minmax(0,1fr))}.wv-grid{grid-template-columns:1fr}.wv-mid{flex-direction:row;padding:6px 0}.wv-mid b{transform:rotate(90deg)}.wv-k{grid-template-columns:repeat(2,minmax(0,1fr))}}`;
function css() { if (!document.getElementById('wv-css')) { const s = document.createElement('style'); s.id = 'wv-css'; s.textContent = CSS; document.head.appendChild(s); } }

/* One small topology. owner[i] = controller of switch i; val[c] = {u, sub, dim}. */
function topo(ep, owner, val, sw, after) {
  const C = ep.controllers, N = C.length, W = 520, cw = W / N, cols = Math.max(2, Math.floor((cw - 16) / 20));
  const per = C.map((c) => ep.switches.filter((_, i) => owner[i] === c));
  const rowsMax = Math.max(1, ...per.map((l) => Math.ceil(l.length / cols)));
  const H = 96 + rowsMax * 20 + 16;
  let s = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${after ? 'Predicted' : 'Measured'} topology">`;
  C.forEach((c, k) => {
    const x = k * cw + 6, w = cw - 12, v = val[c] || {}, col = ctlColor(ep, c), u = v.u;
    const fill = u == null ? 0 : Math.min(1, u / 1.2), over = u != null && u >= 1;
    s += `<g opacity="${v.dim ? 0.55 : 1}"><rect x="${x}" y="4" width="${w}" height="74" rx="8" fill="#0b1520" stroke="${col}" stroke-width="${v.dim ? 1 : 2}"/>`
      + `<text x="${x + 9}" y="22" fill="#cfe3f5" font-size="13" font-weight="800">${esc(upper(c))}</text>`
      + `<text x="${x + w - 9}" y="22" fill="#8ea3b9" font-size="11" text-anchor="end">${esc(v.sub || '')}</text>`
      + `<text x="${x + 9}" y="48" fill="${over ? '#ff9c9c' : '#e9f1f8'}" font-size="21" font-weight="900">${u == null ? '—' : fmt(u, 2)}</text>`
      + `<rect x="${x + 9}" y="58" width="${w - 18}" height="8" rx="4" fill="#07101a" stroke="#1c2c3e"/>`
      + `<rect x="${x + 9}" y="58" width="${(w - 18) * fill}" height="8" rx="4" fill="${over ? 'var(--red)' : u >= 0.8 ? 'var(--yellow)' : 'var(--green)'}"/>`
      + `<line x1="${x + 9 + (w - 18) / 1.2}" x2="${x + 9 + (w - 18) / 1.2}" y1="54" y2="70" stroke="#efbd55" stroke-dasharray="2 2"/></g>`;
    per[k].forEach((id, j) => {
      const cx = x + 12 + (j % cols) * 20, cy = 96 + Math.floor(j / cols) * 20, me = id === sw;
      s += me ? `<circle cx="${cx}" cy="${cy}" r="8.5" fill="${col}" stroke="#fff" stroke-width="2" ${after ? 'stroke-dasharray="3 2"' : ''}/><text x="${cx}" y="${cy - 12}" fill="#fff" font-size="11" font-weight="800" text-anchor="middle">${esc(sw)}</text>`
        : `<circle cx="${cx}" cy="${cy}" r="5" fill="${col}" opacity=".75"><title>${esc(id)}</title></circle>`;
    });
  });
  return `${s}</svg>`;
}

/**
 * cand: { sw, src, dst, pred_src, pred_dst, margin, upper, pred_imbalance, failed, skipped, passed, precheck, safe, score, status }
 * f: the snapshot the evaluation used (frameAt).
 */
export function whatIfVisual(ep, f, cand, { source = 'record', gateNote = '' } = {}) {
  css();
  const { sw, src, dst } = cand, i = ep.switches.indexOf(sw);
  const before = Object.fromEntries(ep.controllers.map((c) => [c, { u: f.u[c], sub: c === src ? 'source' : c === dst ? 'destination' : '' }]));
  const ownA = f.owner.slice(); if (i >= 0) ownA[i] = dst;
  const after = Object.fromEntries(ep.controllers.map((c) => [c, c === src ? { u: cand.pred_src, sub: cand.pred_src == null ? 'Û not predicted' : 'Û after' }
    : c === dst ? { u: cand.pred_dst, sub: cand.upper == null ? 'Û after' : `upper ${fmt(cand.upper, 2)}` } : { u: f.u[c], sub: 'unchanged', dim: true }]));
  const ib = f.u[src] == null || f.u[dst] == null ? null : Math.abs(f.u[src] - f.u[dst]) / 2;   // the ranking's definition: |U_src - U_dst| / 2
  const rows = checkResults({ passed: cand.passed || null, failed: cand.failed || [], skipped: cand.skipped || [], precheck: cand.precheck || [] });
  const gate = gateNote ? '<span class="tag">not evaluated</span>' : cand.precheck?.length ? '<span class="tag bad">REMOVED AT PRE-CHECK</span>' : cand.safe === true ? '<span class="tag ok">SAFE</span>' : cand.safe === false ? '<span class="tag bad">UNSAFE</span>' : '<span class="tag">see checks</span>';
  const src2 = source === 'record' ? 'recorded evaluation' : source === 'predict' ? 'backend prediction' : 'backend evaluation';
  return `<div class="wv-grid"><div class="wv-side"><div class="wv-cap"><span class="wv-badge b">BEFORE · measured</span><span class="muted">SDN now · snapshot ${esc(f.id || '—')}</span></div>${topo(ep, f.owner, before, sw, false)}</div>
      <div class="wv-mid"><b>→</b><span>Move switch</span><em>${esc(sw)}</em><span>from <i style="color:${ctlColor(ep, src)}">${esc(upper(src))}</i></span><span>to <i style="color:${ctlColor(ep, dst)}">${esc(upper(dst))}</i></span></div>
      <div class="wv-side after"><div class="wv-cap"><span class="wv-badge a">AFTER · predicted</span><span class="muted">Twin prediction · ${src2}</span></div>${topo(ep, ownA, after, sw, true)}</div></div>
    <div class="wv-k"><div><span>Pair imbalance before |U_src − U_dst| / 2</span><b>${fmt(ib, 3)}</b></div>
      <div><span>Pair imbalance after (predicted)</span><b>${cand.pred_imbalance == null ? '—' : fmt(cand.pred_imbalance, 3)}</b>${cand.pred_imbalance == null ? '<span>only for candidates that reached ranking</span>' : ''}</div>
      <div><span>Û_dst + m_U = upper bound</span><b>${cand.pred_dst == null ? '—' : `${fmt(cand.pred_dst, 2)} + ${fmt(cand.margin, 3)}`}</b><span>${cand.upper == null ? '' : `= ${fmt(cand.upper, 3)} (limit 1.0)`}</span></div>
      <div><span>Safety Gate</span><b>${gate}</b>${cand.score != null ? `<span>ranking score ${fmt(cand.score, 3)}</span>` : ''}</div></div>
    <div class="note" style="margin-bottom:8px"><b>Prediction only:</b> nothing is executed, the owner of ${esc(sw)} does not change.</div>
    ${gateNote ? `<div class="note">${gateNote}</div>` : compactChecks(rows, cand.precheck)}`;
}

// The 11 Safety Gate checks as one compact grid (full wording on hover), so the card fits one screen.
const SHORT = ['Snapshot valid', 'Quality ≥ policy', 'Destination connected', 'Destination not at risk', 'No running transaction', 'Cooldown over', 'Prediction ready',
  'Û_dst + m_U ≤ 1', 'R̂95_dst + m_R ≤ max', 'Source relief > 0', 'Relief ≥ 0.037'];
function compactChecks(rows, pre = []) {
  const n = (k) => rows.filter((r) => r.st === k).length, cls = { PASS: 'p', FAIL: 'f', SKIPPED: 's' };
  const head = rows.every((r) => r.st === 'NOT RUN') ? `<b>0 of 11 checks ran</b>: removed by the structural pre-check${pre.length ? ` (<b>${pre.map((x) => esc(String(x))).join(', ')}</b>)` : ''}.`
    : `<b>Safety Gate, 11 checks:</b> ${n('PASS')} pass · ${n('FAIL')} fail · ${n('SKIPPED')} skipped. Safe only when no check fails.`;
  return `<div style="margin-top:4px">${head}</div><div class="wv-ck">${rows.map((r, i) => `<div title="${esc(r.text)} (${esc(r.name)})${r.why ? ' · ' + esc(r.why) : ''}"><span>${i + 1}. ${esc(SHORT[i] || r.text)}</span><b class="${cls[r.st] || 'x'}">${esc(r.st)}</b></div>`).join('')}</div>`;
}

/* REPLAY: the recorded dry-run evaluation of a decision, one candidate at a time. */
let pickId = null;
export function recordedWhatIf(host) {
  const ep = S.ep;
  const L = ep.decisions.filter((d) => d.candidates?.length && d.t <= S.t + 1e-6);
  const d = (S.sel.decision && S.sel.decision.candidates?.length && ep.decisions.includes(S.sel.decision)) ? S.sel.decision : L[L.length - 1] || null;
  if (!d) {
    const nx = ep.decisions.find((x) => x.candidates?.length);
    host.innerHTML = `<div class="card section"><div class="head"><span class="title">Recorded what-if</span></div><div class="muted">No decision with candidates up to t = ${fmt(S.t, 1)} s.${nx ? ` <a class="lk" data-go="${nx.t}">Go to the first one (t = ${fmt(nx.t, 1)} s)</a>` : ''}</div></div>`;
    host.onclick = (e) => { const g = e.target.closest('[data-go]'); if (g) seek(+g.dataset.go); };
    return;
  }
  const C = d.candidates, sel = d.selected?.candidate_id;
  if (!C.some((c) => c.id === pickId)) pickId = sel || (C.find((c) => c.safe) || C[0]).id;
  const c = C.find((x) => x.id === pickId), f = frameAt(ep, d.t - 1e-6);
  const opt = (x) => `<option value="${esc(x.id)}" ${x.id === pickId ? 'selected' : ''}>${esc(x.switch)} ${esc(upper(x.src))} → ${esc(upper(x.dst))} · ${x.precheck?.length ? 'pre-check' : x.safe ? 'safe' : 'unsafe'}${x.id === sel ? ' · selected' : ''}</option>`;
  const cur = decisionAt(ep, S.t);
  host.innerHTML = `<div class="card section"><div class="head"><span class="title">Recorded what-if: before and after for one candidate</span><span class="muted">decision t = ${fmt(d.t, 1)} s · ${esc(d.status)}${d.mode === 'dry_run' ? ' · warm-up dry-run' : ''}${cur && cur !== d ? ' · latest decision with candidates' : ''}</span></div>
    <div class="inline" style="gap:10px;margin-bottom:10px"><label>Candidate <select class="select" id="wv-c">${C.map(opt).join('')}</select></label><span class="muted">${C.length} candidates · ${C.filter((x) => x.safe).length} safe</span></div>
    ${whatIfVisual(ep, f, { sw: c.switch, src: c.src, dst: c.dst, pred_src: c.pred_src, pred_dst: c.pred_dst, margin: c.margin, upper: c.upper, pred_imbalance: c.pred_imbalance, failed: c.failed, skipped: c.skipped, precheck: c.precheck, safe: c.safe, score: c.score })}</div>`;
  host.querySelector('#wv-c').onchange = (e) => { pickId = e.target.value; recordedWhatIf(host); };
}
