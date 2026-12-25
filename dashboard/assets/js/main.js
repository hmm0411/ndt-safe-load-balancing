// Shell: side menu, header, episode picker, replay time line, page routing, keyboard.
import { S, emit, on, loadIndex, loadEpisode, play, seek, saveSettings, frameAt, recentExec } from './store.js';
import { $, esc, fmt } from './util.js';
import { closePop } from './pages/common.js';
import { overviewV2 as overview } from './pages/overviewv2.js';
import { controllers, switches } from './pages/network.js';
import { inspector } from './pages/inspector.js';
import { forecastV2 as forecast } from './pages/forecastv2.js';
import { calibV2 as calibration } from './pages/calibv2.js';
import { txInspector as execution } from './pages/txinspector.js';
import { gateV2 as gate } from './pages/gatev2.js';
import { events } from './pages/events.js';
import { jumpBar, jumpTimes } from './jump.js';
import './tidy.js';
import './fit.js';
import { demo } from './pages/demo.js';
import { results } from './pages/results.js';
import { models } from './pages/models.js';
import { settings } from './pages/settings.js';
import { controlV2 as control } from './pages/controlv2.js';
import { evalv1 } from './pages/evalv1.js';
import { compare } from './pages/compare.js';
import { startLive, stopLive } from './live.js';
import { health } from './pages/health.js';
import { whatif } from './pages/whatif.js';
import { story } from './pages/story.js';
import { resultsHub } from './pages/resultshub.js';
import { twinWhy } from './twinwhy.js';
import { initTools } from './tools.js';
import './polish.js';
import './trace.js';

// Groups and names follow the change list (sec. 1). Pages that do not exist yet are added when they are built.
const NAV = [
  ['Monitoring', [[story, '◉'], [overview, '◈'], [controllers, '▤'], [switches, '⌘'], [inspector, '◇']]],
  ['Intelligence', [[forecast, '⌁'], [gate, '✦', 'Decision & Safety Gate'], [whatif, '⚗']]],
  ['Execution', [[execution, '↗', 'Migration Execution'], [calibration, '⟳', 'Feedback & Calibration'], [events, '≡', 'Event Timeline']]],
  ['Experiments', [[control, '⏻', 'Experiment Control'], [compare, '⇄'], [evalv1, '▥'], [results, '▤', 'Campaign Files'], [models, '▦', 'Model Performance'], [demo, '▶', 'Demo Scenarios']]],
  ['System', [[health, '♥'], [settings, '⚙']]],
];
const LABEL = Object.fromEntries(NAV.flatMap(([, ps]) => ps.map(([p, , lb]) => [p.id, lb || p.title])));
const PAGES = Object.fromEntries(NAV.flatMap(([, ps]) => ps.map(([p]) => [p.id, p])));
PAGES[resultsHub.id] = resultsHub; LABEL[resultsHub.id] = resultsHub.title;
const NEEDS_EPISODE = new Set(['story', 'health', 'whatif', 'overview', 'controllers', 'switches', 'twin', 'forecast', 'gate', 'execution', 'calibration', 'events']);
const qs = new URLSearchParams(location.search);
let page = PAGES[location.hash.slice(1)] || (S.set.simple !== false ? story : overview);

// Presentation view (S.set.simple, default on): five tabs carry the demo; the component tabs stay one click away
// (Component details, and every stage of Live Story links to its tab). Nothing is removed: "Show all" gives the full menu.
const PRES = [[story, '◉', 'Live Story'], [whatif, '⚗', 'What-if Sandbox'], [demo, '▶', 'Demo Scenarios'], [resultsHub, '⇄', 'Comparison & Results'], [control, '⏻', 'Live control']];
const DETAIL = [[inspector, '◇', 'Twin & Hard Gate'], [forecast, '⌁', 'Forecast & Risk'], [gate, '✦', 'Decision & Safety Gate'], [execution, '↗', 'Migration Execution'],
  [calibration, '⟳', 'Feedback & Calibration'], [events, '≡', 'Event Timeline'], [overview, '◈', 'Full Overview'], [controllers, '▤', 'Controllers']];
