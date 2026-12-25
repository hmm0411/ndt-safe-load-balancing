// Transaction Inspector: successful / rollback transactions, revalidation, predicted vs observed, per-state history.
// Per-state timestamps exist only in the live backend (tx.history); replay stores status and total duration, so they show NOT RECORDED.
import { S, seek } from '../store.js';
import { $, esc, fmt, upper } from '../util.js';
import { execution } from './migration.js';

const NR = '<span class="tag">NOT RECORDED</span>';
const STATES = ['PREPARING', 'ROLE_SWITCHING', 'VERIFYING', 'COMMITTED'];
const BACK = ['ROLLING_BACK', 'RESTORED'];

export const txInspector = {
  id: 'execution', title: 'Transaction Inspector', sub: 'Role-change transactions: outcome, revalidation, predicted against observed, rollback',
  mount(root) {
    root.innerHTML = '<div class="card"><div class="head"><span class="title">Transaction inspector</span><span id="tx-tabs"></span></div><div id="tx-body"></div></div><div id="tx-fault"></div><div id="tx-old" style="margin-top:14px"></div>';
    execution.mount($('tx-old'));
    const fc = S.ep.faults?.check, fe = S.ep.faults?.events || [], v = (x) => (x == null ? NR : esc(String(x)));
    $('tx-fault').innerHTML = fc && fe.length ? `<div class="card section"><div class="head"><span class="title">Fault-injected migration</span><span class="muted">from faults.check and faults.events; issued by the fault script, so it is not in the decision list</span></div><div class="kv"><span>scenario</span><b>${v(fc.scenario)}</b><span>migration status</span><b>${fc.migration_status ? v(fc.migration_status) : fc.http_statuses ? 'HTTP ' + esc(fc.http_statuses.join(' and ')) : NR}</b><span>owner after</span><b>${fc.owner_after ? v(fc.owner_after) : v(fe.filter((e) => e.action === 'post_check').map((e) => e.owner).pop())}</b><span>fault check passed</span><b>${v(fc.pass)}</b></div><table><thead><tr><th class="num">t (s)</th><th>action</th><th>detail</th></tr></thead><tbody>${fe.map((e) => `<tr class="click" data-seek="${e.t}"><td class="num">${fmt(e.t, 1)}</td><td>${esc(e.action)}</td><td>${esc([e.signal, e.controller_id, e.switch_id && (e.action === 'post_check' ? `${e.switch_id} owner ${e.owner ?? 'not recorded'}` : `${e.switch_id} ${e.source} → ${e.target}`), e.http_status != null && `HTTP ${e.http_status}`, e.status, e.http_status === 409 && e.detail, e.during_verification_delay && 'during the verification delay'].filter(Boolean).join(' · '))}</td></tr>`).join('')}</tbody></table></div>` : '';
    $('tx-fault').onclick = (e) => { const r = e.target.closest('[data-seek]'); if (r) seek(+r.dataset.seek); };
    this.tab = 'ok'; this.key = null;
    $('tx-tabs').onclick = (e) => { const b = e.target.closest('[data-tab]'); if (b) { this.tab = b.dataset.tab; this.key = null; this.update(S.t); } };
    $('tx-body').onclick = (e) => { const r = e.target.closest('[data-seek]'); if (r) seek(+r.dataset.seek); };
    this.update(S.t);
  },
  update(t) {
    execution.update(t);
    const ep = S.ep, all = ep.exec || [];
    const ok = all.filter((d) => d.status === 'COMMITTED'), rb = all.filter((d) => d.status !== 'COMMITTED');
    const list = this.tab === 'ok' ? ok : rb;
    const cur = [...list].reverse().find((x) => x.t <= t + 1e-6) || list[0];
    const key = `${this.tab}|${cur?.id}|${list.length}`;
    if (key === this.key) return;
    this.key = key;
    $('tx-tabs').innerHTML = `<button class="btn ${this.tab === 'ok' ? 'on' : ''}" data-tab="ok">Successful (${ok.length})</button> <button class="btn ${this.tab === 'rb' ? 'on' : ''}" data-tab="rb">Rollback / failed (${rb.length})</button>${['RESTORED', 'FAILED'].includes(S.ep.faults?.check?.migration_status) ? ` <span class="tag">+ 1 fault-injected ${esc(S.ep.faults.check.migration_status)}, see below</span>` : ''}`;
    if (!cur) { $('tx-body').innerHTML = `<div class="empty">${this.tab === 'ok' ? 'No successful transaction' : 'No rollback or failed transaction'} in this episode.</div>`; return; }
    const tx = cur.transaction || {}, rv = cur.revalidation, ap = cur.actual_post, s = cur.selected || {};
    const failed = cur.status !== 'COMMITTED';
    const seq = failed ? ['PREPARING', 'ROLE_SWITCHING', 'VERIFYING', 'FAILED', ...BACK] : STATES;
    const rbState = cur.status === 'RESTORED' ? 'RESTORED' : cur.status === 'FAILED' ? 'ROLLBACK NOT CONFIRMED (status FAILED)' : cur.status;
    const err = (o, p) => (o == null || p == null ? null : o - p);
    const rb2 = cur.status === 'RESTORED', ok2 = cur.status === 'COMMITTED';
    const vr = tx.verification, rbk = tx.status === 'RESTORED', hist = tx.history, h0 = hist && hist[0] ? Date.parse(hist[0].at) : null, yn = (x) => (x === true ? 'yes' : x === false ? 'no' : 'NOT RECORDED');
    const hs = (st) => { const e = hist && hist.find((y) => y.state === st); return e && h0 != null ? `t+${fmt((Date.parse(e.at) - h0) / 1000, 3)} s` : NR; };
    const vcell = (i) => (!vr ? NR : i === 0 ? `source ${esc(vr.source_role)} · target ${esc(vr.target_role)}` : i === 1 ? `source ${yn(vr.source_connected)} · target ${yn(vr.target_connected)}` : i === 2 ? (vr.packet_in_verified ? 'PASS' : rbk ? 'NOT VERIFIED' : 'FAIL') : (vr.flow_mod_verified ? 'PASS' : rbk ? 'NOT VERIFIED' : 'FAIL'));
    const rbox = (c, role, col) => `<div style="border:1.5px solid ${col};border-radius:8px;padding:8px 16px;text-align:center;min-width:120px"><b>${esc(upper(c))}</b><div>${role}</div></div>`;
    const diag = `<div style="display:flex;justify-content:space-between;align-items:center;gap:12px;margin:6px 0 12px">${rbox(s.src, ok2 ? 'SLAVE' : rb2 ? 'MASTER' : 'NOT CONFIRMED', ok2 ? '#3b82f6' : rb2 ? '#35d39b' : '#8a96a8')}<div style="text-align:center"><span class="tag">${esc(s.switch)}</span><div class="muted">${ok2 ? 'ownership moved to ' + esc(upper(s.dst)) : rb2 ? 'ownership restored to ' + esc(upper(s.src)) : 'final ownership not confirmed'}</div></div>${rbox(s.dst, ok2 ? 'MASTER' : rb2 ? 'transfer FAILED' : 'NOT CONFIRMED', ok2 ? '#35d39b' : rb2 ? '#e5484d' : '#8a96a8')}</div>`;
    $('tx-body').innerHTML = `${diag}<div class="muted" style="margin-bottom:8px">Transaction states come from the backend (${STATES.concat(['FAILED', ...BACK]).join(', ')}). ${hist ? 'Times are from the backend history of this transaction (t+ = after PREPARING).' : 'Replay has no per-state timestamps.'}</div>`
      + `<div class="timeline" style="grid-template-columns:repeat(${seq.length},1fr)">${seq.map((x) => `<div class="step ${x === 'FAILED' ? 'fail' : ''}"><i class="circle"></i><b>${x}</b><small>${hs(x)}</small></div>`).join('')}</div>`
      + `<div class="txgrid"><div class="kv" style="margin-top:10px"><span>decision</span><b>t = ${fmt(cur.t, 1)} s · ${esc(s.switch)} ${upper(s.src)} → ${upper(s.dst)}</b>`
      + `<span>transaction</span><b class="mono">${esc(tx.transaction_id || 'NOT RECORDED')}</b>`
      + `<span>final status</span><b>${esc(cur.status)}${failed && rbState !== cur.status ? ' · ' + esc(rbState) : ''}</b>`
      + `<span>duration</span><b>${tx.duration_s == null ? 'NOT RECORDED' : fmt(tx.duration_s, 2) + ' s (whole transaction)'}</b>`
      + `<span>failure reason</span><b>${esc(tx.failure_reason || (failed ? 'NOT RECORDED' : 'none'))}</b>`
      + `<span>injected failure</span><b>${esc(tx.simulate_failure || 'none')}</b>`
      + `<span>revalidation</span><b>${rv ? (rv.passed ? 'PASS' : 'FAIL') + (rv.reasons?.length ? ' · ' + esc(rv.reasons.join(', ')) : '') + ' · ' + esc(rv.snapshot_id || '') : NR}</b>`
      + `<span>predicted U_src / U_dst</span><b>${fmt(s.pred_src)} / ${fmt(s.pred_dst)}</b>`
      + `<span>observed U_src / U_dst</span><b>${ap ? fmt(ap.u_src) + ' / ' + fmt(ap.u_dst) : NR}</b>`
      + `<span>error in U_dst (observed - predicted)</span><b>${err(ap?.u_dst, s.pred_dst) == null ? NR : fmt(err(ap.u_dst, s.pred_dst), 4)}</b>`
      + `<span>observed imbalance i_post</span><b>${ap?.i == null ? NR : fmt(ap.i, 4)}</b>`
      + `<span>post-migration snapshots</span><b>${ap?.snapshot_ids ? ap.snapshot_ids.length + ' valid snapshots after the settle time' : NR}</b></div>`
      + `<div class="txv"><div class="head" style="margin-top:10px"><span class="title">Verification checks</span></div><table><tbody>${['Expected OpenFlow role', 'Controller connectivity', 'Fresh Packet-In', 'Fresh Flow-Mod'].map((n, i) => `<tr><td>${n}</td><td class="num">${vcell(i)}</td></tr>`).join('')}<tr><td><b>All checks combined</b></td><td class="num"><b>${vr ? (vr.ok ? (rbk ? 'ROLLBACK VERIFIED' : 'PASS') : 'FAIL' + (vr.reasons && vr.reasons.length ? ' · ' + esc(vr.reasons.join(', ')) : '')) : cur.status === 'COMMITTED' ? 'PASS (transaction COMMITTED)' : 'FAIL or not confirmed (status ' + esc(cur.status) + ')'}</b></td></tr></tbody></table><div class="muted">${vr ? (rbk ? 'These checks come from the orchestrator after the rollback: roles and connectivity of the restored owner; Packet-In and Flow-Mod are reported false because the transaction was not verified on the target.' : 'Per-check results come from the orchestrator (verification of this transaction).') : 'Per-check results are not stored in replay.'}</div></div></div>`
      + `<div class="muted" style="margin-top:8px">Verification means the target controller processed a new Packet-In after the role change; it is not an end-to-end traffic check.</div>`
      + `<table style="margin-top:10px"><thead><tr><th>t (s)</th><th>move</th><th>status</th><th class="num">duration (s)</th></tr></thead><tbody>${list.map((d) => `<tr class="click ${d === cur ? 'cur' : ''}" data-seek="${d.t}"><td>${fmt(d.t, 1)}</td><td>${esc(d.selected?.switch)} ${upper(d.selected?.src)} → ${upper(d.selected?.dst)}</td><td>${esc(d.status)}</td><td class="num">${fmt(d.transaction?.duration_s, 2)}</td></tr>`).join('')}</tbody></table>`;
  },
};
