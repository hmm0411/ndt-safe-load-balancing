// What-if Sandbox (change list sec. 7): asks the REAL backend about a hypothetical migration. Nothing is executed.
// predict -> POST /api/v1/twin/outcome/predict, evaluate -> POST /api/v1/twin/decision/evaluate, plan -> POST /api/v1/twin/decision/plan
// (no side effects on the network; plan writes one decision record). The Safety Gate is NOT re-implemented here: its answer is shown as returned.
import { S, frameAt } from '../store.js';
import { $, esc, fmt, upper } from '../util.js';
import { call, ask } from './control.js';
import { whatIfVisual, recordedWhatIf } from './whatifviz.js';

const NR = '<span class="tag">NOT RECORDED</span>';
const TK = 'ndt-ctl-token';
const val = (v, d = 3) => (v == null ? NR : typeof v === 'number' ? fmt(v, d) : esc(typeof v === 'object' ? JSON.stringify(v) : String(v)));
const row = (k, v) => `<tr><td>${k}</td><td class="num">${v}</td></tr>`;
const card = (t, body, note = '') => `<div class="card"><div class="head"><span class="title">${t}</span></div>${body}${note ? `<div class="muted" style="margin-top:6px">${note}</div>` : ''}</div>`;
const raw = (o) => `<details style="margin-top:8px"><summary class="muted">raw backend answer</summary><pre class="mono" style="white-space:pre-wrap;font-size:11px">${esc(JSON.stringify(o, null, 2))}</pre></details>`;
const tree = (o) => Object.entries(o || {}).map(([k, v]) => (v && typeof v === 'object' ? `<tr><td>${esc(k)}</td><td class="num"><table><tbody>${tree(v)}</tbody></table></td></tr>` : row(esc(k), val(v)))).join('');
const pick = (o, ks) => { for (const k of ks) if (o && o[k] !== undefined) return o[k]; return undefined; };
let R = {};   // last answers

function current(sw, dst) {
  const ep = S.ep, f = frameAt(ep, S.t), i = ep.switches.indexOf(sw), src = f.owner[i];
  return { f, src, pps: f.swPps[i], u: f.u, srcU: src ? f.u[src] : null, dstU: f.u[dst] ?? null };
}

function diagram(c, dst, p) {
  const bar = (u, col) => (u == null ? '<div class="muted">NOT RECORDED</div>' : `<div style="height:10px;border-radius:5px;background:var(--line);position:relative;margin:4px 0"><div style="height:10px;border-radius:5px;width:${Math.min(100, 100 * u / 1.2)}%;background:${col}"></div><div style="position:absolute;left:${100 / 1.2}%;top:-3px;height:16px;border-left:2px dashed #f3a14f"></div></div>`);
  const box = (t, u, col) => `<div style="border:1.5px solid ${col};border-radius:8px;padding:8px 18px;text-align:center"><div class="muted">${esc(t)}</div><div style="font-size:22px;font-weight:700">${u == null ? NR : fmt(u, 2)}</div></div>`;
  const up = p && p.predicted_dst_utilization != null && p.dst_utilization_margin != null ? p.predicted_dst_utilization + p.dst_utilization_margin : null;
  const grp = (t, a, b) => `<div style="margin-top:10px"><div class="row"><b>${esc(t)}</b><span class="muted">${a == null ? NR : fmt(a, 2)} → ${b == null ? 'not predicted yet' : fmt(b, 2)}</span></div>${bar(a, '#8a96a8')}${bar(b, '#32b8ff')}</div>`;
  const cap = up == null ? '' : `<table style="margin-top:10px"><tbody>${row('Predicted destination utilization', val(p.predicted_dst_utilization))}${row('Uncertainty margin', val(p.dst_utilization_margin, 4))}${row('Destination upper bound', val(up))}${row('Remaining slack to U = 1', val(1 - up))}</tbody></table><div class="muted" style="margin-top:6px">Capacity bound (upper bound below 1): <b>${up < 1 ? 'PASS' : 'FAIL'}</b>. Only this one bound is checked here; the Safety Gate answer is shown below exactly as the backend returns it.</div>`;
  return `<div class="card"><div class="head"><span class="title">Hypothetical action</span><span class="muted">dashed orange line = U = 1; grey bar = now, blue bar = predicted</span></div><div style="display:flex;align-items:center;justify-content:space-between;gap:12px">${box((c.src || '—').toUpperCase() + ' · Source', c.srcU, '#e5484d')}<div style="text-align:center"><div style="display:inline-block;border-radius:50%;background:#1b9fb8;color:#fff;padding:8px 12px;font-weight:700">${esc(c.sw || '')}</div><div class="muted">move to →</div></div>${box(String(dst).toUpperCase() + ' · Target', c.dstU, '#3b82f6')}</div>${grp('Source ' + (c.src || '').toUpperCase(), c.srcU, p ? p.predicted_src_utilization : null)}${grp('Destination ' + String(dst).toUpperCase(), c.dstU, p ? p.predicted_dst_utilization : null)}${cap}</div>`;
}