const btn = ([p, ico, lb]) => `<button data-page="${p.id}"><span class="ico">${ico}</span><span class="lbl">${esc(lb || p.title)}</span></button>`;
function renderNav() {
  const simple = S.set.simple !== false;
  if (simple) {
    PRES.forEach(([p, , lb]) => { LABEL[p.id] = lb; });
    const open = !!S.set.detailsOpen || DETAIL.some(([p]) => p.id === page.id);
    $('nav').innerHTML = `<div class="group">Presentation</div>${PRES.map(btn).join('')}`
      + `<div class="group" style="margin-top:10px"><a href="#" id="navDet" style="color:var(--muted)">${open ? '▾' : '▸'} Component details (${DETAIL.length})</a></div>${open ? DETAIL.map(btn).join('') : ''}`
      + '<div class="group" style="margin-top:10px"><a href="#" id="navSimple" style="color:var(--muted);text-transform:none;letter-spacing:0">Show all tabs (research view)</a></div>';
    $('navDet').onclick = (e) => { e.preventDefault(); S.set.detailsOpen = !open; saveSettings(); renderNav(); };
  } else {
    LABEL.control = 'Experiment Control';
    $('nav').innerHTML = NAV.map(([g, ps]) => `<div class="group">${g}</div>${ps.map(btn).join('')}`).join('')
      + '<div class="group" style="margin-top:10px"><a href="#" id="navSimple" style="color:var(--muted);text-transform:none;letter-spacing:0">Presentation view (5 tabs)</a></div>';
  }
  $('navSimple').onclick = (e) => { e.preventDefault(); S.set.simple = !simple; saveSettings(); renderNav(); mount(); };
  document.querySelectorAll('#nav button').forEach((b) => b.classList.toggle('active', b.dataset.page === page.id));
}
renderNav();
$('nav').addEventListener('click', (e) => { const b = e.target.closest('[data-page]'); if (b) go(b.dataset.page); });
document.addEventListener('click', (e) => { const g = e.target.closest('[data-goto]'); if (g) { e.preventDefault(); go(g.dataset.goto); } });
$('navToggle').onclick = () => { S.set.hideNav = !S.set.hideNav; saveSettings(); applyNav(); };
function applyNav() {
  document.body.classList.toggle('nav-hidden', !!S.set.hideNav);
  let b = $('navEdge');
  if (!b) {
    b = document.createElement('button'); b.id = 'navEdge'; b.className = 'navedge';
    b.onclick = () => $('navToggle').click(); document.body.appendChild(b);
  }
  b.textContent = S.set.hideNav ? '›' : '‹';
  b.title = S.set.hideNav ? 'Show the side menu (m)' : 'Hide the side menu to focus on the page (m)';
}

function go(id) {
  page = PAGES[id] || overview;
  try { history.replaceState(null, '', `${location.search}#${page.id}`); } catch (_) { /* file:// */ }
  mount();
}

// Tabs whose content follows the replay clock. On every other tab the play controls, the time line,
// its legend and the jump bar are hidden: moving the clock there changes nothing and would mislead.
const TIMED = new Set(['story', 'overview', 'controllers', 'switches', 'twin', 'forecast', 'gate', 'execution', 'calibration', 'events']);
if (!document.getElementById('notime-css')) {
  const s = document.createElement('style'); s.id = 'notime-css';
  s.textContent = 'body.no-time #btnBack,body.no-time #btnPlay,body.no-time #btnFwd,body.no-time label[for=speed],body.no-time #speed,'
    + 'body.no-time #tclock,body.no-time .tbar-row+.tbar-row,body.no-time .tlegend,body.no-time #jumpbar{display:none!important}';
  document.head.appendChild(s);
}

const NO_DEC = new Set(['execution', 'calibration', 'events']);  // gate has its own LIVE view (gatelive.js)
const DEC_TABS = new Set(['story', 'execution', 'calibration', 'events', 'gate', 'overview', 'forecast', 'twin']);
// LIVE: decision records come from /ctl/decisions (A4). The note says where they come from and what is missing.
function liveNote(root) {
  if (S.set.mode !== 'live' || !DEC_TABS.has(page.id) || root.querySelector('.live-note')) return;
  const d = S.live?.dec || {}, n = S.ep?.decisions?.length || 0;
  let msg = '';
  if (d.state === 'token') msg = 'Decision records need the control token: enter it once on the Experiment Control page (cat ~/.ndt-live-token).';
  else if (d.state === 'old') msg = 'The control service on the VM is an older version without decision records: restart serve_live.py (it reads ctl.py only when it starts).';
  else if (d.state === 'error') msg = `Decision records are not reachable right now (${esc(d.error || '')}); ${n ? `the ${n} already read stay on screen` : 'nothing read yet'}. The poller keeps trying every 2 s.`;
  else if (d.state === 'ended') msg = `The episode has ended: the ${n} decisions read stay on screen. Export it and open Data = Replay LIVE runs for the complete record.`;
  else if (!n && NO_DEC.has(page.id)) msg = 'No decision record of this episode yet. Records are read from the running episode every 2 s.';
  if (msg) root.insertAdjacentHTML('afterbegin', `<div class="alert live-note">${msg}</div>`);
}

