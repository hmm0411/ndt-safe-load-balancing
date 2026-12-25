// LIVE control: start/stop ONE real episode through serve_live.py (/ctl). Token and a confirmation are required.
import { S } from '../store.js';
import { $, esc } from '../util.js';

const TK = 'ndt-ctl-token';
const getTok = () => { try { return sessionStorage.getItem(TK) || ''; } catch (_) { return ''; } };
const putTok = (v) => { try { sessionStorage.setItem(TK, v); } catch (_) { /* private window */ } };
let timer = null;

export async function call(method, path, body, ms = 15000) {
  const ac = new AbortController(); const to = setTimeout(() => ac.abort(), ms);
  let r;
  try {
    r = await fetch((S.set.liveBase || '') + path, { method, body: body ? JSON.stringify(body) : undefined, signal: ac.signal,
      headers: { 'X-NDT-Token': getTok(), 'content-type': 'application/json' } });
  } catch (e) { throw new Error(e.name === 'AbortError' ? `no answer from the control service in ${ms / 1000} s` : `control service not reachable: ${e.message}`); }
  finally { clearTimeout(to); }
  let j = {};
  try { j = await r.json(); } catch (_) { /* not JSON */ }
  if (r.status === 403) throw new Error(j.error && j.error !== 'token' ? j.error : 'token missing or wrong: cat ~/.ndt-live-token');
  if (!r.ok) throw new Error(r.status === 404 ? 'no control service here (start serve_live.py)' : (j.error || `HTTP ${r.status}`));
  return j;
}

export function ask(title, html, okText) {
  if (!document.getElementById('ask-css')) {
    const st = document.createElement('style'); st.id = 'ask-css'; st.textContent = `.askbk{position:fixed;inset:0;background:rgba(2,5,9,.84);backdrop-filter:blur(3px);z-index:60;display:flex;
align-items:center;justify-content:center;padding:16px}
.askbox{width:min(620px,100%);background:var(--panel);border:1px solid var(--orange);border-radius:12px;overflow:hidden;
box-shadow:0 0 0 4px rgba(243,154,82,.15),0 26px 70px rgba(0,0,0,.7)}
.askhd{display:flex;gap:12px;align-items:center;padding:16px 20px;border-bottom:1px solid rgba(243,154,82,.45);
background:linear-gradient(90deg,rgba(243,154,82,.30),rgba(243,154,82,.05))}
.askic{width:36px;height:36px;border-radius:50%;background:var(--orange);color:#1a0f05;
font:800 20px/36px sans-serif;text-align:center}
.askhd b{font-size:17px;letter-spacing:.03em;color:#fff;text-transform:uppercase}
.askbd{padding:18px 20px;font-size:13px;line-height:1.6}
.askchips{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:14px}
.askchips span{padding:5px 11px;border-radius:999px;background:#0a1420;border:1px solid var(--line);
font:600 12px ui-monospace,Consolas,monospace;color:#fff}
.askchips i{font-style:normal;color:var(--muted);margin-right:6px;font-weight:400}
.askbd ul{margin:0 0 14px;padding-left:20px}.askbd li{margin:6px 0}.askbd li b{color:var(--orange)}
.asksafe{padding:10px 12px;border-radius:8px;background:rgba(53,211,155,.10);border:1px solid rgba(53,211,155,.4);
color:#9ff0d0;font-size:12px}
.askft{display:flex;gap:10px;justify-content:flex-end;padding:14px 20px;border-top:1px solid var(--line);background:#0b1420}
.askft button{padding:9px 20px;font-size:13px}
.askft .go{background:var(--orange);border-color:var(--orange);color:#1a0f05;font-weight:700}
`;
    document.head.appendChild(st);
  }
  return new Promise((done) => {
    const o = document.createElement('div'); o.className = 'askbk';
    o.innerHTML = `<div class="askbox" role="dialog"><div class="askhd"><span class="askic">!</span><b>${esc(title)}</b></div>`
      + `<div class="askbd">${html}</div><div class="askft"><button class="btn" id="ask-no">Cancel</button>`
      + `<button class="btn go" id="ask-ok">${esc(okText)}</button></div></div>`;
    document.body.appendChild(o);
    const end = (v) => { document.removeEventListener('keydown', key); o.remove(); done(v); };
    const key = (e) => { if (e.key === 'Escape') end(false); };
    document.addEventListener('keydown', key);
    o.querySelector('#ask-ok').onclick = () => end(true);
    o.querySelector('#ask-no').onclick = () => end(false);
    o.querySelector('#ask-no').focus();
  });
}

