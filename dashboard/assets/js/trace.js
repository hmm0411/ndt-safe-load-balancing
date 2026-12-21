// Decision layer (Tuan 19 items 4, 5, 6, 7). Additive: reads the open episode, draws extra cards, changes no number.
//  4  Decision Trace: one bar on every decision tab, 8 steps from snapshot to margin feedback; a decision can be pinned
//     so the same decision stays in view while moving between tabs.
//  5  Why this action: ranking components, weights and the reason for the choice (or for NO_MIGRATION).
//  6  Early warning: for each overload onset, when the forecast upper bound first flagged it.
//  7  Cooldown and recovery: DEFERRED windows after each migration and the invalid periods of the twin.
import { S, on, seek, decisionAt } from './store.js';
import { esc, fmt, ctlColor, upper } from './util.js';

const $ = (i) => document.getElementById(i);
const TABS = new Set(['overview', 'twin', 'forecast', 'gate', 'execution', 'calibration', 'events']);
const EXEC = new Set(['COMMITTED', 'RESTORED', 'FAILED']);
// Effective weights of ranking-policy-4c-v1 and v1 (enabled components renormalised to 1): used only when the record has none.
const W_DEFAULT = { source_relief: 0.3125, destination_headroom: 0.25, imbalance: 0.25, global_improvement: 0.1875 };
const COMP = [['source_relief', 'Source relief', 'source_relief'], ['destination_headroom', 'Destination headroom', 'destination_headroom'], ['imbalance', 'Imbalance gain', 'imbalance_gain'],
  ['response', 'Response', 'response_headroom_ms'], ['global_improvement', 'Global improvement', 'max_utilization_gain'], ['migration_cost', 'Migration cost', 'migration_cost']];
const CSS = `
.tr-bar{margin:0 0 14px;padding:12px 16px;border:1px solid var(--line);border-left:4px solid var(--cyan);border-radius:10px;background:var(--panel)}
.tr-top{display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between}
.tr-id{font-family:var(--mono,monospace);font-size:12px;color:var(--muted)}
.tr-steps{display:grid;grid-template-columns:repeat(8,minmax(0,1fr));gap:6px;margin-top:10px}
.tr-s{border:1px solid var(--line);border-radius:8px;padding:6px 8px;cursor:pointer;background:var(--panel2);min-height:58px}
.tr-s:hover{border-color:var(--cyan)}

.tr-s>b{display:block;font-size:12px}.tr-s>span{display:block;overflow-wrap:anywhere;font-size:11.5px;color:var(--muted);margin-top:2px;line-height:1.3}
.tr-s.ok{border-top:3px solid var(--green)}.tr-s.stop{border-top:3px solid var(--yellow)}.tr-s.bad{border-top:3px solid var(--red)}.tr-s.na{opacity:.5;border-top:3px solid var(--line)}
.tr-pin.on{border-color:var(--cyan);color:var(--cyan)}
.x-card table td,.x-card table th{padding:5px 8px}.x-card .num{text-align:right;font-variant-numeric:tabular-nums}
.x-card tr.sel td{background:rgba(50,184,255,.10)}
.x-why{margin:6px 0 10px}
.x-card a.lk{color:var(--cyan);text-decoration:underline;cursor:pointer}
@media (max-width:1300px){.tr-steps{grid-template-columns:repeat(4,minmax(0,1fr))}}
body.present .tr-s>span{font-size:13px}body.present .tr-s>b{font-size:14px}
`;
const st = document.createElement('style'); st.id = 'trace-css'; st.textContent = CSS; document.head.appendChild(st);

const pageId = () => document.querySelector('#nav button.active')?.dataset.page || location.hash.slice(1) || 'overview';
let pin = null; // {ep, id}
const pinned = () => (pin && S.ep && pin.ep === S.ep.episode.id ? S.ep.decisions.find((d) => d.id === pin.id) || null : null);
const live = (ep) => ep.decisions.filter((d) => d.mode !== 'dry_run');
function current() {
  const p = pinned(); if (p) return p;
  const d = S.ep && decisionAt(S.ep, S.t);
  return d || null;
}
const dot = (c) => (S.ep ? `<span class="cdot" style="background:${ctlColor(S.ep, c)}"></span>${esc(upper(c))}` : esc(c));
const move = (x) => (x ? `${esc(x.switch)} ${dot(x.src)} → ${dot(x.dst)}` : '');