function mount() {
  closePop();
  renderNav();
  document.body.classList.toggle('no-time', !TIMED.has(page.id));
  $('pageTitle').textContent = LABEL[page.id] || page.title;
  $('pageSub').textContent = page.sub;
  const root = $('page');
  if (NEEDS_EPISODE.has(page.id) && !S.ep && S.set.mode === 'live') {
    root.innerHTML = `<div class="empty">Waiting for the orchestrator${S.live?.error ? `<br><b class="red">${esc(S.live.error)}</b>` : ''}<br><span class="mono">${esc(S.live?.base || location.origin)}/api/v1/twin/state</span></div>`;
    return;
  }
  if (NEEDS_EPISODE.has(page.id) && !S.ep) {
    root.innerHTML = `<div class="empty">${S.error ? `<b class="red">${esc(S.error)}</b><br>` : ''}No episode loaded. Pick one in the bar above.<br><br>The replay files come from the VM: <span class="mono">scripts/analysis/export_episodes.py</span> → <span class="mono">data/replay/replay_4c/</span>.<br>Serve the repo root: <span class="mono">python3 -m http.server 8080</span>, then open <span class="mono">http://localhost:8080/dashboard/app.html</span>. The data path can be changed in Settings.</div>`;
    return;
  }
  twinBanner();
  Promise.resolve(page.mount(root)).then(() => liveNote(root)).catch((e) => { root.innerHTML = `<div class="empty red">${esc(e.stack || e)}</div>`; });
}

// ---- episode picker (cascading: scenario → workload → method → seed) ----
const PICK = ['scenario', 'workload', 'method', 'seed'];
// Six old 4C20S pilots in replay_live use a topology that is not part of the evaluation: hidden from the picker, not deleted.
const HIDDEN = new Set(['pilot-full-stable-s9901', 'pilot-full-stable-s9902', 'pilot-full-stable-s9903', 'pilot-full-stable-s9910', 'pilot-static-stable-s9811', 'pilot-static-stable-s9812']);
function fillPicker(want = {}) {
  const eps = (S.index?.episodes || []).filter((e) => !HIDDEN.has(e.id));
  let pool = eps;
  PICK.forEach((k) => {
    const vals = [...new Set(pool.map((e) => e[k]))].sort((a, b) => (k === 'seed' ? a - b : String(a).localeCompare(String(b))));
    const sel = $(`pk-${k}`), cur = want[k] ?? sel.value;
    sel.innerHTML = vals.map((v) => `<option value="${esc(v)}">${esc(v)}</option>`).join('');
    sel.value = vals.map(String).includes(String(cur)) ? cur : String(vals[0] ?? '');
    pool = pool.filter((e) => String(e[k]) === sel.value);
  });
  return pool[0] || null;
}
PICK.forEach((k) => $(`pk-${k}`).addEventListener('change', () => openEntry(fillPicker())));

let pendingJump = qs.get('jump');
async function openEntry(entry, t = null) {
  if (!entry) return;
  play(false);
  $('tclock').textContent = 'loading…';
  try {
    S.ep = await loadEpisode(entry);
    S.cmp = null; S.sel = { ctl: null, sw: null, decision: null }; S.error = null;
    S.set.lastEp = entry.id; saveSettings();
    S.t = t ?? (pendingJump ? (jumpTimes(S.ep, pendingJump)[0] ?? 0) : Math.min(S.ep.duration, S.ep.episode.warmup_s || 0)); pendingJump = null;
    buildTrack();
  } catch (e) { S.error = String(e.message || e); S.ep = null; }
  header();
  mount();
}

async function loadSource() {
  S.ep = null; S.cmp = null; S.error = null;
  applyNav();
  stopLive();
  if (S.set.mode === 'live') { S.index = { episodes: [] }; startLive(qs.get('live') ?? S.set.liveBase ?? ''); header(); mount(); return; }
  try {
    await loadIndex(qs.get('data') || S.set.source);
    const want = S.index.episodes.find((e) => e.id === (qs.get('ep') || S.set.lastEp)) || S.index.episodes[0];
    await openEntry(fillPicker(want || {}), qs.get('t') != null ? Number(qs.get('t')) : null);
  } catch (e) {
    S.error = `Cannot read ${qs.get('data') || S.set.source}: ${e.message || e}`;
    header(); mount();
  }
}

