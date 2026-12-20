// Shared views of the Decision & Safety Gate tab:
//  * the 11 Safety Gate checks of one candidate, in the order of src/schemas/decision.py (GATE_CHECKS);
//  * the Hard Gate of one twin snapshot (fresh, complete, consistent, recovery);
//  * where a decision cycle stopped (status -> step of the trace).
// The backend runs all 11 checks on every candidate that passed the structural pre-check
// (SafetyGate.evaluate, stop_at_first_failure=False), so a check that is neither failed nor skipped passed.
import { esc, fmt, upper } from '../util.js';
import { frameAt, forecastAt } from '../store.js';
import { outcomeTime } from './calibprogress.js';

export const CHECKS = [
  ['snapshot_valid', 'INVALID_SNAPSHOT', 'Twin snapshot is valid (Hard Gate)'],
  ['quality_policy', 'QUALITY_BELOW_POLICY', 'Quality Score at least the policy minimum'],
  ['destination_active', 'DESTINATION_DISCONNECTED', 'Destination controller is connected to the switch'],
  ['destination_not_at_risk', 'DESTINATION_ALREADY_AT_RISK', 'Destination is not at risk in the forecast (Û + m_f < 1)'],
  ['no_conflict', 'ACTIVE_TRANSACTION_CONFLICT', 'No migration transaction is running'],
  ['cooldown_clear', 'COOLDOWN_ACTIVE', 'Cooldown since the last migration is over'],
  ['outcome_ready', 'OUTCOME_PREDICTOR_NOT_READY', 'Post-migration prediction is available'],
  ['dst_utilization', 'DST_UTILIZATION_UNSAFE', 'Û_dst after + m_U ≤ U_safe (1.0)'],
  ['dst_response', 'DST_RESPONSE_UNSAFE', 'R̂95_dst after + m_R ≤ R95_max'],
  ['source_relief_positive', 'NO_SOURCE_RELIEF', 'Load moved off the source is > 0'],
  ['minimum_improvement', 'INSUFFICIENT_IMPROVEMENT', 'Load moved off the source ≥ minimum (0.037)'],
];
const BY_REASON = Object.fromEntries(CHECKS.map(([n, r]) => [r, n]));

const CSS = `.gk{width:100%;border-collapse:collapse}.gk td{padding:4px 6px;border-bottom:1px solid var(--line);vertical-align:top}
.gk .n{width:26px;color:var(--muted)}.gk .r{width:96px}.gk code{font-size:11px}
.st{display:inline-block;min-width:70px;text-align:center;border-radius:5px;padding:1px 6px;font-weight:800;font-size:11px}
.st.p{background:#12452f;color:#78e0bb}.st.f{background:#4a1d22;color:#ff9c9c}.st.s{background:#3a3320;color:#f3c24f}.st.x{background:#1a2735;color:#8ea3b9}
.stopbox{border:1px solid var(--orange);border-radius:8px;padding:8px 12px;margin:0 0 10px}`;
export function ensureCss() {
  if (document.getElementById('gk-css')) return;
  const s = document.createElement('style'); s.id = 'gk-css'; s.textContent = CSS; document.head.appendChild(s);
}
const badge = (k) => ({ PASS: '<span class="st p">PASS</span>', FAIL: '<span class="st f">FAIL</span>',
  SKIPPED: '<span class="st s">SKIPPED</span>', 'NOT RUN': '<span class="st x">NOT RUN</span>' }[k]);

/**
 * The 11 checks of one candidate.
 * passed / failed / skipped: what the record holds. failed may hold reason codes (replay) or check names.
 * precheck: structural reasons; when present the candidate never reached the Safety Gate.
 */
export function checkResults({ passed = null, failed = [], skipped = [], precheck = [] }) {
  const fail = new Set(failed.map((x) => BY_REASON[x] || x));
  const skip = Object.fromEntries((skipped || []).map((x) => (Array.isArray(x) ? [x[0], x[1]] : [x, ''])));
  const pass = passed ? new Set(passed) : null;
  return CHECKS.map(([name, , text], i) => {
    let st, why = '';
    if (precheck.length) { st = 'NOT RUN'; why = 'stopped at the structural pre-check'; }
    else if (fail.has(name)) st = 'FAIL';
    else if (name in skip) { st = 'SKIPPED'; why = skip[name] === 'NOT_CONFIGURED' ? 'no limit set in the policy' : skip[name] === 'NOT_AVAILABLE' ? 'input not available' : skip[name]; }
    else if (!pass || pass.has(name)) st = 'PASS';
    else { st = 'NOT RUN'; why = 'not in the record'; }
    return { i: i + 1, name, text, st, why };
  });
}