/* ---------- 4. Decision Trace ---------- */
function steps(d) {
  const ep = S.ep, st = d.status, fu = d.funnel || {}, sel = d.selected, tx = d.transaction, post = d.actual_post, fb = d.margin_feedback;
  const reached = (k) => {
    const order = { INVALID_SNAPSHOT: 1, NOT_READY: 2, NO_RISK: 2, DEFERRED: 2, ONE_SHOT_DONE: 2, NO_SAFE_ACTION: 4, NO_BENEFICIAL_ACTION: 5, SELECTED: 5, ABORT_STALE_DECISION: 5 };
    const last = EXEC.has(st) ? 8 : order[st] ?? 1; return k <= last;
  };
  const fr = ep.frames, i = Math.max(0, fr.t.findIndex((x) => x >= d.t) - 1);
  const s = [];
  s.push({ k: 1, tab: 'twin', t: d.t, name: 'Snapshot', cls: st === 'INVALID_SNAPSHOT' ? 'bad' : 'ok',
    txt: `${esc(d.snapshot_id || 'not recorded')} · ${st === 'INVALID_SNAPSHOT' ? 'INVALID: cycle stops' : (fr.valid[i] === false ? 'invalid' : 'valid')}` });
  s.push({ k: 2, tab: 'forecast', t: d.t, name: 'Forecast and risk', cls: !reached(2) ? 'na' : (d.at_risk?.length ? 'ok' : 'stop'),
    txt: !reached(2) ? 'not reached' : st === 'NOT_READY' ? 'forecast not ready' : st === 'DEFERRED' ? esc(d.detail || 'deferred') : st === 'ONE_SHOT_DONE' ? 'one-shot method: already migrated once' : d.at_risk?.length ? `at risk: ${d.at_risk.map(dot).join(' ')}` : 'no risk: cycle stops' });
  s.push({ k: 3, tab: 'gate', t: d.t, name: 'Candidates', cls: !reached(3) || fu.raw == null ? 'na' : 'ok',
    txt: fu.raw == null || !reached(3) ? 'not reached' : `${fu.raw} generated · ${fu.eligible ?? '—'} after pre-check` });
  s.push({ k: 4, tab: 'gate', t: d.t, name: 'Safety Gate', cls: !reached(4) || fu.safe == null ? 'na' : fu.safe ? 'ok' : 'stop',
    txt: !reached(4) || fu.safe == null ? 'not reached' : `${fu.safe} safe of ${fu.evaluated ?? fu.raw}${Object.keys(d.reasons || {}).length ? ` · ${esc(Object.entries(d.reasons).sort((a, b) => b[1] - a[1])[0][0])}` : ''}` });
  s.push({ k: 5, tab: 'gate', t: d.t, name: 'Ranking', cls: !reached(5) ? 'na' : sel ? 'ok' : 'stop',
    txt: !reached(5) ? 'not reached' : sel ? `${move(sel)} · score ${fmt(sel.score, 3)}` : 'NO_MIGRATION kept' });
  const t1 = tx && tx.duration_s != null ? d.t + tx.duration_s : d.t;
  s.push({ k: 6, tab: 'execution', t: d.t, name: 'Transaction', cls: !tx ? 'na' : tx.status === 'COMMITTED' ? 'ok' : 'bad',
    txt: !tx ? (st === 'SELECTED' ? 'dry-run: not executed' : st === 'ABORT_STALE_DECISION' ? 're-check failed: aborted' : 'not reached') : `${esc(tx.transaction_id || '')} · ${esc(tx.status)} · ${fmt(tx.duration_s, 2)} s` });
  const rv = d.revalidation;
  s.push({ k: 7, tab: 'execution', t: t1, name: 'Verification', cls: !tx ? 'na' : tx.status === 'COMMITTED' ? 'ok' : 'bad',
    txt: !tx ? 'not reached' : `re-check ${rv?.passed ? 'PASS' : 'FAIL'} · ${tx.status === 'COMMITTED' ? 'role, Packet-In, Flow-Mod verified' : tx.status === 'RESTORED' ? 'failed: owner restored' : esc(tx.failure_reason || tx.status)}` });
  const pred = sel && sel.pred_dst != null ? sel.pred_dst + (sel.margin || 0) : null, mf = fb?.margin;
  s.push({ k: 8, tab: 'calibration', t: d.t, name: 'Outcome and margin', cls: !post ? 'na' : fb?.covered === false ? 'stop' : 'ok',
    txt: !post ? (EXEC.has(st) ? 'not recorded' : 'not reached') : `U_dst ${fmt(post.u_dst, 2)} measured · Û ${fmt(sel?.pred_dst, 2)}, upper ${fmt(pred, 2)}${fb ? ` · ${fb.covered ? 'covered' : 'missed'}` : ''}${mf ? ` · m_U ${fmt(mf.initial, 4)}→${fmt(mf.value, 4)}` : ''}` });
  return s;
}
function traceBar() {
  const page = $('page'); if (!page || !S.ep || !TABS.has(pageId())) { $('trBar')?.remove(); return; }
  let bar = $('trBar');
  if (!bar) {
    bar = document.createElement('div'); bar.id = 'trBar'; bar.className = 'tr-bar'; page.prepend(bar);
    bar.onclick = (e) => {
      const p = e.target.closest('[data-pin]');
      if (p) { const d = current(); pin = pinned() ? null : d ? { ep: S.ep.episode.id, id: d.id } : null; if (pin && d) S.sel.decision = d; S.sel.pin = pin ? d : null; draw(true); return; }
      if (e.target.closest('[data-golive]')) { pin = null; S.sel.pin = null; seek(S.ep.duration); draw(true); return; }
      const ls = e.target.closest('[data-last]');
      if (ls) { const d = S.ep.decisions.find((x) => x.id === ls.dataset.last); if (d) { pin = { ep: S.ep.episode.id, id: d.id }; S.sel.decision = d; S.sel.pin = d; if (!S.ep.live) seek(d.t); draw(true); } return; }
      const nx = e.target.closest('[data-nx]');
      if (nx) { const L = live(S.ep).filter((x) => x.funnel?.raw || EXEC.has(x.status)), c = current(), dir = +nx.dataset.nx;
        const d = dir > 0 ? L.find((x) => x.t > (c?.t ?? S.t) + 1e-6) : [...L].reverse().find((x) => x.t < (c?.t ?? S.t) - 1e-6);
        if (d) { pin = { ep: S.ep.episode.id, id: d.id }; S.sel.decision = d; S.sel.pin = d; seek(d.t); } return; }
      const s = e.target.closest('[data-step]'); if (!s) return;
      const d = current(); if (!d) return;
      pin = { ep: S.ep.episode.id, id: d.id }; S.sel.decision = d; S.sel.pin = d;
      const tab = s.dataset.tab, t = +s.dataset.t;
      if (pageId() !== tab) location.hash = tab;
      setTimeout(() => seek(t), 30);
    };
  } else if (bar.parentNode !== page || page.firstChild !== bar) page.prepend(bar);
  const d = current();
  const busy = (x) => x && (x.funnel?.raw || x.candidates?.length || EXEC.has(x.status));
  const last = !pinned() && !busy(d) ? [...S.ep.decisions].reverse().find((x) => x.t <= S.t + 1e-6 && busy(x)) : null;
  const behind = S.ep.live && S.t < (S.ep.duration || 0) - 2;
  const extra = (last ? `<button class="btn" data-last="${esc(last.id)}" title="Pin it: every tab then shows this decision">Last decision with candidates: t = ${fmt(last.t, 1)} s · ${esc(last.status)} ▸</button>` : '')
    + (behind ? '<button class="btn" data-golive="1" title="Follow the running system again">● Back to live</button>' : '');
  const html = !d ? `<div class="tr-top"><b>Decision trace</b><span class="inline" style="gap:6px"><span class="muted">No decision yet at t = ${fmt(S.t, 1)} s (warm-up or before the first cycle).</span>${extra}</span></div>`
    : `<div class="tr-top"><span><b>Decision trace</b> · t = ${fmt(d.t, 1)} s · <b>${esc(d.status)}</b>${d.mode === 'dry_run' ? ' · <span class="tag warn">WARM-UP · DRY-RUN</span>' : ''}${d.selected ? ` · ${move(d.selected)}` : ''}</span>`
      + `<span class="inline" style="gap:6px">${extra}<span class="tr-id">${esc(d.id || '')}</span><button class="btn" data-nx="-1" title="Previous decision with candidates or a migration">◀</button><button class="btn" data-nx="1" title="Next decision with candidates or a migration">▶</button>`
      + `<button class="btn tr-pin ${pinned() ? 'on' : ''}" data-pin="1" title="Keep this decision in view on every tab">${pinned() ? '📌 Pinned · unpin' : '📌 Pin'}</button></span></div>`
      + `<div class="tr-steps">${steps(d).map((s) => `<div class="tr-s ${s.cls}" data-step="${s.k}" data-tab="${s.tab}" data-t="${s.t}" title="Open ${s.tab}"><b>${s.k}. ${s.name}</b><span>${s.txt}</span></div>`).join('')}</div>`;
  if (bar.dataset.h !== html) { bar.dataset.h = html; bar.innerHTML = html; }
}

