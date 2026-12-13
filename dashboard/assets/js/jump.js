// Jump bar under the time line: Next Risk / Migration / Rollback / Invalid Snapshot / OOD Event / NO_MIGRATION, from recorded data only.
import { S, seek } from './store.js';
import { $ } from './util.js';
const KINDS = [['risk', 'Next Risk'], ['migration', 'Next Migration'], ['rollback', 'Next Rollback'], ['invalid', 'Next Invalid Snapshot'], ['ood', 'Next OOD Event'], ['nomig', 'Next NO_MIGRATION']];
const col = (a, g = 2) => { const o = []; a.sort((x, y) => x - y).forEach((t) => { if (!o.length || t - o[o.length - 1] > g) o.push(t); }); return o; };
export function jumpTimes(ep, k) {
  const ev = (kind) => (ep.events || []).filter((e) => e.kind === kind && e.t != null && e.t >= 0).map((e) => e.t), D = ep.decisions || [];
  if (k === 'risk') return col(ev('risk'));
  if (k === 'invalid') return col(ev('invalid'));
  if (k === 'migration') return col(D.filter((d) => d.status === 'COMMITTED' && d.mode !== 'DRY_RUN').map((d) => d.t));
  if (k === 'rollback') {
    const a = [...ev('restored'), ...D.filter((d) => d.status === 'RESTORED').map((d) => d.t)], f = ep.faults;
    if (f?.check?.migration_status === 'RESTORED') (f.events || []).filter((e) => e.action === 'migrate' && e.t != null).forEach((e) => a.push(e.t));
    return col(a);
  }
  if (k === 'ood') { const F = ep.forecast, o = []; (ep.controllers || []).forEach((c) => (F?.ood?.[c] || []).forEach((v, i, r) => { if (v && !r[i - 1]) o.push(F.t[i]); })); return col(o); }
  if (k === 'nomig') return col(D.filter((d) => d.status === 'NO_SAFE_ACTION' || d.status === 'NO_BENEFICIAL_ACTION').map((d) => d.t), 3);
  return [];
}
export function jumpBar() {
  const ep = S.ep; if (!ep) return;
  let bar = $('jumpbar');
  if (!bar) { document.querySelector('.tlegend').insertAdjacentHTML('afterend', '<div id="jumpbar" class="inline" style="gap:6px;flex-wrap:wrap;margin:6px 0"></div>'); bar = $('jumpbar'); bar.onclick = go; }
  bar.innerHTML = KINDS.map(([k, l]) => { const n = jumpTimes(ep, k).length; return `<button class="btn" data-jk="${k}" ${n ? '' : 'disabled'} title="${n ? 'Shift+click = previous' : 'none recorded in this episode'}">${l} <small>(${n})</small></button>`; }).join('') + '<span class="muted" id="jumpmsg"></span>';
}
function go(e) {
  const b = e.target.closest('[data-jk]'); if (!b || !S.ep) return;
  const a = jumpTimes(S.ep, b.dataset.jk), prev = e.shiftKey, m = $('jumpmsg');
  const t = prev ? [...a].reverse().find((x) => x < S.t - 0.05) : a.find((x) => x > S.t + 0.05), wrap = t == null;
  const to = wrap ? (prev ? a[a.length - 1] : a[0]) : t;
  if (to == null) return;
  seek(to); if (m) m.textContent = `${b.dataset.jk} at t = ${to.toFixed(1)} s${wrap ? ' (wrapped, no more in that direction)' : ''}`;
}
