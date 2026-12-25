// Settings: data source, display, playback. Stored in this browser only.
import { DEFAULTS, S, emit, saveSettings } from '../store.js';
import { $, esc } from '../util.js';

export const settings = {
  id: 'settings', title: 'Settings', sub: 'Data source, display and playback (kept in this browser)',
  mount(root) {
    const s = S.set;
    root.innerHTML = `<div class="grid g2"><div class="card"><div class="head"><span class="title">Data</span></div><div class="form-grid">
      <div class="field"><label>Mode</label><select id="st-mode"><option value="replay">REPLAY (recorded episodes)</option><option value="live" ${s.mode === 'live' ? 'selected' : ''}>LIVE (orchestrator)</option></select></div>
      <div class="field"><label>Live API base</label><input id="st-live" value="${esc(s.liveBase || '')}" placeholder="empty = same origin"><small>empty when the page and the orchestrator share one origin</small></div>
      <div class="field" style="grid-column:1/-1"><label>Replay index (index.json)</label><input id="st-src" value="${esc(s.source)}" list="st-srcs"><datalist id="st-srcs">${s.sources.map((x) => `<option value="${esc(x)}">`).join('')}</datalist>
      <small>Relative to dashboard/app.html. Made by scripts/analysis/export_episodes.py; the full sets are downloaded from the VM into data/replay/.</small></div>
      <div class="field"><label>Results folder</label><input id="st-res" value="${esc(s.results)}"></div>
      <div class="field"><label>Models folder</label><input id="st-mod" value="${esc(s.models)}"></div>
      <div class="field"><label>Forecast model version</label><input id="st-fm" value="${esc(s.forecastModel)}"></div>
      <div class="field"><label>Outcome model version</label><input id="st-om" value="${esc(s.outcomeModel)}"></div></div></div>
      <div class="card"><div class="head"><span class="title">Display and playback</span></div><div class="form-grid">
      <div class="field"><label>View</label><select id="st-simple"><option value="yes">presentation (5 tabs: Live Story, What-if, Demo Scenarios, Comparison & Results, Live control; 16 defense scenarios; component tabs one click away)</option><option value="no" ${s.simple === false ? 'selected' : ''}>full (all 19 tabs and options)</option></select></div><div class="field"><label>Side menu (tab bar)</label><select id="st-nav"><option value="show">shown</option><option value="hide" ${s.hideNav ? 'selected' : ''}>hidden (toggle with ☰ or the "m" key)</option></select></div>
      <div class="field"><label>Default playback speed</label><select id="st-sp">${[1, 2, 5, 10, 20].map((v) => `<option ${v === s.speed ? 'selected' : ''}>${v}</option>`).join('')}</select><small>seconds of the run per real second</small></div>
      <div class="field"><label>Warning level of U</label><input id="st-w" type="number" min="0.3" max="1" step="0.05" value="${s.warnU}"><small>display only; overload is U ≥ 1</small></div>
      <div class="field"><label>Highlight a migration for (s)</label><input id="st-g" type="number" min="1" max="60" value="${s.migrationGlowS}"></div>
      <div class="field"><label>Override button (LIVE)</label><select id="st-ov"><option value="no">hidden (demo)</option><option value="yes" ${s.showOverride ? 'selected' : ''}>shown (experiments only)</option></select><small>migration without the Safety Gate; the VM refuses it anyway when serve_live runs with NDT_DEMO_NO_OVERRIDE=1</small></div></div>
      <div class="inline" style="margin-top:14px"><button class="btn primary" id="st-save">Save and reload data</button><button class="btn" id="st-reset">Defaults</button><span class="note" id="st-msg"></span></div></div></div>
      <div class="card section"><div class="head"><span class="title">Keyboard</span></div><div class="note">Space play/pause · ← → one second · Shift+← → previous/next executed migration · m show/hide the side menu · Esc close a pop-over</div></div>
      <div class="card section"><div class="head"><span class="title">Modes</span></div><div class="note">REPLAY (this page) plays recorded episodes and needs no VM. LIVE mode (reading the orchestrator every second and the demo controls: start a scenario, change the load, stop or kill a controller, inject a fault) is the next step and needs new orchestrator APIs and a demo agent on the VM; until then the LIVE view is dashboard/index.html.</div></div>`;
    $('st-save').onclick = () => {
      const w = Number($('st-w').value), g = Number($('st-g').value);
      if (!(w >= 0.3 && w <= 1) || !(g >= 1 && g <= 60)) { $('st-msg').textContent = 'Warning level must be in [0.3, 1], highlight in [1, 60] s.'; return; }
      Object.assign(s, { mode: $('st-mode').value, liveBase: $('st-live').value.trim(), source: $('st-src').value.trim(), results: $('st-res').value.trim(), models: $('st-mod').value.trim(), forecastModel: $('st-fm').value.trim(), outcomeModel: $('st-om').value.trim(), hideNav: $('st-nav').value === 'hide', speed: Number($('st-sp').value), warnU: w, migrationGlowS: g, showOverride: $('st-ov').value === 'yes', simple: $('st-simple').value === 'yes' });
      if (!s.sources.includes(s.source)) s.sources.push(s.source);
      saveSettings();
      emit('source');
    };
    $('st-reset').onclick = () => { S.set = { ...DEFAULTS }; saveSettings(); emit('source'); };
  },
  update() {},
};