const FK = 'ndt.ctl.form';
const FIELDS = [['ct-topo', 'topology'], ['ct-wl', 'workload'], ['ct-me', 'method'], ['ct-seed', 'seed'], ['ct-dur', 'duration']];
const readForm = () => Object.fromEntries(FIELDS.map(([id, k]) => [k, $(id)?.value]));
const saveForm = () => { try { sessionStorage.setItem(FK, JSON.stringify(readForm())); } catch (_) { /* no storage */ } };
const loadForm = () => { try { return JSON.parse(sessionStorage.getItem(FK) || 'null'); } catch (_) { return null; } };
function setForm(v) {
  if (!v) return;
  for (const [id, k] of FIELDS) {
    const el = $(id); if (!el || v[k] == null || v[k] === '') continue;
    if (el.tagName === 'SELECT' && ![...el.options].some((o) => o.value === String(v[k]))) continue;
    el.value = String(v[k]);
  }
}
// the running episode, read back from the command line the control service started
function fromCmd(st) {
  const m = /--pilot\s+(\S+)\s+(\S+)\s+(\d+)/.exec(st.cmd || ''); if (!m) return null;
  return { topology: st.topology, method: m[1], workload: m[2], seed: m[3], duration: st.duration_s };
}
let last = null;
let stopping = false;
function draw(st) {
  last = st;
  const run = st.state === 'running', el = st.elapsed_s || 0, dur = st.duration_s || 1;
  if (!run) stopping = false;
  const rc = st.returncode, end = rc == null ? '' : rc === 0 ? 'completed' : rc === -2 || rc === 130 ? 'stopped with Stop (Ctrl+C)' : `ended with an error (exit code ${rc})`;
  $('ct-st').innerHTML = `<b>${esc(run && stopping ? 'stopping…' : st.state || '—')}</b>
    ${st.episode_id ? `· <span class="mono">${esc(st.episode_id)}</span>` : ''}`
    + (run ? ` · ${el.toFixed(0)} / ${dur} s` : '') + (end ? ` · ${esc(end)}` : '');
  // only the runner's own messages; a Python traceback is folded into one line (the full text stays in the log file)
  const lines = st.log_tail || [], keep = lines.filter((l) => l.startsWith('['));
  const tb = lines.some((l) => l.startsWith('Traceback'));
  $('ct-log').textContent = keep.join('\n') + (tb ? `${keep.length ? '\n' : ''}(Python traceback hidden: full text in ${st.log || 'the episode log'})` : '') || '(no message yet)';
  $('ct-go').disabled = run; $('ct-stop').disabled = !run || stopping;
  if (run) setForm(fromCmd(st));
  for (const [id] of FIELDS) { const el = $(id); if (el) el.disabled = run; }
  $('ct-upd').textContent = `status read ${new Date().toLocaleTimeString()}`;
  if (!run && st.state === 'finished') $('ct-msg').textContent = st.returncode != null ? `episode ended (exit code ${st.returncode})` : 'episode ended';
  const cs = st.controllers || {};
  $('ct-ctl').innerHTML = Object.keys(cs).length ? Object.entries(cs).map(([c, v]) => `<span class="mono" style="margin-right:12px">${esc(c.toUpperCase())}: <b style="color:${v.state === 'running' ? '#35d39b' : v.state === 'stopped' ? '#f39a52' : '#ff6b6b'}">${esc(v.state)}</b></span>`).join('') : '';
  $('ct-ports').textContent = (st.busy_ports || []).length ? `ports in use: ${st.busy_ports.join(', ')}` : 'ports free';
}
let inflight = false;
async function tick() {
  if (!$('ct-st')) { clearInterval(timer); return; }
  if (inflight) return; inflight = true;
  try { draw(await call('GET', '/ctl/status', null, 5000)); $('ct-conn').textContent = ''; }
  catch (e) { if ($('ct-conn')) $('ct-conn').textContent = `status: ${e.message}`; }
  finally { inflight = false; }
}

