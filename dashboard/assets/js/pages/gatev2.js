// Decision & Safety Gate: candidate funnel, Switch x Destination matrix, per-candidate gate layers and NO_MIGRATION,
// all from the recorded decision (funnel, candidates, selected, reasons). The older candidate table stays below.
import { S, decisionAt, frameAt, forecastAt, seek } from '../store.js';
import { $, esc, fmt, upper } from '../util.js';
import { EXPLAIN } from './common.js';
import { gate } from './migration.js';

const CSS = `.fn{display:grid;grid-template-columns:200px 1fr 44px;gap:6px 10px;align-items:center;margin:5px 0}.fn .bar2{height:18px;margin:0 auto;border-radius:5px}
.mx{border-collapse:separate;border-spacing:4px}.mx th{font-size:10px;color:#8ea3b9;text-align:center}.mx td{padding:0}.mx .c{display:block;min-width:76px;text-align:center;padding:6px 4px;border-radius:5px;cursor:pointer;font-weight:800;border:1px solid transparent}
.mx .ok{background:#12452f;color:#78e0bb}.mx .no{background:#4a1d22;color:#ff9c9c}.mx .sel{background:#16407a;color:#cfe3ff}.mx .na{background:#1a2735;color:#6f849b;cursor:default}.mx .c.pick{border-color:#fff}
.ly{margin:10px 0 4px;font-weight:800;color:#b4c5d7}`;
const POLICY = [['source_relief', 0.25, 1, 'U_src before - predicted U_src after'], ['destination_headroom', 0.20, 1, 'U_safe - (predicted U_dst + m_U)'], ['imbalance', 0.20, 1, '|U_src - U_dst|/2 before - predicted i_post'], ['response', 0.15, 0, 'disabled: safety-policy-v1 has no response limit'], ['global_improvement', 0.15, 1, 'max U before - predicted max U after'], ['migration_cost', 0.05, 0, 'disabled: no migration-cost model yet']];
const NR = '<span class="tag">NOT RECORDED</span>';
const natural = (a, b) => String(a).localeCompare(String(b), undefined, { numeric: true });
const pf = (s) => `<span class="status ${s === 'PASS' ? 'ok' : s === 'FAIL' ? 'bad' : ''}">${s}</span>`;
const line = (name, st, sub = '') => `<div class="check"><span class="check-icon ${st === 'FAIL' ? 'fail' : ''}">${st === 'PASS' ? '✓' : st === 'FAIL' ? '✕' : '–'}</span><div><b>${esc(name)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</div>${pf(st)}</div>`;

const CODES = [['NO_RISK', 'No risk detected', 'NO_RISK', 'closed_loop.py and decision_service.py'], ['TWIN_INVALID', 'TwinState not valid', 'NO_TWIN_STATE', 'decision_service: no twin state (Hard Gate itself: see the Twin State Inspector)'],
  ['FORECAST_NOT_READY', 'Forecast history not ready', 'FORECAST_NOT_READY', 'decision_service.evaluate'], ['RECOVERY_NOT_READY', 'Recovery conditions not met', null, 'not found in ndt-live/src by text search'],
  ['NO_SAFE_CANDIDATE', 'No safe candidate', 'NO_SAFE_ACTION', 'ranking_policy_v1.yaml'], ['INSUFFICIENT_BENEFIT', 'No action with enough benefit', 'NO_BENEFICIAL_ACTION', 'ranking_policy_v1.yaml'],
  ['COOLDOWN_ACTIVE', 'Cooldown running', 'COOLDOWN_ACTIVE', 'decision record: status DEFERRED, reasons.COOLDOWN_ACTIVE'], ['TRANSACTION_ACTIVE', 'A transaction is running', null, 'not found in ndt-live/src by text search'],
  ['AUTO_DECISION_PAUSED', 'Auto decisions paused by the user', 'KILL_SWITCH', 'decision_service.set_enabled']];