export function checksTable(rows) {
  ensureCss();
  const n = (k) => rows.filter((r) => r.st === k).length;
  const head = rows.every((r) => r.st === 'NOT RUN')
    ? '<b>0 of 11 checks ran</b>: the candidate was removed by the structural pre-check before the Safety Gate.'
    : `<b>All 11 checks ran</b>: ${n('PASS')} pass, ${n('FAIL')} fail, ${n('SKIPPED')} skipped. The candidate is safe only when no check fails.`;
  return `<div style="margin:4px 0 6px">${head}</div><table class="gk"><tbody>${rows.map((r) => `<tr><td class="n">${r.i}</td><td><b>${esc(r.text)}</b><br><code>${esc(r.name)}</code>${r.why ? ` <span class="muted">· ${esc(r.why)}</span>` : ''}</td><td class="r">${badge(r.st)}</td></tr>`).join('')}</tbody></table>`;
}

/** Hard Gate of one snapshot (frameAt / live frame). valid = fresh and complete and consistent and recovered. */
export function hardGateRows(fr) {
  const yn = (v) => (v === true ? 'PASS' : v === false ? 'FAIL' : 'NOT RUN');
  const three = fr.fresh === true && fr.complete === true && fr.consistent === true;
  const rec = fr.valid === true ? 'PASS' : three && fr.valid === false ? 'FAIL' : 'NOT RUN';
  const tr = fr.twinning == null ? '' : `twinning rate ${fmt(fr.twinning, 2)}`;
  return [
    { i: 1, text: 'Fresh: every controller sample is newer than 2500 ms', st: yn(fr.fresh) },
    { i: 2, text: 'Complete: every controller and switch reported, every switch has an owner', st: yn(fr.complete) },
    { i: 3, text: 'Consistent: the roles seen on the controllers match the ownership (owner MASTER, others SLAVE)', st: yn(fr.consistent) },
    { i: 4, text: 'Recovered: twinning rate ≥ 0.95 over 60 s (v1) or k valid snapshots in a row (Recovery Gate v2)', st: rec,
      why: rec === 'FAIL' ? `the snapshot itself is fine but the twin has not recovered yet${tr ? ' (' + tr + ')' : ''}` : rec === 'NOT RUN' && !three ? 'decided by the failed checks above' : tr },
  ];
}

export function hardGateCard(fr, title = 'Hard Gate of this snapshot') {
  ensureCss();
  const rows = hardGateRows(fr), bad = rows.filter((r) => r.st === 'FAIL');
  const head = fr.valid === true ? '<b class="green">VALID</b>: all four conditions pass, decisions may use this snapshot.'
    : `<b class="red">INVALID</b>: failed ${bad.map((r) => r.i).join(', ') || '—'}. No forecast and no decision use this snapshot.`;
  return `<div class="card section"><div class="head"><span class="title">${esc(title)}</span><span class="muted mono">${esc(fr.id || '')}</span></div><div style="margin-bottom:6px">${head}</div>`
    + `<table class="gk"><tbody>${rows.map((r) => `<tr><td class="n">${r.i}</td><td>${esc(r.text)}${r.why ? `<br><span class="muted">${esc(r.why)}</span>` : ''}</td><td class="r">${badge(r.st)}</td></tr>`).join('')}</tbody></table></div>`;
}

// Steps of one decision cycle, in the order of DecisionService._run_decision (src/orchestrator/decision_service.py).
// Before step 1 the cycle checks the kill switch and that no transaction is running.
export const STEPS = ['Twin snapshot (Hard Gate)', 'Forecast', 'Risk detection', 'Cooldown', 'Candidates and structural pre-check',
  'Outcome prediction (U after the move)', 'Safety Gate (11 checks per candidate)', 'Ranking and selection',
  'Revalidation on the latest snapshot', 'Transaction (role change)', 'Observed outcome and margin feedback'];
export const N_STEPS = STEPS.length;
// configs/decision/methods.yaml: these baselines use selector "heuristic" (no outcome model, no Safety Gate, no
// ranking: the heaviest switch goes to the least loaded destination with a room check U_dst <= 1.0).
export const HEURISTIC = new Set(['static', 'threshold', 'forecast_only']);
export const NOT_IN_METHOD = [6, 7];  // steps a heuristic method skips by design
export const isHeuristic = (method) => HEURISTIC.has(method);
export function stepName(k, method) {
  if (method === 'threshold' && k === 2) return 'Measured U (this method has no forecast)';
  if (isHeuristic(method) && k === 8) return 'Heuristic choice (heaviest switch → least loaded destination)';
  return STEPS[k - 1];
}