// ---- time line ----
const KIND_LOW = new Set(['risk', 'invalid', 'valid', 'warmup_end']);
function buildTrack() {
  const ep = S.ep, T = ep.duration || 1, pc = (x) => `${(100 * Math.max(0, Math.min(T, x))) / T}%`;
  let h = `<div class="rail"></div><div class="warm" style="left:0;width:${pc(ep.episode.warmup_s || 0)}"></div>`;
  if (ep.fault) h += `<div class="band" style="left:${pc(ep.fault.x0)};width:calc(${pc(ep.fault.x1)} - ${pc(ep.fault.x0)})" title="fault ${esc(ep.fault.name)}"></div>`;
  h += '<div class="fill" id="tfill"></div>';
  ep.events.forEach((e) => { if (e.t != null && e.kind !== 'warmup_end' && e.kind !== 'valid') h += `<span class="mk ${e.kind} ${KIND_LOW.has(e.kind) ? 'low' : ''}" style="left:${pc(e.t)}" title="${fmt(e.t, 1)} s · ${esc(e.text)}"></span>`; });
  h += '<div class="head" id="thead"></div>';
  $('track').innerHTML = h;
  jumpBar();
}
function trackSeek(ev) {
  if (!S.ep) return;
  const mk = ev.target.closest('.mk');
  const r = $('track').getBoundingClientRect();
  seek(mk ? Number(mk.style.left.replace('%', '')) / 100 * S.ep.duration : ((ev.clientX - r.left) / r.width) * S.ep.duration);
}
let dragging = false;
$('track').addEventListener('pointerdown', (e) => { dragging = true; $('track').setPointerCapture(e.pointerId); trackSeek(e); });
$('track').addEventListener('pointermove', (e) => { if (dragging) trackSeek(e); });
$('track').addEventListener('pointerup', () => { dragging = false; });

const nextExec = (dir) => {
  const ex = S.ep?.exec || [];
  const d = dir > 0 ? ex.find((x) => x.t > S.t + 0.01) : [...ex].reverse().find((x) => x.t < S.t - 0.01);
  if (d) seek(d.t);
};
$('btnPlay').onclick = () => play();
$('btnBack').onclick = () => nextExec(-1);
$('btnFwd').onclick = () => nextExec(1);
$('speed').value = String(S.set.speed);
$('speed').onchange = () => { S.set.speed = Number($('speed').value); saveSettings(); };

document.addEventListener('keydown', (e) => {
  if (e.target.closest('input,select,textarea')) return;
  if (e.key === ' ') { e.preventDefault(); play(); } else if (e.key === 'ArrowRight') { e.shiftKey ? nextExec(1) : seek(S.t + 1); } else if (e.key === 'ArrowLeft') { e.shiftKey ? nextExec(-1) : seek(S.t - 1); } else if (e.key === 'm') { $('navToggle').click(); }
});

const SRC = [['../data/replay/replay_4c_full/index.json', 'Replay 4C'],
  ['../data/replay/replay_2c/index.json', 'Replay 2C'], ['../data/replay/replay_live/index.json', 'Replay LIVE runs']];
function syncSource() {
  const live = S.set.mode === 'live', sel = $('pk-src');
  if (!sel.options.length) {
    sel.innerHTML = SRC.map(([v, l]) => `<option value="${esc(v)}">${l}</option>`).join('')
      + '<option value="live">LIVE (running system)</option>';
    sel.onchange = () => {
      if (sel.value === 'live') S.set.mode = 'live';
      else { S.set.mode = 'replay'; S.set.source = sel.value; }
      saveSettings(); emit('source');
    };
  }
  if (!live && ![...sel.options].some((o) => o.value === S.set.source)) sel.add(new Option(S.set.source, S.set.source));
  sel.value = live ? 'live' : S.set.source;
  const rep = '.tbar-row:first-child > :not(.pk-src):not(.spacer):not(.tclock), .tbar-row + .tbar-row, .tlegend';
  document.querySelectorAll(rep).forEach((e) => { e.style.display = live ? 'none' : ''; });
  document.querySelector('.sidebottom .txt').textContent = live ? 'LIVE: real system, read-only API' : 'Replay of recorded episodes';
}