function codesCard() {
  return `<div class="card section"><div class="head"><span class="title">NO_MIGRATION reason codes</span><span class="muted">proposal of the change list matched to the codes the backend really uses</span></div><table><thead><tr><th>proposed code</th><th>meaning</th><th>backend code</th><th>where it was found</th></tr></thead><tbody>`
    + CODES.map(([a, m, b, w]) => `<tr><td>${a}</td><td>${m}</td><td>${b ? `<b>${b}</b>` : NR}</td><td class="muted">${esc(w)}</td></tr>`).join('')
    + '</tbody></table><div class="muted" style="margin-top:6px">A code is shown only where the backend source or a recorded decision uses it; the others are not claimed.</div></div>';
}
function rejCard(ep, d, scope) {
  const add = (m, r) => Object.entries(r || {}).forEach(([k, v]) => { m[k] = (m[k] || 0) + (Number(v) || 0); });
  const m = {}; let n = 0;
  if (scope === 'cur') { add(m, d.reasons); n = 1; } else if (scope === 'ep') ep.decisions.forEach((x) => { if (x.reasons && Object.keys(x.reasons).length) { add(m, x.reasons); n++; } });
  const rows = Object.entries(m).sort((a, b) => b[1] - a[1]), mx = rows[0]?.[1] || 1;
  const tab = (k, l) => `<button class="btn ${scope === k ? 'primary' : ''}" data-rs="${k}">${l}</button>`;
  return `<div class="card section"><div class="head"><span class="title">Candidate rejection reasons</span><span class="inline">${tab('cur', 'This decision')}${tab('ep', 'Whole episode')}${tab('camp', 'Whole campaign')}</span></div>`
    + (scope === 'camp' ? `<div class="note">${NR} The campaign total needs the reasons of every campaign episode; only this episode is loaded.</div>`
      : rows.length ? rows.map(([k, v]) => `<div class="fn"><span>${esc(k.replace(/_/g, ' '))}</span><div><div class="bar2" style="width:${Math.max(2, 100 * v / mx)}%;background:#d97706"></div></div><b>${v}</b></div>`).join('') : '<div class="muted">No rejection reason recorded.</div>')
    + `<div class="muted" style="margin-top:6px">${scope === 'camp' ? '' : `Counted over ${n} decision${n === 1 ? '' : 's'}. `}A candidate can break several conditions, so the sum of reasons can be larger than the number of rejected candidates.</div></div>`;
}
export const gateV2 = {
  id: 'gate', title: 'Decision & Safety Gate', sub: 'Why this action, why not the others: funnel, matrix, gate layers and NO_MIGRATION, from the recorded decision',
  mount(root) {
    if (!document.getElementById('g2-css')) { const s = document.createElement('style'); s.id = 'g2-css'; s.textContent = CSS; document.head.appendChild(s); }
    root.innerHTML = '<div id="g2"></div><div id="g2-old" style="margin-top:14px"></div>';
    gate.mount($('g2-old'));
    $('g2').onclick = (e) => { const r = e.target.closest('[data-rs]'); if (r) { this.rs = r.dataset.rs; this.key = null; this.update(S.t); return; } const c = e.target.closest('[data-cid]'); if (c) { this.cid = c.dataset.cid; this.key = null; this.update(S.t); } };
    this.key = null; this.cid = null; this.rs = 'cur';
    this.update(S.t);
  },
  pick(t) {
    const ep = S.ep;
    let d = decisionAt(ep, t);
    if (S.sel.decision && Math.abs(S.sel.decision.t - t) < 1e-6) d = S.sel.decision;
    return d;
  },
  update(t) {
    gate.update(t);
    const ep = S.ep, d = this.pick(t), key = `${d?.id}|${this.cid}|${this.rs}`;
    if (key === this.key) return;
    this.key = key;
    if (!d) { $('g2').innerHTML = '<div class="empty">No decision yet (warm-up).</div>'; return; }
    const f = d.funnel || {}, sel = d.selected, cands = d.candidates || [];
    const stages = [['Generated candidates', f.raw, '#5d6f84'], ['Structural precheck passed', f.eligible, '#5d6f84'], ['Prediction available', f.evaluated, '#32b8ff'], ['Safety constraints passed', f.safe, '#1b9fb8'], ['Selected action', sel ? 1 : 0, '#35d39b']];
    const mx = Math.max(1, f.raw || 0);
    const funnel = `<div class="card"><div class="head"><span class="title">Candidate evaluation funnel</span><span class="muted">decision t = ${fmt(d.t, 1)} s · ${esc(d.status)}</span></div>`
      + stages.map(([l, v, c]) => `<div class="fn"><span>${l}</span><div><div class="bar2" style="width:${Math.max(2, 100 * (v || 0) / mx)}%;background:${c}"></div></div><b>${v ?? '—'}</b></div>`).join('')
      + `<div class="muted">Counts are the recorded funnel fields (raw, eligible, evaluated, safe). A benefit or eligibility stage is not recorded, so it is not drawn.</div>`
      + `<div class="row"><span>Selected candidate</span><b>${sel ? `${esc(sel.switch)} · ${upper(sel.src)} → ${upper(sel.dst)}` : 'none (NO_MIGRATION)'}</b></div></div>`;
    const srcs = [...new Set(cands.map((c) => c.src))];
    const cell = (c) => { if (!c) return '<span class="c na">–</span>'; const cls = sel && sel.candidate_id === c.id ? 'sel' : c.safe ? 'ok' : 'no'; const g = cls === 'sel' ? '★' : c.safe ? '✓' : '✕'; return `<span class="c ${cls} ${this.cid === c.id ? 'pick' : ''}" data-cid="${esc(c.id)}">${g}</span>`; };
    const mats = srcs.map((s) => {
      const cs = cands.filter((c) => c.src === s), sws = [...new Set(cs.map((c) => c.switch))].sort(natural), dsts = ep.controllers.filter((x) => x !== s);
      return `<div class="muted" style="margin:8px 0 4px">Source controller ${upper(s)}</div><table class="mx"><thead><tr><th>Switch</th>${dsts.map((x) => `<th>${upper(x)}</th>`).join('')}</tr></thead><tbody>${sws.map((w) => `<tr><th>${esc(w)}</th>${dsts.map((x) => `<td>${cell(cs.find((c) => c.switch === w && c.dst === x))}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
    }).join('');
    const matrix = `<div class="card"><div class="head"><span class="title">Candidate Safety Matrix</span><span class="muted">click a cell for its gate layers</span></div>${cands.length ? mats : '<div class="empty">No candidates were evaluated at this decision.</div>'}<div class="muted" style="margin-top:6px">✓ eligible · ✕ rejected · ★ selected · – not generated</div></div>`;
    const c = cands.find((x) => x.id === this.cid) || (sel && cands.find((x) => x.id === sel.candidate_id));
    let detail = '<div class="card"><div class="head"><span class="title">Candidate gate layers</span></div><div class="empty">Pick a cell of the matrix.</div></div>';
    if (c) {
      const pre = c.precheck || [], fail = c.failed || [], skp = c.skipped || [];
      detail = `<div class="card"><div class="head"><span class="title">Candidate ${esc(c.switch)} · ${upper(c.src)} → ${upper(c.dst)}</span></div>`
        + '<div class="ly">Layer 1: structural feasibility</div>' + (pre.length ? pre.map((x) => line(x, 'FAIL')).join('') : line('Structural precheck', 'PASS', 'no structural reason recorded'))
        + '<div class="ly">Layer 2: predictive safety</div>' + line('Outcome prediction', c.outcome_status === 'READY' ? 'PASS' : 'SKIPPED', c.outcome_status === 'READY' ? `Û_dst ${fmt(c.pred_dst)} + m_U ${fmt(c.margin, 3)} = ${fmt(c.upper)}` : `${esc(c.outcome_status || 'NOT RECORDED')}${c.outcome_reason ? ' · ' + esc(String(c.outcome_reason)) : ''}`)
        + fail.map((x) => line(x, 'FAIL')).join('') + (c.safe ? line('Safety constraints', 'PASS', 'individual constraint names are recorded only when they fail') : '')
        + skp.map(([n, s]) => line(n, 'SKIPPED', String(s))).join('')
        + '<div class="ly">Layer 3: ranking</div>' + line('Ranking score', c.score == null ? 'SKIPPED' : 'PASS', c.score == null ? 'not scored (rejected before ranking)' : `score ${fmt(c.score, 4)}${c.pred_imbalance != null ? ' · predicted imbalance ' + fmt(c.pred_imbalance, 4) : ''}`)
        + `<div class="row" style="margin-top:10px"><b>${sel && sel.candidate_id === c.id ? 'SELECTED' : c.safe ? 'ELIGIBLE, not selected' : 'REJECTED'}</b><span class="muted">${c.safe ? '' : esc(fail.concat(pre).join(', ') || 'no reason recorded')}</span></div></div>`;
    }
    const live = ['SELECTED', 'COMMITTED', 'RESTORED', 'FAILED'].includes(d.status);
    const fr0 = frameAt(ep, d.t), fc = forecastAt(ep, d.t), ts = d.timing_ms;
    const miss = live ? NR : `<span class="tag">NOT REACHED</span>`;
    const stage = (n, ok, txt) => `<div class="check"><span class="check-icon ${ok === false ? 'fail' : ''}">${ok === true ? '✓' : ok === false ? '✕' : '–'}</span><div><b>${n}</b><small>${txt}</small></div></div>`;
    const rv = d.revalidation, tx = d.transaction, ap = d.actual_post;
    const trace = `<div class="card section"><div class="head"><span class="title">Decision trace</span><span class="muted">${esc(d.id || '')} · ${esc(d.status)}${typeof ts === 'number' ? ' · ' + fmt(ts, 1) + ' ms' : ''}</span></div>`
      + stage('1 Twin snapshot', fr0.valid, `${esc(d.snapshot_id || NR)} · ${fr0.valid ? 'VALID' : 'INVALID'} · quality ${fmt(fr0.quality, 2)}`)
      + stage('2 Forecast', fc ? true : null, fc ? `risk ${ep.controllers.map((c) => upper(c) + ' ' + (fc.risk[c] ? 'RISK' : 'ok')).join(' · ')}` : 'no forecast at this time')
      + stage('3 Risk detector', null, d.at_risk?.length ? `at risk: ${d.at_risk.map(upper).join(', ')}` : 'no controller at risk')
      + stage('4 Candidate evaluation', d.funnel ? true : null, d.funnel ? `${d.funnel.raw ?? '—'} generated → ${d.funnel.evaluated ?? '—'} evaluated` : miss)
      + stage('5 Safety Gate', d.funnel ? (d.funnel.safe > 0) : null, d.funnel ? `${d.funnel.safe ?? '—'} safe of ${d.funnel.evaluated ?? '—'}${Object.keys(d.reasons || {}).length ? ' · rejected: ' + esc(Object.entries(d.reasons).map(([k, v]) => k + ' x' + v).join(', ')) : ''}` : miss)
      + stage('6 Ranking', sel ? true : null, sel ? `selected ${esc(sel.switch)} ${upper(sel.src)} → ${upper(sel.dst)} · score ${fmt(sel.score, 4)}` : miss)
      + stage('7 Revalidation', rv ? rv.passed : null, rv ? `${rv.passed ? 'PASS' : 'FAIL'}${rv.reasons?.length ? ' · ' + esc(rv.reasons.join(', ')) : ''} · snapshot ${esc(rv.snapshot_id || '')}` : miss)
      + stage('8 Transaction', tx ? tx.status === 'COMMITTED' : null, tx ? `${esc(tx.status)} · ${esc(tx.transaction_id || '')} · ${fmt(tx.duration_s, 2)} s${tx.failure_reason ? ' · ' + esc(tx.failure_reason) : ''}` : miss)
      + stage('9 Post-migration outcome', ap ? true : null, ap ? `observed U_src ${fmt(ap.u_src)} · U_dst ${fmt(ap.u_dst)} · i ${fmt(ap.i, 3)}` : miss)
      + `<div class="head" style="margin-top:10px"><span class="title">Time points of this decision</span></div><table><tbody><tr><td>Snapshot time</td><td>${fmt(fr0.t, 1)} s</td></tr><tr><td>Forecast origin</td><td>${fc ? fmt(fc.t, 1) + ' s' : NR}</td></tr><tr><td>Forecast target</td><td>${fc && ep.forecast.horizon_s != null ? fmt(fc.t + ep.forecast.horizon_s, 1) + ' s' : NR}</td></tr><tr><td>Decision time</td><td>${fmt(d.t, 1)} s</td></tr><tr><td>Transaction time</td><td>${tx && tx.duration_s != null ? fmt(d.t, 1) + ' to ' + fmt(d.t + tx.duration_s, 1) + ' s' : miss}</td></tr><tr><td>Outcome time</td><td>${ap && ap.t != null ? fmt(ap.t, 1) + ' s' : ap ? NR : miss}</td></tr></tbody></table>`
      + `<div class="muted" style="margin-top:6px">Per-stage timestamps are not stored in replay; only the total decision time is.</div></div>`;
    const safeC = cands.filter((c) => c.safe).sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || a.upper - b.upper);
    const rank = `<div class="card section"><div class="head"><span class="title">Ranking breakdown</span><span class="muted">ranking-policy-v1 · min-max per epoch over safe candidates</span></div>`
      + `<table><thead><tr><th>component</th><th class="num">weight</th><th>state</th><th>raw metric</th></tr></thead><tbody>${POLICY.map(([n, w, on, m]) => `<tr><td>${n}</td><td class="num">${w}</td><td>${on ? 'enabled' : 'disabled'}</td><td>${esc(m)}</td></tr>`).join('')}</tbody></table>`
      + `<div class="muted" style="margin:6px 0">Enabled weights are renormalised (0.25, 0.20, 0.20, 0.15 → /0.80). NO_MIGRATION is chosen when nothing is safe (NO_SAFE_ACTION) or when no safe candidate has global_improvement > 0 (NO_BENEFICIAL_ACTION). Ties: higher score, then lower dst upper bound, then id. Weights are copied from configs/decision/ranking_policy_v1.yaml; replay does not record the policy version.</div>`
      + (safeC.length ? `<table><thead><tr><th>rank</th><th>candidate</th><th class="num">total score</th><th class="num">Û_src</th><th class="num">Û_dst</th><th class="num">upper</th><th class="num">U_safe - upper</th><th class="num">pred. imbalance</th></tr></thead><tbody>${safeC.map((c, i) => `<tr class="${sel && sel.candidate_id === c.id ? 'cur' : ''}"><td>${i + 1}</td><td>${esc(c.switch)} ${upper(c.src)} → ${upper(c.dst)}</td><td class="num">${fmt(c.score, 4)}</td><td class="num">${fmt(c.pred_src)}</td><td class="num">${fmt(c.pred_dst)}</td><td class="num">${fmt(c.upper)}</td><td class="num">${c.upper == null ? '—' : fmt(1 - c.upper, 4)}</td><td class="num">${fmt(c.pred_imbalance, 4)}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">No safe candidate was ranked at this decision.</div>')
      + `<div class="muted" style="margin-top:6px">Normalised component scores and the raw source_relief, imbalance and global_improvement values are ${NR} in replay (the exporter keeps only the total score, Û_src and predicted imbalance). U_safe - upper assumes U_safe = 1.0 of safety-policy-v1.</div></div>`;
    let nm = '';
    if (!sel && d.at_risk?.length) {
      const fr = frameAt(ep, d.t), src = d.at_risk[0], rs = Object.entries(d.reasons || {});
      nm = `<div class="card section"><div class="head"><span class="title">NO_MIGRATION: ${esc(d.status)}</span></div><div class="grid g3"><div><div class="muted">Source ${upper(src)} U</div><div class="load red">${fmt(fr.u[src], 2)}</div></div><div><div class="muted">Evaluated</div><div class="load">${f.evaluated ?? '—'}</div></div><div><div class="muted">Safe candidates</div><div class="load">${f.safe ?? '—'}</div></div></div>`
        + `<div class="row"><span class="muted">Performance impact</span><span>${fr.u[src] >= 1 ? 'Source ' + upper(src) + ' remains overloaded (U ' + fmt(fr.u[src], 2) + ')' : 'Source ' + upper(src) + ' is not overloaded now (U ' + fmt(fr.u[src], 2) + ')'}</span></div><div class="row"><span class="muted">Action taken</span><span>No ownership change; the next cycle evaluates again</span></div>`
        + `<div class="note">${esc(EXPLAIN[d.status] || 'The system kept the current ownership.')}${d.detail ? ' Detail: ' + esc(String(d.detail)) : ''}</div>`
        + `<div>${rs.length ? rs.map(([k, v]) => `<span class="tag warn">${esc(k)} x${v}</span>`).join('') : '<span class="muted">no per-candidate reason counters recorded</span>'}</div></div>`;
    }
    $('g2').innerHTML = `<div class="grid g2">${funnel}${matrix}</div><div class="section">${detail}</div>${nm}${rejCard(ep, d, this.rs)}${codesCard()}${trace}${rank}`;
  },
};
