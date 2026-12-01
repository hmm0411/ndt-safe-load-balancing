// Shell: side menu, header, episode picker, replay time line, page routing, keyboard.
import { S, emit, on, loadIndex, loadEpisode, play, seek, saveSettings, frameAt } from './store.js';
import { $, esc, fmt } from './util.js';
import { closePop } from './pages/common.js';
import { overview } from './pages/overview.js';
import { controllers, switches, twin } from './pages/network.js';
import { forecast } from './pages/forecast.js';
import { gate, execution, calibration } from './pages/migration.js';
import { events } from './pages/events.js';
import { results } from './pages/results.js';
import { models } from './pages/models.js';
import { settings } from './pages/settings.js';

const NAV = [
  ['Network', [[overview, '◈'], [controllers, '▤'], [switches, '⌘']]],
  ['NDT & AI', [[twin, '◇'], [forecast, '⌁'], [models, '▦']]],
  ['Migration', [[gate, '✦'], [execution, '↗'], [calibration, '⟳']]],
  ['Evaluation', [[results, '▥'], [events, '≡']]],
  ['System', [[settings, '⚙']]],
];
const PAGES = Object.fromEntries(NAV.flatMap(([, ps]) => ps.map(([p]) => [p.id, p])));
const NEEDS_EPISODE = new Set(['overview', 'controllers', 'switches', 'twin', 'forecast', 'gate', 'execution', 'calibration', 'events']);
const qs = new URLSearchParams(location.search);
let page = PAGES[location.hash.slice(1)] || overview;

$('nav').innerHTML = NAV.map(([g, ps]) => `<div class="group">${g}</div>${ps.map(([p, ico]) => `<button data-page="${p.id}"><span class="ico">${ico}</span><span class="lbl">${esc(p.title)}</span></button>`).join('')}`).join('');
$('nav').addEventListener('click', (e) => { const b = e.target.closest('[data-page]'); if (b) go(b.dataset.page); });
document.addEventListener('click', (e) => { const g = e.target.closest('[data-goto]'); if (g) { e.preventDefault(); go(g.dataset.goto); } });
$('navToggle').onclick = () => { S.set.hideNav = !S.set.hideNav; saveSettings(); applyNav(); };
function applyNav() { document.body.classList.toggle('nav-hidden', !!S.set.hideNav); }

function go(id) {
  page = PAGES[id] || overview;
  try { history.replaceState(null, '', `${location.search}#${page.id}`); } catch (_) { /* file:// */ }
  mount();
}

function mount() {
  closePop();
  document.querySelectorAll('#nav button').forEach((b) => b.classList.toggle('active', b.dataset.page === page.id));
  $('pageTitle').textContent = page.title;
  $('pageSub').textContent = page.sub;
  const root = $('page');
  if (NEEDS_EPISODE.has(page.id) && !S.ep) {
    root.innerHTML = `<div class="empty">${S.error ? `<b class="red">${esc(S.error)}</b><br>` : ''}No episode loaded. Pick one in the bar above.<br><br>The replay files come from the VM: <span class="mono">scripts/analysis/export_episodes.py</span> → <span class="mono">data/replay/replay_4c/</span>.<br>Serve the repo root: <span class="mono">python3 -m http.server 8080</span>, then open <span class="mono">http://localhost:8080/dashboard/app.html</span>. The data path can be changed in Settings.</div>`;
    return;
  }
  Promise.resolve(page.mount(root)).catch((e) => { root.innerHTML = `<div class="empty red">${esc(e.stack || e)}</div>`; });
}

// ---- episode picker (cascading: scenario → workload → method → seed) ----
const PICK = ['scenario', 'workload', 'method', 'seed'];
function fillPicker(want = {}) {
  const eps = S.index?.episodes || [];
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

async function openEntry(entry, t = null) {
  if (!entry) return;
  play(false);
  $('tclock').textContent = 'loading…';
  try {
    S.ep = await loadEpisode(entry);
    S.cmp = null; S.sel = { ctl: null, sw: null, decision: null }; S.error = null;
    S.set.lastEp = entry.id; saveSettings();
    S.t = t ?? Math.min(S.ep.duration, S.ep.episode.warmup_s || 0);
    buildTrack();
  } catch (e) { S.error = String(e.message || e); S.ep = null; }
  header();
  mount();
}

async function loadSource() {
  S.ep = null; S.cmp = null; S.error = null;
  applyNav();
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

function header() {
  const ep = S.ep;
  $('modePill').textContent = 'REPLAY';
  $('epPill').textContent = ep ? ep.episode.id : 'NO EPISODE';
  $('scalePill').textContent = ep ? `${ep.controllers.length}C${ep.switches.length}S` : '—';
  $('runPill').textContent = `MODEL ${ep?.forecast?.model_version || '—'}`;
  tick();
}

function tick() {
  const ep = S.ep;
  if (!ep) { $('tclock').textContent = '—'; $('snapPill').textContent = 'SNAPSHOT —'; return; }
  const T = ep.duration || 1;
  $('tclock').textContent = `t = ${fmt(S.t, 1)} / ${fmt(T, 0)} s`;
  $('thead').style.left = `${(100 * S.t) / T}%`;
  $('tfill').style.width = `${(100 * S.t) / T}%`;
  const f = frameAt(ep, S.t);
  $('snapPill').textContent = `${f.id || 'SNAPSHOT —'} · ${f.valid ? 'VALID' : 'INVALID'}`;
  $('snapPill').className = `pill ${f.valid ? 'ok' : 'bad'}`;
}

on((kind) => {
  if (kind === 'source') { loadSource(); return; }
  if (kind === 'remount') { mount(); return; }
  if (kind === 'play') { $('btnPlay').textContent = S.playing ? '❚❚ Pause' : '▶ Play'; return; }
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
window.addEventListener('hashchange', () => { if (PAGES[location.hash.slice(1)] && PAGES[location.hash.slice(1)] !== page) go(location.hash.slice(1)); });
loadSource();
