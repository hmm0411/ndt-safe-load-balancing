// Safety Gate, Execution and Calibration pages (everything after the forecast).
import { S, decisionAt, seek } from '../store.js';
import { hbars, scatter } from '../chart.js';
import { $, ctlColor, esc, fmt, statusClass, upper } from '../util.js';
import { EXPLAIN, statusTag } from './common.js';

const C = (ep, c) => `<span class="cdot" style="background:${ctlColor(ep, c)}"></span>${upper(c)}`;

export const gate = {
  id: 'gate', title: 'Safety Gate', sub: 'Every candidate (switch, source, target) with its predicted outcome, the checks it failed and its rank',
  mount(root) {
    const ep = S.ep;
    const counts = {}, reasons = {};
    ep.decisions.forEach((d) => {
      if (d.mode === 'DRY_RUN') return;
      counts[d.status] = (counts[d.status] || 0) + 1;
      Object.entries(d.reasons || {}).forEach(([k, v]) => { reasons[k] = (reasons[k] || 0) + v; });
    });
    root.innerHTML = `<div class="card tight"><div class="inline"><span class="title">Decision</span>
      <button class="btn" id="gt-prev">◀ previous with candidates</button><button class="btn" id="gt-next">next with candidates ▶</button>
      <span class="note" id="gt-at"></span></div></div>
      <div class="grid g2 section" style="grid-template-columns:2fr 1fr"><div class="card"><div class="head"><span class="title">Candidates at this decision</span><span class="muted">safe first, by ranking score · m_U from the outcome model's validation (split conformal)</span></div><div id="gt-table" style="max-height:560px;overflow:auto"></div></div>
      <div class="grid"><div class="card"><div class="head"><span class="title">Decision statuses (episode)</span></div><div id="gt-status"></div></div>
      <div class="card"><div class="head"><span class="title">Rejection reasons (episode, candidates)</span></div><div id="gt-reasons"></div></div>
      <div class="card"><div class="head"><span class="title">How to read it</span></div><div class="note">A candidate passes when its predicted destination load plus the margin stays under the safe level (Û_dst + m_U ≤ U_safe), its predicted response time plus m_R stays under R95_max, and the switch, source and target are free (no cooldown, no open transaction). Safe candidates are ranked; the best one runs only if it beats NO_MIGRATION, which is always in the action set.</div></div></div></div>`;
    hbars($('gt-status'), Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ label: k, value: v, note: EXPLAIN[k], color: { ok: 'var(--green)', warn: 'var(--yellow)', bad: 'var(--red)' }[statusClass(k)] || 'var(--cyan)' })));
    hbars($('gt-reasons'), Object.entries(reasons).sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ label: k, value: v, color: 'var(--orange)' })));
    const withC = ep.decisions.filter((d) => d.candidates?.length);
    const jump = (dir) => {
      const cur = S.sel.decision ? S.sel.decision.t : S.t;
      const d = dir > 0 ? withC.find((x) => x.t > cur + 1e-6) : [...withC].reverse().find((x) => x.t < cur - 1e-6);
      if (d) { S.sel.decision = d; seek(d.t); }
    };
    $('gt-prev').onclick = () => jump(-1);
    $('gt-next').onclick = () => jump(1);
    this.key = null;
    this.update(S.t);
  },
  update(t) {
    const ep = S.ep;
    let d = decisionAt(ep, t), note = '';
    if (S.sel.decision && Math.abs(S.sel.decision.t - t) < 1e-6) d = S.sel.decision;
    if (S.sel.pin) { const pd = ep.decisions.find((x) => x.id === S.sel.pin.id); if (pd) d = pd; }  // pinned in the Decision trace
    if (d && !d.candidates?.length) {   // show the last decision that evaluated candidates
      const prev = [...ep.decisions].reverse().find((x) => x.t <= t && x.candidates?.length);
      if (prev) { note = `current decision t = ${fmt(d.t, 1)} s is ${d.status}; showing the last decision with candidates · `; d = prev; }
    }
    const key = d?.id;
    if (key === this.key) return;
    this.key = key;
    if (!d) { $('gt-at').textContent = 'warm-up, no decision yet'; $('gt-table').innerHTML = '<div class="empty">No decision before the end of the warm-up.</div>'; return; }
    $('gt-at').innerHTML = `${note}t = ${fmt(d.t, 1)} s · ${statusTag(d.status)} · at risk: ${d.at_risk?.map((c) => C(ep, c)).join(' ') || 'none'}`;
    if (!d.candidates?.length) { $('gt-table').innerHTML = `<div class="empty">No candidates at this decision.<br>${esc(EXPLAIN[d.status] || '')}<br>Use "next with candidates".</div>`; return; }
    const sel = d.selected?.candidate_id;
    const rows = [...d.candidates].sort((a, b) => (b.safe - a.safe) || ((b.score ?? -1) - (a.score ?? -1)));
    let rank = 0;
    $('gt-table').innerHTML = `<table><thead><tr><th>#</th><th>switch</th><th>move</th><th class="num">share</th><th class="num">Û_dst</th><th class="num">+ m_U</th><th class="num">upper</th><th>checks</th><th class="num">score</th></tr></thead><tbody>
      <tr><td>—</td><td colspan="2"><b>NO_MIGRATION</b></td><td colspan="5" class="muted">keep the current mapping (always allowed)</td><td class="num">${sel ? '' : '<span class="tag ok">chosen</span>'}</td></tr>
      ${rows.map((c) => `<tr class="${c.id === sel ? 'cur' : ''}"><td>${c.safe ? ++rank : ''}</td><td class="mono">${esc(c.switch)}</td><td>${C(ep, c.src)} → ${C(ep, c.dst)}</td><td class="num">${c.share == null ? '—' : fmt(100 * c.share, 1) + '%'}</td>
      <td class="num">${fmt(c.pred_dst)}</td><td class="num">${fmt(c.margin, 3)}</td><td class="num ${c.upper != null && c.upper > 1 ? 'red' : ''}">${fmt(c.upper)}</td>
      <td>${c.safe ? '<span class="tag ok">pass</span>' : ''}${(c.failed || []).map((x) => `<span class="tag bad">${esc(x)}</span>`).join('')}${(c.precheck || []).map((x) => `<span class="tag warn">${esc(x)}</span>`).join('')}${c.outcome_status && c.outcome_status !== 'OK' ? `<span class="tag warn">${esc(c.outcome_status)}</span>` : ''}</td>
      <td class="num">${fmt(c.score, 3)}${c.id === sel ? ' <span class="tag ok">chosen</span>' : ''}</td></tr>`).join('')}</tbody></table>`;
  },
};