function header() {
  const ep = S.ep;
  $('modePill').textContent = S.set.mode === 'live' ? 'LIVE' : 'REPLAY';
  syncSource();
  $('epPill').textContent = ep ? ep.episode.id : 'NO EPISODE';
  $('scalePill').textContent = ep ? `${ep.controllers.length}C${ep.switches.length}S` : '—';
  $('runPill').textContent = `MODEL ${ep?.forecast?.model_version || '—'}`;
  tick();
}

// Twin banner: on every timed tab (and Live control) while the twin is INVALID, one sentence on why (twinwhy.js).
function twinBanner() {
  let el = $('twinBanner');
  if (!el) { el = document.createElement('div'); el.id = 'twinBanner'; el.className = 'alert'; el.style.cssText = 'border-left:4px solid #ff6b6b;margin-bottom:10px'; $('page').before(el); }
  const ep = S.ep, show = ep && (TIMED.has(page.id) || page.id === 'control') && !(ep.live && S.live && !S.live.ok);
  const w = show ? twinWhy(ep, S.t) : null;
  if (!w || w.valid) { el.style.display = 'none'; el._h = ''; return; }
  const h = `<b>Twin INVALID · ${esc(w.short)}</b> · ${esc(w.text)} <a href="#twin" data-goto="twin">Twin &amp; Hard Gate details</a>`;
  el.style.display = '';
  if (el._h !== h) { el._h = h; el.innerHTML = h; }
}

function tick() {
  const ep = S.ep;
  sbar();
  twinBanner();
  if (!ep) { $('tclock').textContent = '—'; $('snapPill').textContent = 'SNAPSHOT —'; return; }
  const T = ep.duration || 1;
  $('tclock').textContent = ep.live ? `LIVE · ${fmt(S.t, 0)} s` : `t = ${fmt(S.t, 1)} / ${fmt(T, 0)} s`;
  $('thead').style.left = `${(100 * S.t) / T}%`;
  $('tfill').style.width = `${(100 * S.t) / T}%`;
  const f = frameAt(ep, S.t);
  $('snapPill').textContent = `${f.id || 'SNAPSHOT —'} · ${f.valid ? 'VALID' : 'INVALID'}`;
  $('snapPill').className = `pill ${f.valid ? 'ok' : 'bad'}`;
  if (ep.live && S.live && !S.live.ok) { $('snapPill').textContent = 'LIVE · API ERROR'; $('snapPill').className = 'pill bad'; }
}

on((kind) => {
  if (kind === 'source') { loadSource(); return; }
  if (kind === 'remount') { mount(); return; }
  if (kind === 'play') { $('btnPlay').textContent = S.playing ? '❚❚ Pause' : '▶ Play'; return; }
  if (kind === 'source-live') { buildTrack(); header(); mount(); return; }
  if (kind === 'live' && !S.ep) { if (NEEDS_EPISODE.has(page.id)) mount(); return; }
  tick();
  if (S.ep && NEEDS_EPISODE.has(page.id) && page.update) page.update(S.t);
});

