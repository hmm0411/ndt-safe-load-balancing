// LIVE view of the Decision & Safety Gate tab. The orchestrator API has no endpoint for the decisions the
// automatic loop took, so this view asks the backend to evaluate the CURRENT snapshot with the same code
// (POST /api/v1/twin/decision/evaluate through the token-protected /ctl/whatif/evaluate). Read-only: no
// transaction, no ownership change, no role request.
import { S, frameAt } from '../store.js';
import { $, esc, fmt, upper } from '../util.js';
import { call } from './control.js';
import { checkResults, checksTable, hardGateCard } from './gatechecks.js';

let timer = null;
const st = { data: null, err: null, pick: null, at: null };

function render() {
  const el = $('gl-body'); if (!el) return;
  const ep = S.ep, fr = ep ? frameAt(ep, S.t) : null;
  let h = fr ? hardGateCard(fr, 'Hard Gate of the current snapshot') : '';
  const d = st.data;
  if (st.err) h += `<div class="card section"><div class="red">${esc(st.err)}</div><div class="muted" style="margin-top:6px">The evaluation needs a running LIVE episode and the control token (enter it once on Experiment Control).</div></div>`;
  else if (!d) h += '<div class="card section"><div class="muted">Asking the backend…</div></div>';
  else if (d.status !== 'OK') h += `<div class="card section"><div class="head"><span class="title">Safety Gate evaluation</span></div><b>${esc(d.status)}</b>: ${esc(d.reason || '')}${d.detail ? ' · ' + esc(String(d.detail)) : ''}<div class="muted" style="margin-top:6px">${d.reason === 'FORECAST_NOT_READY' ? 'The forecast needs 11 valid snapshots in a row; after a fault or a restart this takes a while.' : ''}</div></div>`;
  else {
    const f = d.funnel || {}, cs = d.candidates || [];
    const id = (e) => e.candidate?.candidate_id;
    if (!cs.some((e) => id(e) === st.pick)) st.pick = (cs.find((e) => e.safe) || cs[0]) ? id(cs.find((e) => e.safe) || cs[0]) : null;
    h += `<div class="card section"><div class="head"><span class="title">Safety Gate evaluation of the current snapshot</span><span class="muted mono">${esc(d.snapshot_id || '')} · ${st.at ? new Date(st.at).toLocaleTimeString() : ''}</span></div>`
      + `<div class="kv"><span>controllers at risk</span><b>${d.at_risk?.length ? d.at_risk.map(upper).join(', ') : 'none: no candidate is generated, the loop answers NO_RISK'}</b>`
      + `<span>candidates</span><b>${f.raw ?? 0} generated → ${f.eligible ?? 0} passed the pre-check → ${f.safe ?? 0} safe</b></div>`
      + (cs.length ? `<table style="margin-top:8px"><thead><tr><th>switch</th><th>move</th><th>pre-check</th><th class="num">Û_dst + m_U</th><th>safe</th><th>failed checks</th></tr></thead><tbody>${cs.map((e) => {
        const c = e.candidate || {}, s = e.safety || {}, pre = e.precheck?.reasons || [];
        return `<tr class="click ${id(e) === st.pick ? 'cur' : ''}" data-gl="${esc(id(e))}"><td>${esc(c.switch_id)}</td><td>${upper(c.source_controller)} → ${upper(c.target_controller)}</td><td>${pre.length ? esc(pre.join(', ')) : 'ok'}</td><td class="num">${s.dst_upper_bound == null ? '—' : fmt(s.dst_upper_bound)}</td><td>${e.safe ? '<span class="tag ok">safe</span>' : '<span class="tag bad">no</span>'}</td><td class="muted">${esc((s.failed_checks || []).join(', '))}</td></tr>`;
      }).join('')}</tbody></table>` : '')
      + '</div>';
    const e = cs.find((x) => id(x) === st.pick);
    if (e) {
      const s = e.safety || {};
      h += `<div class="card section"><div class="head"><span class="title">Candidate ${esc(e.candidate.switch_id)} · ${upper(e.candidate.source_controller)} → ${upper(e.candidate.target_controller)}: the 11 checks</span></div>`
        + checksTable(checkResults({ passed: s.passed_checks || null, failed: s.failed_checks || [], skipped: s.skipped_checks || [], precheck: e.precheck?.reasons || [] })) + '</div>';
    }
  }
  el.innerHTML = h;
}

async function poll() {
  if (!$('gl-body')) { clearInterval(timer); timer = null; return; }
  try { st.data = await call('POST', '/ctl/whatif/evaluate', {}); st.err = null; st.at = Date.now(); }
  catch (e) { st.err = e.message; }
  render();
}

export const liveGate = {
  mount(root) {
    root.innerHTML = '<div class="alert">LIVE: the automatic decisions are not exposed by the API, so this tab shows the backend\'s own evaluation of the current snapshot, refreshed every 3 s. It changes nothing on the network.</div><div id="gl-body"></div>';
    $('gl-body').onclick = (ev) => { const r = ev.target.closest('[data-gl]'); if (r) { st.pick = r.dataset.gl; render(); } };
    clearInterval(timer); poll(); timer = setInterval(poll, 3000);
  },
  update() { render(); },
};