/* ---------- 5. Why this action ---------- */
function whyCard() {
  const page = $('page'); if (!page || pageId() !== 'gate' || !S.ep) { $('xWhy')?.remove(); return; }
  let el = $('xWhy');
  if (!el) { el = document.createElement('div'); el.id = 'xWhy'; el.className = 'card section x-card'; ($('trBar') || page.firstChild)?.after(el); }
  let d = current();
  if (d && !pinned() && !d.candidates?.length && S.sel.gateView !== 'now') {   // same choice as the Gate page below
    d = [...S.ep.decisions].reverse().find((x) => x.t <= S.t + 1e-6 && x.candidates?.length) || d;
  }
  let html = '<div class="head"><span class="title">Why this action: ranking components and weights</span><span class="muted">ranking runs only on safe candidates; NO_MIGRATION is always in the action set</span></div>';
  if (!d || !d.candidates?.length) {
    html += `<div class="muted">No candidates at this decision (${esc(d?.status || 'none')}): ranking did not run.</div>`;
  } else {
    const m = S.ep.episode.method || '', W = d.weights || (/rank\d/.test(m) ? null : W_DEFAULT);
    const cols = COMP.filter(([k]) => (W ? W[k] > 0 : ['source_relief', 'destination_headroom', 'imbalance', 'global_improvement'].includes(k)));
    const safe = d.candidates.filter((c) => c.safe && c.score != null)
      .sort((a, b) => (a.rank != null && b.rank != null ? a.rank - b.rank : b.score - a.score || (a.upper ?? 9) - (b.upper ?? 9) || String(a.id).localeCompare(String(b.id))));
    const hasComp = safe.some((c) => c.source_relief_score != null);
    let why;
    if (!safe.length) why = `No candidate passed the Safety Gate (${Object.entries(d.reasons || {}).map(([k, v]) => `${esc(k)} × ${v}`).join(', ') || 'see the matrix'}): <b>NO_MIGRATION</b> is kept (NO_SAFE_ACTION).`;
    else if (d.status === 'NO_BENEFICIAL_ACTION') why = `${safe.length} safe candidates, but none lowers the predicted maximum utilization (global improvement must be > 0): <b>NO_MIGRATION</b> is kept.`;
    else if (d.selected) {
      const top = safe[0], tie = safe.filter((c) => Math.abs(c.score - top.score) < 5e-4).length;
      why = `Selected <b>${move(d.selected)}</b>: highest total score ${fmt(d.selected.score, 3)} among ${safe.length} safe candidates`
        + (tie > 1 ? `; ${tie} candidates share this score, so the tie-break applies (lower destination upper bound, then candidate id).` : '.');
    } else why = `${safe.length} safe candidates.`;
    html += `<div class="x-why"><span class="muted">decision t = ${fmt(d.t, 1)} s · ${esc(d.status)} · </span>${why}</div>`;
    html += `<table><thead><tr><th>#</th><th>action</th>${cols.map(([k, l]) => `<th class="num">${l}<br><span class="muted">w = ${W ? fmt(W[k], 4) : '—'}</span></th>`).join('')}<th class="num">total</th></tr></thead><tbody>`
      + (() => { const r = safe.slice(0, 6), k = d.selected && safe.findIndex((c) => c.id === d.selected.candidate_id); if (k >= 6) r.push(safe[k]); return r; })().map((c) => `<tr class="${d.selected && c.id === d.selected.candidate_id ? 'sel' : ''}"><td>${c.rank ?? safe.indexOf(c) + 1}</td><td>${move(c)}</td>${cols.map(([k, , rk]) => `<td class="num" ${c[rk] != null ? `title="raw value ${fmt(c[rk], 4)}"` : ''}>${c[`${k}_score`] != null ? fmt(c[`${k}_score`], 3) : '<span class="muted">—</span>'}</td>`).join('')}<td class="num"><b>${fmt(c.score, 3)}</b></td></tr>`).join('')
      + `<tr><td>—</td><td>NO_MIGRATION</td><td colspan="${cols.length}" class="muted">keep the current mapping (always allowed)</td><td class="num">—</td></tr></tbody></table>`;
    html += `<div class="muted" style="margin-top:6px">Each component is min-max normalised over the safe candidates of this decision (equal values give 0.5). Imbalance is for the source-destination pair, not for all controllers.${hasComp ? '' : ' <b>Component scores are not in this replay set</b>: only the total was exported; the weights are those of the ranking policy.'}${d.weights ? ` Weights from the record (${esc(d.ranking_policy || 'ranking policy')}); hover a score for the raw value.` : W ? ' Weights: ranking policy v1 (0.25/0.20/0.20/0.15; response and migration cost are disabled, so the four are renormalised to 1).' : ' Weights of this ranking variant are not in this replay set.'}</div>`;
  }
  if (el.dataset.h !== html) { el.dataset.h = html; el.innerHTML = html; }
}