const STEPS = ['PREPARING', 'ROLE_SWITCHING', 'VERIFYING', 'COMMITTED'];

export const execution = {
  id: 'execution', title: 'Execution', sub: 'OpenFlow role change, verification on the target, then commit or rollback',
  mount(root) {
    const ep = S.ep;
    root.innerHTML = `<div class="card"><div class="head"><span class="title">Transactions in this episode</span><span class="muted">click a row to seek to it</span></div><div id="ex-table"></div></div>
      <div class="card section"><div class="head"><span class="title">Selected transaction</span></div><div id="ex-sel"></div>
      <div class="note" style="margin-top:8px">Steps: lock the switch → Role Request (target MASTER, source SLAVE) with Barrier → verification waits for a new Packet-In processed by the target → COMMITTED, or rollback to the source (RESTORED) if verification fails. The step detail per transaction is in the orchestrator log; the replay keeps the final status, the duration and the failure reason.</div></div>`;
    $('ex-table').innerHTML = ep.exec.length ? `<table><thead><tr><th>t (s)</th><th>switch</th><th>move</th><th>status</th><th class="num">duration (s)</th><th class="num">Û_dst</th><th class="num">observed U_dst</th><th>failure reason</th></tr></thead><tbody>${ep.exec.map((d, i) => `<tr class="click" data-i="${i}"><td>${fmt(d.t, 1)}</td><td class="mono">${esc(d.selected.switch)}</td><td>${C(ep, d.selected.src)} → ${C(ep, d.selected.dst)}</td><td>${statusTag(d.status)}</td><td class="num">${fmt(d.transaction?.duration_s, 2)}</td><td class="num">${fmt(d.selected.pred_dst)}</td><td class="num">${fmt(d.actual_post?.u_dst)}</td><td class="small">${esc(d.transaction?.failure_reason || '')}</td></tr>`).join('')}</tbody></table>`
      : '<div class="empty">No migration was executed in this episode.</div>';
    $('ex-table').addEventListener('click', (e) => { const r = e.target.closest('[data-i]'); if (r) seek(ep.exec[+r.dataset.i].t); });
    this.key = null;
    this.update(S.t);
  },
  update(t) {
    const ep = S.ep;
    const d = [...ep.exec].reverse().find((x) => x.t <= t + 1e-6) || ep.exec[0];
    if (!d || d.id === this.key) return;
    this.key = d.id;
    document.querySelectorAll('#ex-table tr[data-i]').forEach((r) => r.classList.toggle('cur', ep.exec[+r.dataset.i] === d));
    const st = d.status, failed = st !== 'COMMITTED';
    const steps = failed ? ['PREPARING', 'ROLE_SWITCHING', 'VERIFYING', 'FAILED', st === 'RESTORED' ? 'RESTORED' : 'NOT RESTORED'] : STEPS;
    $('ex-sel').innerHTML = `<div class="timeline" style="grid-template-columns:repeat(${steps.length},1fr)">${steps.map((s) => `<div class="step ${['FAILED', 'NOT RESTORED'].includes(s) ? 'fail' : ''}"><i class="circle">${['FAILED', 'NOT RESTORED'].includes(s) ? '✕' : '✓'}</i><small>${s}</small></div>`).join('')}</div>
      <div class="kv"><span>decision</span><b>t = ${fmt(d.t, 1)} s · ${esc(d.selected.switch)} ${upper(d.selected.src)} → ${upper(d.selected.dst)}</b><span>transaction</span><b class="mono">${esc(d.transaction?.transaction_id || '—')}</b><span>duration</span><b>${fmt(d.transaction?.duration_s, 2)} s</b>
      <span>predicted U_src / U_dst</span><b>${fmt(d.selected.pred_src)} / ${fmt(d.selected.pred_dst)}</b><span>observed U_src / U_dst</span><b>${fmt(d.actual_post?.u_src)} / ${fmt(d.actual_post?.u_dst)}</b>${d.transaction?.failure_reason ? `<span>failure</span><b class="yellow">${esc(d.transaction.failure_reason)}</b>` : ''}</div>`;
  },
};

