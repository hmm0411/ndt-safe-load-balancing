// Pieces several pages share: the decision panel, chart bands, the controller pop-over.
import { S, decisionAt, frameAt, seek } from '../store.js';
import { ctlColor, esc, fmt, statusClass, upper } from '../util.js';
import { hbars } from '../chart.js';
import { liveOps } from '../liveops.js';

export const EXPLAIN = {
  INVALID_SNAPSHOT: 'Twin state invalid (not fresh, complete and consistent): the Hard Gate stops the loop.',
  NO_RISK: 'No controller at risk: measured U < 1 and forecast upper bound Û + m_f < 1.',
  NO_SAFE_ACTION: 'At risk, but every candidate failed a Safety Gate check: NO_MIGRATION is the safe choice.',
  DEFERRED: 'A safe candidate exists but the loop waits (cooldown, open transaction or minimum gain).',
  COMMITTED: 'Migration executed, verified on the target and committed.',
  RESTORED: 'Migration executed, verification failed, ownership rolled back to the source.',
  FAILED: 'Migration failed and could not be restored cleanly.',
  ONE_SHOT_DONE: 'Oracle run: the single forced migration was already done.',
  RANK_UNAVAILABLE: 'Oracle run: the forced rank does not exist at this decision.',
};

/** Fault window and warm-up as chart bands. */
export function bands(ep) {
  const b = [{ x0: 0, x1: ep.episode.warmup_s || 0, cls: 'warm' }];
  if (ep.fault) b.push({ x0: ep.fault.x0, x1: ep.fault.x1 });
  return b;
}

export const execMarkers = (ep) => ep.exec.map((d) => ({
  x: d.t, color: d.status === 'COMMITTED' ? 'var(--green)' : d.status === 'RESTORED' ? 'var(--yellow)' : 'var(--red)',
}));

/** U series of every controller over the whole episode. */
export function uSeries(ep, field = 'u') {
  return ep.controllers.map((c) => ({ name: c.toUpperCase(), color: ctlColor(ep, c), values: ep.frames[field][c] }));
}

export function statusTag(s) { return `<span class="tag ${statusClass(s)}">${esc(s || '—')}</span>`; }

const reasonList = (d) => Object.entries(d.reasons || {}).sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ label: k, value: v, color: 'var(--orange)' }));

/** The twin's decision at t: status, at-risk set, funnel, chosen action or why none. */
export function decisionPanel(host, ep, t, { compact = false } = {}) {
  const d = decisionAt(ep, t);
  const key = `${ep.episode.id}|${d ? d.id : 'warm-up'}|${compact}`;
  if (host._key === key) return;   // re-render only when the decision changes
  host._key = key;
  if (!d) {
    host.innerHTML = `<div class="dec"><div class="muted">t = ${fmt(t, 1)} s</div><div class="big">Warm-up</div><div class="note">No decision before ${fmt(ep.episode.warmup_s, 0)} s: the loop starts after the declared warm-up.</div></div>`;
    return;
  }
  const cls = statusClass(d.status), sel = d.selected, fu = d.funnel || {};
  const C = (c) => `<span class="cdot" style="background:${ctlColor(ep, c)}"></span>${esc(upper(c))}`;
  let h = `<div class="dec ${cls}"><div class="row" style="margin:0"><span class="muted">Decision at t = ${fmt(d.t, 1)} s · method <b class="mono">${esc(ep.episode.method)}</b></span><span>${d.mode === 'dry_run' ? '<span class="tag warn" title="First seconds of the episode: the loop runs but nothing is executed">WARM-UP · DRY-RUN</span> ' : ''}${statusTag(d.status)}</span></div>`;
  h += `<div class="note" style="margin:4px 0 8px">${esc(EXPLAIN[d.status] || d.detail || '')}</div>`;
  h += `<div class="small">At risk: ${d.at_risk?.length ? d.at_risk.map(C).join(' ') : '<span class="muted">none</span>'}</div>`;
  if (fu.raw != null) {
    h += `<div class="funnel"><div><span class="muted">candidates</span><b>${fu.raw ?? '—'}</b></div><div><span class="muted">eligible</span><b>${fu.eligible ?? '—'}</b></div><div><span class="muted">evaluated</span><b>${fu.evaluated ?? '—'}</b></div><div><span class="muted">safe</span><b class="${fu.safe ? 'green' : 'red'}">${fu.safe ?? '—'}</b></div></div>`;
  }
  if (sel) {
    const tx = d.transaction || {}, post = d.actual_post || {};
    h += `<div class="muted" style="margin-top:6px">CHOSEN ACTION</div><div class="big">${esc(sel.switch)}: ${C(sel.src)} → ${C(sel.dst)}</div>`;
    h += `<div class="kv"><span>predicted U_src / U_dst</span><b>${fmt(sel.pred_src)} / ${fmt(sel.pred_dst)}</b><span>m_U, dst upper bound</span><b>${fmt(sel.margin, 3)}, ${fmt((sel.pred_dst ?? NaN) + (sel.margin ?? NaN))}</b><span>ranking score</span><b>${fmt(sel.score, 3)}</b>`;
    if (tx.status) h += `<span>transaction</span><b>${statusTag(tx.status)} ${fmt(tx.duration_s, 2)} s</b>`;
    if (post.u_dst != null) h += `<span>observed U_src / U_dst after</span><b>${fmt(post.u_src)} / ${fmt(post.u_dst)}</b>`;
    if (tx.failure_reason) h += `<span>failure</span><b class="yellow">${esc(tx.failure_reason)}</b>`;
    h += '</div>';
  } else if (d.funnel) {
    h += '<div class="muted" style="margin-top:6px">CHOSEN ACTION</div><div class="big">NO_MIGRATION</div>';
  }
  const last = [...ep.exec].reverse().find((x) => x.t <= t && x !== d);
  if (last && !sel) {
    h += `<div class="note" style="margin-top:8px">Last executed: <a class="link" href="#" data-seek="${last.t}">t = ${fmt(last.t, 1)} s · ${esc(last.selected.switch)} ${esc(upper(last.selected.src))} → ${esc(upper(last.selected.dst))} · ${esc(last.status)}</a></div>`;
  }
  const rs = reasonList(d);
  if (rs.length && !compact) h += '<div class="muted" style="margin-top:8px">WHY CANDIDATES WERE REJECTED (count)</div><div class="rs"></div>';
  if (!compact && d.candidates?.length) {
    h += `<div class="row" style="margin-top:8px"><span class="note">${d.candidates.length} candidates evaluated at this decision.</span><button class="btn" data-goto="gate">Open in Safety Gate →</button></div>`;
  }
  h += '</div>';
  host.innerHTML = h;
  const rh = host.querySelector('.rs');
  if (rh) hbars(rh, rs.slice(0, 6));
}