function draw() {
  const sw = $('wi-sw').value, dst = $('wi-dst').value, c = current(sw, dst), p = R.predict, e = R.evaluate, d = R.plan;
  const pOk = p && (p.status === 'READY' || p.status === 'OK') && p.predicted_dst_utilization != null, eOk = e && !(e.status && e.status !== 'OK');
  const m = eOk ? (e.candidates || []).find((x) => { const v = Object.values(x.candidate || {}).map(String); return v.includes(sw) && v.includes(dst) && (!c.src || v.includes(c.src)); }) : null;
  let html = `<div class="card tight"><div class="inline" style="flex-wrap:wrap;gap:14px"><b>Now</b><span>${esc(sw)} on ${esc(upper(c.src || '—'))}</span><span>U ${esc(upper(c.src || ''))} <b>${val(c.srcU, 2)}</b></span><span>U ${esc(upper(dst))} <b>${val(c.dstU, 2)}</b></span><span>${val(c.pps, 0)} pps</span><span class="muted">snapshot ${esc(c.f.id || '—')}</span></div></div>`;
  // Before / after on the topology: from the backend evaluation of this candidate when there is one, else from Predict.
  if (m) {
    const sf = m.safety || {}, rk = ((e.ranking || {}).ranked || []).find((r) => String(r.candidate_id) === String((m.candidate || {}).candidate_id)) || {};
    html += card('Before and after on the topology', whatIfVisual(S.ep, c.f, {
      sw, src: (m.candidate || {}).source_controller || c.src, dst, pred_src: rk.predicted_src_utilization ?? pick(p, ['predicted_src_utilization']) ?? null,
      pred_dst: sf.predicted_dst_utilization ?? (pOk ? p.predicted_dst_utilization : null), margin: sf.utilization_margin ?? (pOk ? p.dst_utilization_margin : null),
      upper: sf.dst_upper_bound ?? (pOk && p.dst_utilization_margin != null ? p.predicted_dst_utilization + p.dst_utilization_margin : null), pred_imbalance: rk.predicted_imbalance ?? pick(p, ['predicted_imbalance']) ?? null,
      failed: sf.failed_checks || [], skipped: sf.skipped_checks || [], passed: sf.passed_checks || null, precheck: (m.precheck || {}).reasons || [], safe: m.safe, score: rk.total_score ?? null,
    }, { source: 'backend' }));
  } else if (pOk) {
    const up = p.predicted_dst_utilization != null && p.dst_utilization_margin != null ? p.predicted_dst_utilization + p.dst_utilization_margin : null;
    const why = !e ? 'Press <b>Evaluate candidates</b> for the Safety Gate result of this move.'
      : !eOk ? `Evaluate answered ${esc(e.status)}${e.reason ? ': ' + esc(e.reason) : ''}, so the Safety Gate did not run.`
        : !(e.at_risk || []).length ? `No controller is at risk at snapshot ${esc(e.snapshot_id || '')}: the backend builds and checks candidates only for an at-risk source, so this move was not put through the Safety Gate (NO_RISK). The prediction above is still the backend's.`
          : `The evaluation at snapshot ${esc(e.snapshot_id || '')} did not generate ${esc(sw)} → ${esc(upper(dst))} (at risk: ${esc((e.at_risk || []).join(', '))}); see the backend numbers below.`;
    html += card('Before and after on the topology', whatIfVisual(S.ep, c.f, { sw, src: c.src, dst, pred_src: p.predicted_src_utilization, pred_dst: p.predicted_dst_utilization,
      margin: p.dst_utilization_margin, upper: up, pred_imbalance: p.predicted_imbalance }, { source: 'predict', gateNote: why }));
  } else if (p) {
    html += card('Before and after on the topology', `<div class="note">Predict answered <b>${esc(p.status)}</b>${p.reason ? ': ' + esc(p.reason) : ''}. The backend gives no numbers then (for example while the Twin is INVALID).</div>`);
  } else {
    html += diagram({ ...c, sw }, dst, p) + '<div class="muted" style="margin:6px 2px">Press <b>Predict outcome</b>, then <b>Evaluate candidates</b>, to see the move before and after on the topology.</div>';
  }
  // Every number the backend returned, folded so the page fits one screen.
  let det = '';
  if (p) {
    const up = p.predicted_dst_utilization != null && p.dst_utilization_margin != null ? p.predicted_dst_utilization + p.dst_utilization_margin : null;
    det += `<div class="grid2">${card('Prediction', `<div class="muted">status <b>${esc(p.status)}</b>${p.reason ? ' · ' + esc(p.reason) : ''}</div><table><tbody>${row('model', esc(p.model_name || '—') + ' ' + esc(p.model_version || ''))}${row('predicted source U', val(p.predicted_src_utilization))}${row('predicted target U', val(p.predicted_dst_utilization))}${row('predicted source response p95 (ms)', val(p.predicted_src_response_p95_ms, 1))}${row('predicted target response p95 (ms)', val(p.predicted_dst_response_p95_ms, 1))}${row('worst response p95 (ms)', val(p.predicted_worst_response_p95_ms, 1))}${row('predicted imbalance |U_src − U_dst| / 2', val(p.predicted_imbalance))}${row('inference time (ms)', val(p.inference_time_ms, 1))}</tbody></table>`)}`
      + card('Uncertainty', `<table><tbody>${row('target U margin m_U', val(p.dst_utilization_margin, 4))}${row('upper bound (predicted + m_U)', val(up))}${row('response margin (ms)', val(p.response_margin_ms, 1))}${row('snapshot quality score', val(p.quality_score))}${row('snapshot consistency score', val(p.consistency_score))}</tbody></table>`) + '</div>' + raw(p);
  }
  if (e) {
    det += card('Backend evaluation', !eOk ? `<div class="note">Backend says ${esc(e.status)}${e.reason ? ': ' + esc(e.reason) : ''}${e.detail ? ' (' + esc(e.detail) + ')' : ''}.</div>`
      : `<div class="muted">snapshot ${esc(e.snapshot_id)} · policy ${esc(e.policy_version)} · at risk: ${val(e.at_risk)} · funnel raw ${val(e.funnel?.raw, 0)} → eligible ${val(e.funnel?.eligible, 0)} → safe ${val(e.funnel?.safe, 0)} (dropped ${val(e.funnel?.dropped, 0)})</div>`
        + (m ? `<table><tbody>${tree(m)}</tbody></table>` : `<div class="note">No candidate ${esc(sw)} → ${esc(dst)} in this evaluation. ${(e.dropped || []).filter((x) => JSON.stringify(x).includes(`"${sw}"`)).map((x) => esc(JSON.stringify(x))).join('<br>') || 'Not listed as dropped either.'}</div>`)) + raw(e);
  }
  if (det) html += `<details class="section"><summary class="muted" style="cursor:pointer">All numbers the backend returned (prediction, uncertainty, evaluation)</summary>${det}</details>`;
  if (d) {
    const sel = d.selected || null;
    html += card('Decision (dry run, nothing executed)', `<div class="muted">status <b>${val(d.status)}</b>${d.decision_id ? ' · ' + esc(d.decision_id) : ''}${d.idempotent_replay ? ' · same snapshot as an earlier plan' : ''}</div>`
      + (sel ? `<table><tbody>${tree(sel)}</tbody></table>` : '<div class="note">No action selected (NO_MIGRATION). Reason: ' + val(d.reasons) + (d.detail ? ' · ' + esc(d.detail) : '') + '</div>'), 'The selected action is the planner choice for the whole network, not necessarily the switch picked above.') + raw(d);
  }
  $('wi-out').innerHTML = html;
}

