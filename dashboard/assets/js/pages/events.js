// Events of the episode (migrations, risk, validity changes, faults); click one to seek.
import { S, seek } from '../store.js';
import { $, esc, fmt } from '../util.js';

const LEVEL = { committed: 'ok', restored: 'warn', failed: 'bad', fault_start: 'bad', fault_end: 'warn', fault_action: 'bad', invalid: 'bad', valid: 'ok', risk: 'warn', warmup_end: '' };

export const events = {
  id: 'events', title: 'Events', sub: 'What happened in the episode, in time order; click an event to jump to it',
  mount(root) {
    const ep = S.ep, kinds = [...new Set(ep.events.map((e) => e.kind))];
    this.filter = this.filter && kinds.includes(this.filter) ? this.filter : '';
    root.innerHTML = `<div class="card"><div class="head"><span class="title">Episode events</span><div class="toggle" id="ev-f"><button data-k="" class="${this.filter ? '' : 'on'}">all (${ep.events.length})</button>${kinds.map((k) => `<button data-k="${k}" class="${this.filter === k ? 'on' : ''}">${k} (${ep.events.filter((e) => e.kind === k).length})</button>`).join('')}</div></div>
      <div style="max-height:680px;overflow:auto"><table><thead><tr><th>t (s)</th><th>kind</th><th>detail</th></tr></thead><tbody id="ev-body"></tbody></table></div></div>
      <div class="card section"><div class="head"><span class="title">Fault check of the run</span><span class="muted">expected behaviour per fault (src/experiments/final_evaluation/faults.py)</span></div><pre class="code">${esc(JSON.stringify(ep.faults?.check ?? 'not a fault episode', null, 1))}</pre></div>`;
    $('ev-f').addEventListener('click', (e) => { const b = e.target.closest('[data-k]'); if (b) { this.filter = b.dataset.k; this.mount(root); } });
    $('ev-body').innerHTML = ep.events.filter((e) => !this.filter || e.kind === this.filter)
      .map((e) => `<tr class="click" data-seek="${e.t ?? 0}"><td>${fmt(e.t, 1)}</td><td><span class="tag ${LEVEL[e.kind] ?? ''}">${esc(e.kind)}</span></td><td>${esc(e.text)}</td></tr>`).join('');
    this.update(S.t);
  },
  update(t) {
    let cur = null;
    document.querySelectorAll('#ev-body tr').forEach((r) => { r.classList.remove('cur'); if (Number(r.dataset.seek) <= t) cur = r; });
    if (cur) cur.classList.add('cur');
  },
};