let popEl = null;
export function closePop() { if (popEl) { popEl.remove(); popEl = null; } }
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closePop(); });
document.addEventListener('click', (e) => { if (popEl && !popEl.contains(e.target) && !e.target.closest('.ctl,.sw')) closePop(); });

/** Pop-over for a clicked controller or switch, with links to the pages that explain it. */
export function popover(ev, html) {
  closePop();
  popEl = document.createElement('div');
  popEl.className = 'pop';
  popEl.innerHTML = html;
  document.body.appendChild(popEl);
  const w = popEl.offsetWidth, h = popEl.offsetHeight;
  popEl.style.left = `${Math.min(window.innerWidth - w - 10, ev.clientX + 8)}px`;
  popEl.style.top = `${Math.min(window.innerHeight - h - 10, ev.clientY + 8)}px`;
  popEl.addEventListener('click', (e) => { if (e.target.closest('[data-goto],[data-seek]')) closePop(); });
}

export function controllerPop(ev, ep, cid) {
  S.sel.ctl = cid;
  const f = frameAt(ep, S.t), owned = f.owner.filter((o) => o === cid).length;
  const moves = ep.exec.filter((d) => d.selected && (d.selected.src === cid || d.selected.dst === cid));
  popover(ev, `<h4><span class="cdot" style="background:${ctlColor(ep, cid)}"></span>${upper(cid)}</h4>
    <div class="kv"><span>U at t</span><b>${fmt(f.u[cid])}</b><span>processed Packet-In</span><b>${fmt(f.pps[cid], 0)} pps</b>
    <span>safe capacity c_safe</span><b>${fmt(ep.capacity[cid], 0)} pps</b><span>switches owned</span><b>${owned}</b>
    <span>migrations in / out</span><b>${moves.filter((d) => d.selected.dst === cid).length} / ${moves.filter((d) => d.selected.src === cid).length}</b></div>
    <div class="btns"><button class="btn" data-goto="controllers">Controller charts</button><button class="btn" data-goto="forecast">Forecast</button>
    ${ep.live ? '' : '<button class="btn red" disabled title="Needs LIVE mode (Data = LIVE)">Stop / kill (LIVE)</button>'}</div>${liveOps(ep, 'c', cid)}
    ${ep.live ? '' : `<div class="note" style="margin-top:6px">Replay shows a recorded run. Killing a controller, changing the load or injecting a fault needs LIVE mode; the recorded fault runs (scenario D) show those cases.</div>`}`);
}

export function switchPop(ev, ep, sid) {
  S.sel.sw = sid;
  const j = ep.switches.indexOf(sid), f = frameAt(ep, S.t);
  const moves = ep.exec.filter((d) => d.selected?.switch === sid);
  popover(ev, `<h4>${esc(sid)}</h4><div class="kv"><span>owner</span><b>${upper(f.owner[j]) || '—'}</b><span>Packet-In</span><b>${fmt(f.swPps[j], 0)} pps</b></div>
    <div class="small" style="margin-top:6px">${moves.length ? moves.map((d) => `<a class="link" href="#" data-seek="${d.t}">t=${fmt(d.t, 0)} s ${upper(d.selected.src)}→${upper(d.selected.dst)} ${d.status}</a>`).join('<br>') : '<span class="muted">Never migrated in this episode.</span>'}</div>
    <div class="btns"><button class="btn" data-goto="switches">Switch table</button></div>${liveOps(ep, 'sw', sid)}`);
}

document.addEventListener('click', (e) => {
  const a = e.target.closest('[data-seek]');
  if (a) { e.preventDefault(); seek(Number(a.dataset.seek)); }
});