export const calibration = {
  id: 'calibration', title: 'Calibration', sub: 'Predicted against observed state after each migration (the feedback loop)',
  mount(root) {
    const ep = S.ep;
    const pts = ep.exec.filter((d) => d.actual_post?.u_dst != null && d.selected?.pred_dst != null);
    root.innerHTML = `<div class="grid g2"><div class="card"><div class="head"><span class="title">Predicted vs observed U_dst after migration</span><span class="muted">on the dashed line = perfect · above = under-predicted (unsafe side)</span></div><div class="chart xl" id="cb-sc"></div></div>
      <div class="card"><div class="head"><span class="title">Errors</span></div><div id="cb-tab"></div>
      <div class="note" style="margin-top:8px">Observed = mean of the first valid snapshots after the settle time. After each executed migration the residual (observed − predicted) is fed back and the margin is updated from it (Full method; "ndt_no_feedback" keeps the margin fixed). One episode has few migrations, so this page shows the mechanism, not a calibration result.</div></div></div>`;
    if (!pts.length) { $('cb-sc').innerHTML = '<div class="chart-empty">No migration with an observed outcome in this episode.</div>'; $('cb-tab').innerHTML = ''; return; }
    const lo = Math.min(0, ...pts.map((d) => Math.min(d.selected.pred_dst, d.actual_post.u_dst))) , hi = Math.max(1.1, ...pts.map((d) => Math.max(d.selected.pred_dst, d.actual_post.u_dst)) ) + 0.05;
    scatter($('cb-sc'), {
      points: pts.map((d) => ({ x: d.selected.pred_dst, y: d.actual_post.u_dst, color: ctlColor(ep, d.selected.dst), d, label: `t=${fmt(d.t, 0)} s ${esc(d.selected.switch)} → ${upper(d.selected.dst)}<br>predicted ${fmt(d.selected.pred_dst)} · observed ${fmt(d.actual_post.u_dst)}` })),
      xLabel: 'predicted U_dst', yLabel: 'observed U_dst', lo: Math.max(0, lo - 0.05), hi, onClick: (p) => seek(p.d.t),
    });
    $('cb-tab').innerHTML = `<table><thead><tr><th>t (s)</th><th>move</th><th class="num">pred</th><th class="num">observed</th><th class="num">error</th><th class="num">m_U</th><th>within margin</th></tr></thead><tbody>${pts.map((d) => {
      const e = d.actual_post.u_dst - d.selected.pred_dst, m = d.selected.margin;
      return `<tr class="click" data-seek="${d.t}"><td>${fmt(d.t, 1)}</td><td>${esc(d.selected.switch)} → ${upper(d.selected.dst)}</td><td class="num">${fmt(d.selected.pred_dst)}</td><td class="num">${fmt(d.actual_post.u_dst)}</td><td class="num ${e > 0 ? 'yellow' : ''}">${e >= 0 ? '+' : ''}${fmt(e, 3)}</td><td class="num">${fmt(m, 3)}</td><td>${m == null ? '—' : e <= m ? '<span class="tag ok">yes</span>' : '<span class="tag bad">no</span>'}</td></tr>`;
    }).join('')}</tbody></table>`;
  },
  update() {},
};
