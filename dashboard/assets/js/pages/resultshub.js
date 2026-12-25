// Comparison & Results (presentation view): the three result pages behind one tab, unchanged.
//  * Method comparison: Full against baselines and ablations (one episode, or the campaign over all seeds)
//  * Results by research question (RQ1-RQ5, Chapter 5)
//  * Model performance (forecast and outcome models on the test split)
import { $ } from '../util.js';
import { compare } from './compare.js';
import { evalv1 } from './evalv1.js';
import { models } from './models.js';

const SUB = [['compare', 'Method comparison', compare], ['rq', 'Results by research question', evalv1], ['models', 'Model performance', models]];

export const resultsHub = {
  id: 'resultshub', title: 'Comparison & Results', sub: 'Full against baselines and ablations (4C40S and 2C20S), the answer to each research question, and the frozen models',
  async mount(root) {
    this.tab = this.tab || 'compare';
    root.innerHTML = `<div class="card tight" style="margin-bottom:12px"><div class="inline"><span class="title">Show</span><div class="toggle" id="rh-t">${SUB.map(([k, l]) => `<button data-k="${k}" class="${this.tab === k ? 'on' : ''}">${l}</button>`).join('')}</div></div></div><div id="rh-b"></div>`;
    $('rh-t').onclick = (e) => { const b = e.target.closest('[data-k]'); if (b) { this.tab = b.dataset.k; this.mount(root); } };
    const [, , page] = SUB.find(([k]) => k === this.tab);
    await page.mount($('rh-b'));
  },
};
