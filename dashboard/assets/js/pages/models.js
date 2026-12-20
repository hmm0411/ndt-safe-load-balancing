// Models: which forecast and outcome models run, how they were chosen, how good they are.
// Read from the frozen artifacts in data/models (the files the orchestrator loads).
import { S } from '../store.js';
import { barChart, hbars } from '../chart.js';
import { $, esc, fmt, getJSON } from '../util.js';

const MODEL_COL = { linear_regression: '#7d8fa3', random_forest: 'var(--green)', xgboost: 'var(--cyan)', moving_average_w3: '#b6c4d3' };
const NAME = { linear_regression: 'Linear regression', random_forest: 'Random forest', xgboost: 'XGBoost', moving_average_w3: 'Moving average (3)', persistence: 'Persistence', analytical: 'Analytical', direct_rf: 'Direct RF', hybrid_rf: 'Hybrid RF' };

export const models = {
  id: 'models', title: 'Models', sub: 'Frozen models: chosen once on the validation split, never switched at run time',
  async mount(root) {
    // B6: the models of the topology of the open episode (2C20S: forecast-models-v3 + post-migration-v1), or the one picked here
    const auto = S.ep?.controllers?.length === 2 ? '2C20S' : '4C40S', topo = this.topo || auto;
    const fm = topo === '2C20S' ? 'forecast-models-v3' : S.set.forecastModel, om = topo === '2C20S' ? 'post-migration-v1' : S.set.outcomeModel;
    const fdir = `${S.set.models}forecasting/${fm}/`, odir = `${S.set.models}outcome/${om}/`;
    root.innerHTML = `<div class="card tight"><div class="inline"><span class="title">Topology</span><div class="toggle" id="md-topo">${['4C40S', '2C20S'].map((k) => `<button data-k="${k}" class="${k === topo ? 'on' : ''}">${k}${k === auto && S.ep ? ' · open episode' : ''}</button>`).join('')}</div><span class="muted">forecast ${esc(fm)} · outcome ${esc(om)}</span></div></div>
      <div class="alert ok">The models are fixed. Each was selected once on the validation split (test and hot-switch never used for selection) and is loaded as a frozen file. At run time the only switch is the OOD gate: when a feature leaves its training range the forecast falls back to persistence.</div>
      <div class="card"><div class="head"><span class="title">Forecast ${esc(fm)}: RMSE relative to persistence, per workload (test; hot-switch = unseen)</span><span class="muted">&lt; 1 = better than U(t+h) ≈ U(t)</span></div><div class="legend" id="md-leg"></div><div class="chart xl" id="md-skill"></div>
      <div class="note">Hot-switch is out of distribution for every model: the tree models are worse than persistence there (ratio &gt; 1), which is why the runtime has the OOD fallback.</div></div>
      <div class="grid g2 section"><div class="card"><div class="head"><span class="title">Selection on validation</span><span class="muted" id="md-w"></span></div><div id="md-sel"></div></div>
      <div class="card"><div class="head"><span class="title">XGBoost feature importance (top 12)</span></div><div id="md-fi"></div></div></div>
      <div class="grid g2 section"><div class="card"><div class="head"><span class="title">Forecast error margin m_f</span></div><div id="md-mf"></div></div>
      <div class="card"><div class="head"><span class="title">Post-migration outcome model ${esc(om)} (test, U_dst after)</span></div><div id="md-out"></div></div></div>`;
    $('md-topo').onclick = (e) => { const b = e.target.closest('[data-k]'); if (b) { this.topo = b.dataset.k === auto ? null : b.dataset.k; this.mount(root); } };
    const fail = (id) => (e) => { $(id).innerHTML = `<div class="empty">Cannot read ${esc(e.message)}</div>`; };
    getJSON(fdir + 'skill_vs_persistence.json').then((sk) => {
      const cats = [...Object.keys(sk.test), ...Object.keys(sk.unseen)];
      const ms = Object.keys(sk.test[cats[0]]);
      const groups = ms.map((m) => ({ name: NAME[m] || m, color: MODEL_COL[m] || '#9aabbd', values: cats.map((w) => (sk.test[w] || sk.unseen[w])[m]) }));
      $('md-leg').innerHTML = groups.map((g) => `<span class="lg"><i style="background:${g.color}"></i>${esc(g.name)}</span>`).join('');
      barChart($('md-skill'), { cats: cats.map((c) => (sk.unseen[c] ? `${c} (unseen)` : c)), groups, refs: [{ y: 1 }], fmtY: (v) => fmt(v, 2), yLabel: 'RMSE / RMSE persistence' });
    }).catch(fail('md-skill'));
    getJSON(fdir + 'model_selection.json').then((s) => {
      $('md-w').textContent = `score = ${Object.entries(s.weights).map(([k, v]) => `${v}·${k}`).join(' + ')} (lower is better)`;
      $('md-sel').innerHTML = `<table><thead><tr><th>model</th><th class="num">RMSE</th><th class="num">ratio vs persistence</th><th class="num">P95 |e|</th><th class="num">inference p95 (ms)</th><th class="num">score</th></tr></thead><tbody>${s.models.map((m) => `<tr class="${m.model === s.selected ? 'cur' : ''}"><td>${esc(NAME[m.model] || m.model)}${m.model === s.selected ? ' <span class="tag ok">deployed</span>' : ''}</td><td class="num">${fmt(m.rmse, 4)}</td><td class="num">${fmt(m.rmse_ratio_vs_persistence, 3)}</td><td class="num">${fmt(m.p95_absolute_error, 3)}</td><td class="num">${fmt(m.inference_p95_ms, 2)}</td><td class="num">${fmt(m.selection_score, 3)}</td></tr>`).join('')}</tbody></table>
        <div class="note" style="margin-top:6px">${s.tree_near_tie ? `Random forest and XGBoost are a near tie (gap ${fmt(s.tree_gap, 4)} < tolerance ${s.tie_tolerance}); the score, which also weighs latency, ranks ${esc(NAME[s.ranking[0]] || s.ranking[0])} first. No claim that one is better without a significance test.` : ''}</div>`;
    }).catch(fail('md-sel'));
    getJSON(fdir + 'feature_importance.json').then((fi) => {
      const items = Object.entries(fi.xgboost).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k, v]) => ({ label: k, value: v }));
      hbars($('md-fi'), items, (v) => fmt(v, 3));
    }).catch(fail('md-fi'));
    getJSON(fdir + 'error_margin.json').then((m) => {
      $('md-mf').innerHTML = `<div class="kv"><span>method</span><b>${esc(m.method)} (α = ${m.alpha}, n = ${m.n_validation})</b><span>global m_f</span><b>${fmt(m.global, 4)}</b><span>one-sided q95</span><b>${fmt(m.one_sided_q95, 4)}</b></div>
        <table style="margin-top:8px"><thead><tr>${Object.keys(m.controllers).map((c) => `<th class="num">${c.toUpperCase()}</th>`).join('')}</tr></thead><tbody><tr>${Object.values(m.controllers).map((v) => `<td class="num">${fmt(v, 4)}</td>`).join('')}</tr></tbody></table>
        <div class="note" style="margin-top:6px">Split conformal on validation: the ⌈(n+1)(1−α)⌉-th smallest |error|. Coverage measured on test and hot-switch is on the Results page (G) and in results/coverage.</div>`;
    }).catch(fail('md-mf'));
    Promise.all([getJSON(odir + 'test_metrics.json'), getJSON(odir + 'uncertainty_margin.json')]).then(([t, u]) => {
      $('md-out').innerHTML = `<table><thead><tr><th>model</th><th class="num">RMSE</th><th class="num">MAE</th><th class="num">P95 |e|</th><th class="num">m_U</th><th class="num">m_R (ms)</th></tr></thead><tbody>${Object.entries(t.metrics).map(([m, v]) => `<tr class="${m === u.deployed_model ? 'cur' : ''}"><td>${esc(NAME[m] || m)}${m === u.deployed_model ? ' <span class="tag ok">deployed</span>' : ''}</td><td class="num">${fmt(v.u_dst_post?.rmse, 3)}</td><td class="num">${fmt(v.u_dst_post?.mae, 3)}</td><td class="num">${fmt(v.u_dst_post?.p95_abs_error, 3)}</td><td class="num">${fmt(u.by_model[m]?.m_U?.value, 3)}</td><td class="num">${fmt(u.by_model[m]?.m_R?.value, 3)}</td></tr>`).join('')}</tbody></table>
        <div class="note" style="margin-top:6px">n = ${t.n} test migrations. m_U, m_R: one-sided split conformal on validation (level ${u.level}); the Safety Gate adds them to the predicted destination load and response time.</div>`;
    }).catch(fail('md-out'));
  },
  update() {},
};