export const control = {
  id: 'control', title: 'LIVE control', sub: 'Start and stop a real episode on the VM (token and confirmation required)',
  async mount(root) {
    clearInterval(timer);
    let o = { topology: ['2C20S', '4C40S'], workload: [], method: [] };
    try { const c = JSON.parse(localStorage.getItem('ndt.ctl.opt') || 'null'); if (c && c.workload) o = c; } catch (_) { /* no cache */ }
    const fresh = call('GET', '/ctl/options').then((n) => { try { if (n && n.workload) localStorage.setItem('ndt.ctl.opt', JSON.stringify(n)); } catch (_) { /* no storage */ } return n; }).catch(() => null);
    if (!o.workload.length) { const n = await fresh; if (n && n.workload) o = n; }
    const sel = (id, v) => `<select id="${id}">${v.map((x) => `<option>${esc(x)}</option>`).join('')}</select>`;
    // Presentation view: one LIVE run with fixed settings; only the token is asked. The fields stay in the page (hidden)
    // so status and Start use the same code as the full view.
    const simple = S.set.simple !== false;
    const autoSeed = 20000 + (Math.floor(Date.now() / 60000) % 70000);
    const hide = simple ? ' style="display:none"' : '';
    root.innerHTML = `<div class="alert">This page runs REAL commands on the VM, the same as typing them. Old measured data is never
      touched: the LIVE copy of the code is in ~/ndt-live and everything is written to ~/ndt-live-out and ~/ndt-live/data.</div>
      <div class="grid g2"><div class="card"><div class="head"><span class="title">Episode</span></div><div class="form-grid">
      <div class="field"><label>Control token</label><input id="ct-tok" type="password"
        value="${esc(getTok())}"></div>
      <div class="field"><label>Topology</label>${sel('ct-topo', o.topology)}</div>
      <div class="field"${hide}><label>Workload</label>${sel('ct-wl', o.workload)}<small>d1..d6v = fault scenarios (4C40S only, duration 180+ s)</small></div>
      <div class="field"${hide}><label>Method</label>${sel('ct-me', o.method)}</div>
      <div class="field"${hide}><label>Seed</label><input id="ct-seed" type="number" min="0" max="99999" value="${simple ? autoSeed : 9801}"></div>
      <div class="field"${hide}><label>Duration (s)</label><input id="ct-dur" type="number" min="120" max="600" value="${simple ? 600 : 240}"></div>
      ${simple ? '<div class="field"><label>Settings of the run</label><div class="mono">method full · gradually rising load · 600 s · new seed</div><small>fixed for the demo; baselines and ablations are shown with the recorded scenarios</small></div>' : ''}</div>
      <div class="inline" style="margin-top:14px"><button class="btn primary" id="ct-go">${simple ? 'Start live demo…' : 'Start episode…'}</button>
      <button class="btn" id="ct-stop">Stop…</button><span class="note" id="ct-msg"></span></div></div>
      <div class="card"><div class="head"><span class="title">Status</span></div><div id="ct-st">—</div>
      <div id="ct-ctl" style="margin:6px 0"></div><div class="note" id="ct-ports"></div><div class="note red" id="ct-conn"></div><div class="note" id="ct-upd"></div>
      <div class="note" style="margin-top:8px">Runner messages</div><pre class="mono" id="ct-log" style="max-height:160px;overflow:auto;white-space:pre-wrap;font-size:10px"></pre>
      <div class="note">Then choose Data = LIVE (top bar) to watch it. The episode starts the controllers, the orchestrator and Mininet;
      it takes
      about a minute before the first snapshot appears.</div></div></div>`;
    const simpleDefaults = (keepTopo = false) => { const set = (id, v) => { const el = $(id); if (el && [...(el.options || [{ value: v }])].some((x) => x.value === v)) el.value = v; };
      if (!keepTopo) set('ct-topo', '4C40S'); set('ct-wl', 'gradual'); set('ct-me', 'full'); };
    if (simple) simpleDefaults(); else setForm(loadForm());
    for (const [id] of FIELDS) { const el = $(id); if (el) el.onchange = saveForm; }
    if (last) { try { draw(last); } catch (_) { /* page not ready */ } }
    $('ct-tok').onchange = () => { putTok($('ct-tok').value.trim()); control.mount(root); };
    $('ct-go').onclick = async () => {
      putTok($('ct-tok').value.trim()); saveForm();
      const b = { topology: $('ct-topo').value, workload: $('ct-wl').value, method: $('ct-me').value,
        seed: Number($('ct-seed').value), duration: Number($('ct-dur').value), confirm: true };
      if (!b.workload || !b.method) { $('ct-msg').textContent = 'enter the token first'; return; }
      const isF = /^d\d/.test(b.workload);
      if (isF && b.topology !== '4C40S') { $('ct-msg').textContent = 'fault workloads run on 4C40S only'; return; }
      if (isF && b.duration < 180) { $('ct-msg').textContent = 'fault episodes need duration of at least 180 s'; return; }
      if (!(b.duration >= 120 && b.duration <= 600) || !Number.isInteger(b.seed)) {
        $('ct-msg').textContent = 'seed: integer; duration: 120-600 s'; return;
      }
      if (simple) {
        // preflight first; a used episode id only needs the next seed, any other FAIL stops here
        for (let k = 0; k < 5; k++) {
          let r; try { r = await call('POST', '/ctl/preflight', { ...b, confirm: undefined }); } catch (e) { $('ct-msg').textContent = e.message; return; }
          const bad = (r.checks || []).filter((c) => !c.ok);
          if (!bad.length) break;
          if (bad.every((c) => /episode id/i.test(c.name))) { b.seed += 1; $('ct-seed').value = b.seed; continue; }
          $('ct-msg').textContent = 'preflight failed: ' + bad.map((c) => `${c.name} (${c.detail || ''})`).join('; '); return;
        }
      }
      const chips = [['topology', b.topology], ['workload', b.workload], ['method', b.method],
        ['seed', b.seed], ['duration', b.duration + ' s']];
      const yes = await ask('Start a REAL episode?', `<div class="askchips">
        ${chips.map(([k, v]) => `<span><i>${k}</i>${esc(v)}</span>`).join('')}</div>
        <ul><li>Starts <b>${parseInt(b.topology, 10)} Ryu controllers</b>, the orchestrator and a Mininet network (with sudo).</li>
        <li>After the warm-up the closed loop <b>executes real switch migrations</b> in the virtual network.</li>
        <li>Uses most of the VM's CPU for about <b>${b.duration} s</b>; other work on the VM will be slower.</li></ul>
        <div class="asksafe">Safe for your old data: it is written only to ~/ndt-live-out and ~/ndt-live/data.
        Nothing already measured is changed.</div>`,
        'Start episode');
      if (!yes) return;
      try { draw(await call('POST', '/ctl/start', b)); } catch (e) { $('ct-msg').textContent = e.message; }
    };
    $('ct-stop').onclick = async () => {
      const yes = await ask('Stop the running episode?', `<ul><li>The runner receives <b>Ctrl+C</b>.</li>
        <li>It stops the controllers, the orchestrator and Mininet, then cleans up.</li></ul>
        <div class="asksafe">What was recorded so far is kept.</div>`, 'Stop episode');
      if (!yes || stopping) return;
      try { await call('POST', '/ctl/stop', { confirm: true }); stopping = true; $('ct-stop').disabled = true; $('ct-msg').textContent = 'stop sent: the runner is stopping the controllers, the orchestrator and Mininet (about 10-30 s). Do not press Stop again.'; tick(); }
      catch (e) { $('ct-msg').textContent = e.message; }
    };
    fresh.then((n) => {
      if (!n || !n.workload) return;
      for (const [id, k] of [['ct-topo', 'topology'], ['ct-wl', 'workload'], ['ct-me', 'method']]) {
        const el = $(id); if (!el || el.options.length === n[k].length) continue;
        const v = el.value; el.innerHTML = n[k].map((x) => `<option>${esc(x)}</option>`).join(''); if (n[k].includes(v)) el.value = v;
      }
      if (simple) simpleDefaults(true); else setForm(loadForm());
      if (last && last.state === 'running') setForm(fromCmd(last));
    });
    tick(); timer = setInterval(tick, 2000);
  },
  update() {},
};