/** [step at which the cycle stopped (0 = before step 1, 11 = ran to the end), why, failed?] */
export function stopStep(d, method) {
  const r = d.reasons || {}, det = d.detail ? String(d.detail) : '';
  switch (d.status) {
    case 'KILL_SWITCH': return [0, 'automatic decisions are paused (kill switch)', false];
    case 'ONE_SHOT_DONE': return [0, 'oracle method: the one migration of the episode is done', false];
    case 'DEFERRED': return r.COOLDOWN_ACTIVE ? [4, `cooldown is running${det ? ' (' + det + ')' : ''}`, false]
      : [0, 'another migration transaction is running', false];
    case 'INVALID_SNAPSHOT': return [1, 'the twin snapshot failed the Hard Gate', true];
    case 'NOT_READY': return [2, `forecast not ready${det ? ' (' + det + ')' : ''}`, true];
    case 'NO_RISK': return det.includes('never migrates') ? [1, 'static baseline: it never migrates', false]
      : [3, 'no controller is at risk, nothing to do', false];
    case 'NO_SAFE_ACTION': return [8, isHeuristic(method) || det.startsWith('heuristic') ? `no destination with room for the move: NO_MIGRATION${det ? ' (' + det + ')' : ''}` : 'no candidate passed all 11 Safety Gate checks: NO_MIGRATION', true];
    case 'NO_BENEFICIAL_ACTION': return [8, 'safe candidates exist but none lowers the maximum U: NO_MIGRATION', false];
    case 'RANK_UNAVAILABLE': return [8, 'oracle method: fewer safe candidates than the forced rank', false];
    case 'SELECTED': return [8, 'dry run (warm-up): an action was chosen but not executed', false];
    case 'ABORT_STALE_DECISION': return [9, 'the state changed before execution, the action was cancelled', true];
    case 'COMMITTED': return d.actual_post ? [11, '', false] : [10, 'migration committed; the episode ended before the outcome window completed', false];
    case 'RESTORED': return [10, 'verification failed, ownership was restored (rollback)', true];
    case 'FAILED': return [10, `execution error${det ? ' (' + det + ')' : ''}`, true];
    default: return [null, '', false];
  }
}
/** "ran steps 1-k of 11", with the steps a heuristic method skips by design. */
export function ranText(k, method) {
  const heur = isHeuristic(method), skip = heur && k >= 8 ? ` (steps 6 and 7 are not part of method ${method})` : '';
  if (k === N_STEPS) return heur ? `all steps of method ${method} ran${skip}` : `all ${N_STEPS} steps ran`;
  return (k === 1 ? `ran step 1 of ${N_STEPS}` : `ran steps 1–${k} of ${N_STEPS}`) + skip;
}
export function stopBox(d, method) {
  ensureCss();
  const [k, why] = stopStep(d, method);
  if (k == null) return '';
  const cap = (x) => x.charAt(0).toUpperCase() + x.slice(1);
  if (k === N_STEPS) return `<div class="stopbox"><b>${esc(cap(ranText(k, method)))}</b>: the migration was executed and its outcome observed.</div>`;
  if (k === 0) return `<div class="stopbox"><b>Stopped before step 1</b>: ${esc(why)}. No step of the pipeline ran in this cycle.</div>`;
  return `<div class="stopbox"><b>${esc(cap(ranText(k, method)))}, stopped at step ${k} (${esc(stepName(k, method))})</b>: ${esc(why)}. Later steps are not run by design.</div>`;
}

/**
 * The 11 steps of decision d as seen at time t (t only matters for steps 10 and 11, which finish after the
 * decision). Each step: {k, name, st, short, txt}; st is ok | stop (cycle ended here, normal) | fail |
 * run (in progress at t) | skip (not part of this method) | na (not reached).
 */