/* ---------- 6. Early warning ---------- */
// Overload events per controller: runs of measured U >= 1 after the warm-up, merged when the gap is under 5 s.
function overloads(ep, c) {
  const F = ep.frames, w = ep.episode.warmup_s || 0, ev = [];
  for (let i = 0; i < F.t.length; i++) {
    if (F.t[i] < w || !(F.u[c][i] >= 1)) continue;
    const last = ev[ev.length - 1];
    if (last && F.t[i] - last.end < 5) last.end = F.t[i]; else ev.push({ t0: F.t[i], end: F.t[i] });
  }
  return ev;
}
function earlyCard() {
  const page = $('page'); if (!page || pageId() !== 'forecast' || !S.ep) { $('xEarly')?.remove(); return; }
  const ep = S.ep, Fc = ep.forecast; if (!Fc?.upper) return;
  let el = $('xEarly'); if (!el) { el = document.createElement('div'); el.id = 'xEarly'; el.className = 'card section x-card'; ($('trBar') || page.firstChild)?.after(el); }
  const rows = [], w0 = ep.episode.warmup_s || 0;
  ep.controllers.forEach((c) => overloads(ep, c).forEach((o, k, all) => {
    // forecasts are stamped at the time they were issued; the warning is the start of the run of flags (upper >= 1)
    // that is still on when the overload starts. A run that began before the previous overload ended is carried over.
    const clear = k ? all[k - 1].end : w0, up = Fc.upper[c] || [];
    let first = null, carried = false;
    for (let j = Fc.t.length - 1; j >= 0; j--) {
      if (Fc.t[j] > o.t0) continue;
      if (up[j] != null && up[j] >= 1) { first = Fc.t[j]; if (Fc.t[j] <= clear) { carried = true; break; } } else break;
    }
    rows.push({ c, t0: o.t0, dur: o.end - o.t0 + 1, first: carried ? null : first, carried, lead: carried || first == null ? null : o.t0 - first });
  }));
  rows.sort((a, b) => a.t0 - b.t0);
  const warned = rows.filter((r) => r.lead != null && r.lead > 0), carried = rows.filter((r) => r.carried).length;
  const html = `<div class="head"><span class="title">Early warning: forecast upper bound against measured overload</span><span class="muted">overload = measured U ≥ 1 after the warm-up (runs less than 5 s apart are one overload); flag = forecast issued with Û + m_f ≥ 1</span></div>`
    + (!rows.length ? '<div class="muted">No overload onset after the warm-up in this episode.</div>'
      : `<div class="x-why">${rows.length} overloads. ${warned.length} ${warned.length === 1 ? 'was' : 'were'} flagged by the forecast before U reached 1${warned.length ? ` (median lead ${fmt(warned.map((r) => r.lead).sort((a, b) => a - b)[Math.floor(warned.length / 2)], 1)} s)` : ''}${carried ? `; ${carried} came while the alarm from the previous overload was still on` : ''}.</div>`
        + `<table><thead><tr><th>controller</th><th class="num">overload starts (s)</th><th class="num">lasts (s)</th><th class="num">first forecast flag (s)</th><th class="num">lead (s)</th><th></th></tr></thead><tbody>`
        + rows.slice(0, 12).map((r) => `<tr><td>${dot(r.c)}</td><td class="num">${fmt(r.t0, 1)}</td><td class="num">${fmt(r.dur, 0)}</td><td class="num">${r.carried ? '<span class="muted">alarm still on from the previous overload</span>' : r.first == null ? '<span class="muted">not flagged before</span>' : fmt(r.first, 1)}</td><td class="num">${r.lead == null ? '—' : fmt(r.lead, 1)}</td><td><button class="btn" data-seekx="${r.first ?? r.t0}">go</button></td></tr>`).join('')
        + `</tbody></table>${rows.length > 12 ? `<div class="muted">${rows.length - 12} more onsets not listed.</div>` : ''}`)
    + '<div class="muted" style="margin-top:6px">When the forecast is OOD, the Persistence fallback (Û = current U) is used and marked with orange dots on the chart. The forecast only adds alarms: risk from the measured U ≥ 1 is never removed.</div>';
  if (el.dataset.h !== html) { el.dataset.h = html; el.innerHTML = html; el.onclick = (e) => { const b = e.target.closest('[data-seekx]'); if (b) seek(+b.dataset.seekx); }; }
}