let rz;
let lastW = window.innerWidth;
window.addEventListener('resize', () => {
  if (Math.abs(window.innerWidth - lastW) < 40) return;   // charts depend on width only
  lastW = window.innerWidth;
  clearTimeout(rz); rz = setTimeout(mount, 200);
});
// ---- fixed status bar: the same facts on every tab; a field the data does not hold says NOT RECORDED ----
const NR = 'NOT RECORDED';
const chip = (k, v, c = '') => `<span class="sb ${c}"><i>${esc(k)}</i><b>${esc(v)}</b></span>`;
function sbar() {
  const ep = S.ep, live = S.set.mode === 'live', e = ep?.episode || {}, f = ep ? frameAt(ep, S.t) : null;
  const mock = live && /^MOCK/.test(f?.id || '');
  const L = S.live, age = L?.lastOk ? (Date.now() - L.lastOk) / 1000 : null;
  let conn = ['REPLAY', ''];
  if (live) conn = !L || !L.ok ? ['DISCONNECTED', 'bad'] : age > 5 ? ['STALE', 'warn'] : ['CONNECTED', 'ok'];
  const last = ep && !live ? [...(ep.exec || [])].reverse().find((d) => d.t <= S.t) : null;
  $('sbar').innerHTML = [
    chip('Data source', live ? (mock ? 'MOCK' : 'LIVE') : 'REPLAY', live ? 'info' : ''),
    chip('Run ID', ep ? (live ? 'LIVE' : e.id) : '—'),
    chip('System version', ep ? (e.config_version || NR) : '—', ep && !e.config_version ? 'dim' : ''),
    chip('Topology', ep ? `${ep.controllers.length}C${ep.switches.length}S` : '—'),
    chip('Method', ep ? (live ? (RUN.method || '—') : e.method) : '—'),
    chip('Workload', ep ? (live ? (RUN.workload || '—') : e.workload) : '—'),
    chip('Seed', ep ? (live ? (RUN.seed != null ? String(RUN.seed) : '—') : String(e.seed)) : '—'),
    chip('Elapsed', ep ? (live ? `${fmt(S.t, 0)} s` : `${fmt(S.t, 0)}/${fmt(ep.duration, 0)} s`) : '—'),
    chip('Twin state', f ? (live && conn[0] !== 'CONNECTED' ? 'UNKNOWN' : f.valid ? 'VALID' : 'INVALID') : '—', f ? (live && conn[0] !== 'CONNECTED' ? 'dim' : f.valid ? 'ok' : 'bad') : ''),
    chip('Auto decision', NR, 'dim'),
    chip('Last transaction', live ? NR : (last ? last.status : (ep ? 'none yet' : '—')), live ? 'dim' : ''),
    chip('Connection', conn[0], conn[1]),
    ...(live && L && L.autoPaused != null ? [chip('Auto decisions', L.autoPaused ? 'PAUSED (whole system)' : 'RUNNING (resumed here)', L.autoPaused ? 'warn' : '')] : []),
    ...(live ? [chip('Last API answer', age == null ? NR : `${fmt(age, 0)} s ago`, conn[0] === 'CONNECTED' ? '' : 'bad')] : []),
    ...(live && conn[0] !== 'CONNECTED' ? [chip('LIVE data', 'OLD - the API is not answering; the values on this page are the last ones received, not the current state', 'bad')] : []),
  ].join('');
  const hd = document.querySelector('header'), sb = $('sbar');
  if (hd && sb) document.documentElement.style.setProperty('--hs', (hd.offsetHeight + sb.offsetHeight) + 'px');
}
setInterval(() => { if (S.set.mode === 'live') sbar(); }, 1000);
// LIVE run facts (method, workload, seed) come from the control service of the episode this page started: GET /ctl/status
const RUN = {};
async function pollRun() {
  if (S.set.mode !== 'live') return;
  let tk = ''; try { tk = sessionStorage.getItem('ndt-ctl-token') || ''; } catch (_) { /* private window */ }
  if (!tk) return;
  try {
    const r = await fetch((S.set.liveBase || '') + '/ctl/status', { headers: { 'X-NDT-Token': tk } });
    if (!r.ok) return;
    const st = await r.json(), m = /--pilot (\S+) (\S+) (\d+) /.exec((st.cmd || '') + ' ');
    if (st.state === 'running' && m) { RUN.method = m[1]; RUN.workload = m[2]; RUN.seed = +m[3]; if (S.ep?.episode) Object.assign(S.ep.episode, { method: m[1], workload: m[2], seed: +m[3] }); }
    else if (st.state !== 'running') { delete RUN.method; delete RUN.workload; delete RUN.seed; }
  } catch (_) { /* control service not reachable: the chips stay unset */ }
}
setInterval(pollRun, 3000); pollRun();

// ---- Research / Presentation mode: Present = full screen, big text, no setup rows; the page area grows ----
function applyPresent() {
  document.body.classList.toggle('present', !!S.set.present);
  $('btnPresent').textContent = S.set.present ? '✕ Exit' : '▣ Present';
}
function setPresent(on) {
  S.set.present = !!on; saveSettings(); applyPresent();
  try {
    if (on && !document.fullscreenElement) document.documentElement.requestFullscreen?.();
    if (!on && document.fullscreenElement) document.exitFullscreen?.();
  } catch (_) { /* fullscreen refused: the layout still switches */ }
  setTimeout(mount, 150);
}
$('btnPresent').onclick = () => setPresent(!S.set.present);
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && S.set.present) { S.set.present = false; saveSettings(); applyPresent(); mount(); } });
document.addEventListener('keydown', (e) => { if (e.key === 'p' && !e.target.closest('input,select,textarea')) setPresent(!S.set.present); });
applyPresent();

window.addEventListener('hashchange', () => { if (PAGES[location.hash.slice(1)] && PAGES[location.hash.slice(1)] !== page) go(location.hash.slice(1)); });
loadSource();
initTools();