export function cycleSteps(ep, d, t = Infinity) {
  const method = ep.episode?.method, heur = isHeuristic(method);
  const [stopK, why, failed] = stopStep(d, method);
  const fr = frameAt(ep, d.t), fc = forecastAt(ep, d.t), fu = d.funnel || {}, sel = d.selected;
  const rv = d.revalidation, tx = d.transaction, ap = d.actual_post, rs = d.reasons || {};
  const bad = [['fresh', fr.fresh], ['complete', fr.complete], ['consistent', fr.consistent]].filter(([, v]) => v === false).map(([k]) => k);
  const tEnd = tx?.duration_s == null ? null : d.t + tx.duration_s, tOut = outcomeTime(ep, d);
  const S_ = {
    1: [fr.valid ? 'Valid' : 'Invalid', `${esc(d.snapshot_id || '')} · ${fr.valid ? 'VALID (fresh, complete, consistent, recovered)' : 'INVALID: ' + (bad.length ? bad.join(', ') + ' failed' : 'not recovered yet')} · quality ${fmt(fr.quality, 2)}`],
    2: method === 'threshold' ? ['Measured U', 'trigger: measured U ≥ 0.8 (no forecast in this method)']
      : [fc ? 'Ready' : 'Not ready', fc ? `risk flags ${ep.controllers.map((c) => upper(c) + ' ' + (fc.risk[c] ? 'RISK' : 'ok')).join(' · ')}` : 'no forecast at this time'],
    3: [d.at_risk?.length ? 'Risk: ' + d.at_risk.map(upper).join(', ') : 'No risk', d.at_risk?.length ? `at risk: ${d.at_risk.map(upper).join(', ')}` : 'no controller at risk'],
    4: [stopK === 4 ? 'Cooldown' : 'Clear', stopK === 4 ? why : 'no cooldown running'],
    5: [`${fu.raw ?? '—'} → ${fu.eligible ?? '—'}`, `${fu.raw ?? '—'} generated → ${fu.eligible ?? '—'} passed the pre-check`],
    6: [`${fu.evaluated ?? '—'} ready`, `${fu.eligible ?? '—'} predictions asked, ${fu.evaluated ?? '—'} READY`],
    7: [`${fu.safe ?? '—'} safe`, `${fu.eligible ?? '—'} candidates × 11 checks → ${fu.safe ?? '—'} safe${Object.keys(rs).length ? ' · rejected: ' + esc(Object.entries(rs).map(([k, v]) => k + ' x' + v).join(', ')) : ''}`],
    8: sel ? [`${esc(sel.switch)} ${upper(sel.src)}→${upper(sel.dst)}`, `selected ${esc(sel.switch)} ${upper(sel.src)} → ${upper(sel.dst)}${sel.score != null ? ' · score ' + fmt(sel.score, 4) : heur ? ' · predicted U_dst ' + fmt(sel.pred_dst) + ' (room check ≤ 1.0)' : ''}`]
      : ['NO_MIGRATION', why],
    9: [rv ? (rv.passed ? 'PASS' : 'FAIL') : '—', rv ? `${rv.passed ? 'PASS' : 'FAIL'}${rv.reasons?.length ? ' · ' + esc(rv.reasons.join(', ')) : ''} · snapshot ${esc(rv.snapshot_id || '')}` : ''],
    10: [tx ? (tEnd != null && t < tEnd ? 'Running' : tx.status) : '—', tx ? (tEnd != null && t < tEnd ? `role change in progress (takes ${fmt(tx.duration_s, 1)} s in total)` : `${esc(tx.status)} · ${esc(tx.transaction_id || '')} · ${fmt(tx.duration_s, 2)} s${tx.failure_reason ? ' · ' + esc(tx.failure_reason) : ''}`) : ''],
    11: [ap ? (tOut != null && t < tOut ? 'Pending' : 'Observed') : '—', ap ? (tOut != null && t < tOut ? `waiting: settle 35 s + 5 valid snapshots, known at t ≈ ${fmt(tOut, 1)} s` : `observed U_src ${fmt(ap.u_src)} · U_dst ${fmt(ap.u_dst)} vs predicted ${fmt(sel?.pred_dst)}${d.margin_feedback?.covered != null ? ' · m_U updated' : ''}`) : ''],
  };
  return STEPS.map((_, i) => {
    const k = i + 1, name = stepName(k, method);
    if (stopK == null || k > stopK) return { k, name, st: 'na', short: 'Not reached', txt: '' };
    if (heur && NOT_IN_METHOD.includes(k)) return { k, name, st: 'skip', short: 'Not in method', txt: `method ${esc(method)} chooses with a heuristic: no outcome model and no Safety Gate` };
    let [short, txt] = S_[k];
    let st = 'ok';
    if (k === stopK && stopK < N_STEPS) {
      st = failed ? 'fail' : 'stop';
      if (k === 2) short = 'Not ready';
      if (k !== 8 && k !== 4) txt = txt ? `${txt} · ${esc(why)}` : esc(why);
    }
    if ((k === 10 && short === 'Running') || (k === 11 && short === 'Pending')) st = 'run';
    return { k, name, st, short, txt };
  });
}