/* ---------- 7. Cooldown and recovery ---------- */
function runs(ts, pred) { const out = []; let a = null; ts.forEach((t, i) => { if (pred(i)) { if (a == null) a = t; } else if (a != null) { out.push([a, ts[i - 1] ?? a]); a = null; } }); if (a != null) out.push([a, ts[ts.length - 1]]); return out; }
function recoveryCard() {
  const page = $('page'); if (!page || pageId() !== 'execution' || !S.ep) { $('xRec')?.remove(); return; }
  const ep = S.ep, D = live(ep), w = ep.episode.warmup_s || 0, m = ep.episode.method || '';
  let el = $('xRec'); if (!el) { el = document.createElement('div'); el.id = 'xRec'; el.className = 'card section x-card'; ($('trBar') || page.firstChild)?.after(el); }
  const ex = D.filter((d) => EXEC.has(d.status));
  const cd = ex.map((d) => {
    const nx = ex.find((x) => x.t > d.t), def = D.filter((x) => x.t > d.t && (!nx || x.t < nx.t) && x.status === 'DEFERRED');
    return { d, n: def.length, a: def[0]?.t, b: def[def.length - 1]?.t, det: def[def.length - 1]?.detail };
  });
  const F = ep.frames, inv = runs(F.t, (i) => F.t[i] >= w && F.valid[i] === false).map(([a, b]) => ({ a, b, n: D.filter((x) => x.t >= a && x.t <= b + 1 && x.status === 'INVALID_SNAPSHOT').length }));
  const policy = /cv2/.test(m) ? 'state-aware cooldown (5 valid snapshots, 60 s for the moved switch)' : /no_cooldown/.test(m) ? 'no cooldown' : 'fixed cooldown 37 s for the whole system';
  const rec = /rk3/.test(m) ? 'Recovery Gate v2: valid again after k = 3 valid snapshots in a row' : 'Recovery v1: valid again when the twinning rate is ≥ 0.95 over 60 s';
  const html = `<div class="head"><span class="title">Cooldown and recovery</span><span class="muted">method ${esc(m)} · ${esc(policy)} · ${esc(rec)}</span></div>`
    + `<div class="grid g2"><div><b>After each executed migration</b>${!cd.length ? '<div class="muted">No executed migration in this episode.</div>'
      : `<table><thead><tr><th class="num">t (s)</th><th>action</th><th>status</th><th class="num">DEFERRED</th><th class="num">window (s)</th></tr></thead><tbody>${cd.map((r) => `<tr><td class="num"><a class="lk" data-seekx="${r.d.t}">${fmt(r.d.t, 1)}</a></td><td>${move(r.d.selected)}</td><td>${esc(r.d.status)}</td><td class="num">${r.n}</td><td class="num">${r.n ? `${fmt(r.a, 1)} – ${fmt(r.b, 1)}` : '—'}</td></tr>`).join('')}</tbody></table>`}</div>`
    + `<div><b>Twin invalid periods (after warm-up)</b>${!inv.length ? '<div class="muted">The twin stayed valid after the warm-up.</div>'
      : `<table><thead><tr><th class="num">from (s)</th><th class="num">to (s)</th><th class="num">duration (s)</th><th class="num">decisions blocked</th></tr></thead><tbody>${inv.slice(0, 10).map((r) => `<tr><td class="num"><a class="lk" data-seekx="${r.a}">${fmt(r.a, 1)}</a></td><td class="num">${fmt(r.b, 1)}</td><td class="num">${fmt(r.b - r.a + 1, 0)}${r.b >= F.t[F.t.length - 1] ? ' <span class="muted">(end of run)</span>' : ''}</td><td class="num">${r.n}</td></tr>`).join('')}</tbody></table>`}</div></div>`
    + '<div class="muted" style="margin-top:6px">DEFERRED counts the cycles held back by the cooldown or a running transaction (the reason is in each decision record). An invalid period ends when the recovery rule of the method is met; every decision inside it stops at INVALID_SNAPSHOT.</div>';
  if (el.dataset.h !== html) { el.dataset.h = html; el.innerHTML = html; el.onclick = (e) => { const b = e.target.closest('[data-seekx]'); if (b) seek(+b.dataset.seekx); }; }
}

/* ---------- wiring ---------- */
let lastEp = null, q = 0;
function draw(force) {
  if (S.ep?.episode?.id !== lastEp) { lastEp = S.ep?.episode?.id; pin = null; S.sel.pin = null; }
  if (force) { const b = $('trBar'); if (b) b.dataset.h = ''; }
  traceBar(); whyCard(); earlyCard(); recoveryCard();
}
const tick = () => { if (q) return; q = requestAnimationFrame(() => { q = 0; draw(); }); };
on(tick);
const boot = setInterval(() => { const p = $('page'); if (p) { clearInterval(boot); new MutationObserver((m) => { if (m.some((x) => [...x.removedNodes].some((n) => n.id === 'trBar' || n.id === 'xWhy' || n.id === 'xEarly' || n.id === 'xRec') || x.target === p)) tick(); }).observe(p, { childList: true }); tick(); } }, 80);
window.addEventListener('hashchange', () => setTimeout(tick, 50));