async function run(kind) {
  $('wi-msg').textContent = '';
  const sw = $('wi-sw').value, dst = $('wi-dst').value, src = current(sw, dst).src;
  try {
    if (kind === 'predict') {
      if (!src) throw new Error('the Twin has no owner for this switch yet');
      R.predict = await call('POST', '/ctl/whatif/predict', { switch_id: sw, source_controller: src, target_controller: dst });
    } else if (kind === 'evaluate') R.evaluate = await call('POST', '/ctl/whatif/evaluate', {});
    else {
      const yes = await ask('Plan a decision (dry run)?', '<ul><li>The backend plans the whole decision <b>without executing</b> anything.</li><li>It writes <b>one decision record</b> to the LIVE data folder (same snapshot gives the same record).</li></ul>', 'Plan');
      if (!yes) return;
      R.plan = await call('POST', '/ctl/whatif/plan', { confirm: true });
    }
  } catch (err) { $('wi-msg').textContent = err.message; return; }
  draw();
}

export const whatif = {
  update() {
    if (S.set.mode === 'live' || !$('wv-host')) return;
    const L = S.ep.decisions.filter((d) => d.candidates?.length && d.t <= S.t + 1e-6), k = (S.sel.decision?.id || '') + '|' + (L.length ? L[L.length - 1].id : '');
    if (k !== this.wv) { this.wv = k; recordedWhatIf($('wv-host')); }
  },
  id: 'whatif', title: 'What-if Sandbox', sub: 'Ask the real backend what a migration would do; nothing is executed',
  mount(root) {
    const ep = S.ep;
    if (S.set.mode !== 'live') {
      root.innerHTML = '<div class="card tight"><div class="inline"><b>REPLAY</b><span>A new question needs LIVE (an episode running). Below: what the backend recorded for the candidates of a decision.</span></div></div><div id="wv-host"></div>';
      this.wv = null; recordedWhatIf($('wv-host'));
      return;
    }
    let tk = ''; try { tk = sessionStorage.getItem(TK) || ''; } catch (_) { /* private window */ }
    const f = frameAt(ep, S.t);
    root.innerHTML = card('Choose a hypothetical move', `<div class="row" style="display:flex;gap:12px;flex-wrap:wrap;align-items:flex-end">
      <label>Switch<br><select class="select" id="wi-sw">${ep.switches.map((s, i) => `<option value="${esc(s)}">${esc(s)} (now on ${esc(f.owner[i] || '—')})</option>`).join('')}</select></label>
      <label>Target controller<br><select class="select" id="wi-dst">${ep.controllers.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join('')}</select></label>
      <label>Control token<br><input class="select" id="wi-tk" type="password" value="${esc(tk)}" placeholder="control token" style="width:220px"></label>
      <button class="btn" id="wi-p">Predict outcome</button><button class="btn" id="wi-e">Evaluate candidates</button><button class="btn" id="wi-d">Plan (dry run)</button></div>
      <div class="red" id="wi-msg" style="margin-top:6px"></div>`, 'Only the three read-only backend calls are allowed here. Execute and kill-switch are not reachable from this page.')
      + '<div id="wi-out"></div>';
    $('wi-tk').onchange = () => { try { sessionStorage.setItem(TK, $('wi-tk').value.trim()); } catch (_) { /* private window */ } };
    $('wi-p').onclick = () => run('predict'); $('wi-e').onclick = () => run('evaluate'); $('wi-d').onclick = () => run('plan');
    // the target list never offers the switch's own controller; the first other controller is preselected
    const fixDst = () => { const own = frameAt(S.ep, S.t).owner[S.ep.switches.indexOf($('wi-sw').value)], keep = $('wi-dst').value;
      const opts = S.ep.controllers.filter((x) => x !== own);
      $('wi-dst').innerHTML = opts.map((x) => `<option value="${esc(x)}" ${x === keep ? 'selected' : ''}>${esc(x)}</option>`).join(''); };
    fixDst();
    $('wi-sw').onchange = () => { fixDst(); R = {}; $('wi-out').innerHTML = ''; };
    $('wi-dst').onchange = () => { R = {}; $('wi-out').innerHTML = ''; };
    R = {};
  },
};
