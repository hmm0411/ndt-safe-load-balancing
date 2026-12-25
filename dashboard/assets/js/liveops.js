// LIVE operations from the topology popovers: manual migration, pause auto decisions, freeze / resume / kill a
// controller. Every action asks for a confirmation first and goes through the token-protected /ctl service.
import { S, frameAt } from './store.js';
import { call, ask } from './pages/control.js';
import { esc, fmt } from './util.js';
import { twinWhy } from './twinwhy.js';

const up = (c) => String(c || '').toUpperCase();
const chip = (k, v) => `<span><i>${k}</i>${esc(v)}</span>`;

function toast(msg, bad) {
  const t = document.createElement('div'); t.className = 'lop-toast' + (bad ? ' bad' : '');
  t.textContent = msg; document.body.appendChild(t); setTimeout(() => t.remove(), 9000);
  if (!document.getElementById('lop-css')) {
    const s = document.createElement('style'); s.id = 'lop-css';
    s.textContent = '.lop-toast{position:fixed;right:18px;bottom:18px;z-index:70;max-width:420px;padding:12px 16px;border-radius:10px;'
      + 'background:#0b2a1f;border:1px solid #35d39b;color:#d8fff0;font-size:13px;box-shadow:0 10px 30px rgba(0,0,0,.6)}'
      + '.lop-toast.bad{background:#2d1212;border-color:#ff6b6b;color:#ffd6d6}.lop-sep{margin:8px 0 4px;font-size:11px;color:var(--orange);'
      + 'text-transform:uppercase;letter-spacing:.06em}';
    document.head.appendChild(s);
  }
}
const run = async (path, body) => {
  try { return await call('POST', path, { ...body, confirm: true }); }
  catch (e) { toast(e.message, true); return null; }
};

// HTML added to the popover of a switch / controller; only in LIVE.
export function liveOps(ep, kind, id) {
  if (!ep?.live) return '';
  if (kind === 'sw') {
    const f = frameAt(ep, S.t), owner = f.owner[ep.switches.indexOf(id)];
    const to = ep.controllers.filter((c) => c !== owner);
    return `<div class="lop-sep">LIVE · real action</div><div class="btns">${to.map((c) => `<button class="btn" data-lop="mig" data-sw="${esc(id)}" data-c="${c}">Safe migrate to ${up(c)}…</button>${S.set.showOverride ? `<button class="btn red" data-lop="migo" data-sw="${esc(id)}" data-c="${c}">Override to ${up(c)}…</button>` : ''}`).join('')}</div>`;
  }
  const ap = S.live && S.live.autoPaused;
  return `<div class="lop-sep">LIVE · process of ${up(id)}</div><div class="btns">
    <button class="btn" data-lop="freeze" data-c="${esc(id)}">Freeze…</button><button class="btn" data-lop="resume" data-c="${esc(id)}">Continue</button>
    <button class="btn red" data-lop="kill" data-c="${esc(id)}">Kill…</button><button class="btn" data-lop="restart" data-c="${esc(id)}" title="Start a killed controller again and give it back its roles">Restart…</button></div><div class="lop-sep">LIVE · automatic decisions, whole system (not only ${up(id)}): ${ap === true ? 'PAUSED' : ap === false ? 'RUNNING' : 'not changed here'}</div><div class="btns">
    <button class="btn" data-lop="pause" data-c="">Pause auto decisions…</button><button class="btn" data-lop="unpause" data-c="">Resume auto decisions</button></div>`;
}

document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-lop]');
  if (!b) return;
  const act = b.dataset.lop, c = b.dataset.c, sw = b.dataset.sw, ep = S.ep;
  document.querySelector('.pop')?.remove();
  if (act === 'mig' || act === 'migo') {
    const ov = act === 'migo';
    const f = frameAt(ep, S.t), j = ep.switches.indexOf(sw), src = f.owner[j];
    const yes = await ask((ov ? 'Override: migrate without the Safety Gate?' : 'Safe manual migration?'), `<div class="askchips">${chip('switch', sw)}${chip('from', up(src))}${chip('to', up(c))}</div>
      <ul><li>Runs the <b>real</b> migration: role change on the switch, then verification, then commit or rollback.</li>
      <li>Load now: ${up(src)} U = <b>${fmt(f.u[src])}</b>, ${up(c)} U = <b>${fmt(f.u[c])}</b>. ${ov ? 'EXPERIMENTAL OVERRIDE: the Safety Gate is <b>not</b> consulted; the move is marked override in the manual log.' : 'SAFE MANUAL: the backend Safety Gate is asked first and again right before the move; if the candidate is not safe the move is refused.'}</li>
      <li>If the automatic loop is moving the same switch the request is refused (409). Use "Pause auto decisions" first for a clean test.</li></ul>
      <div class="asksafe">Recorded in the LIVE episode only (~/ndt-live-out/logs/*.manual.jsonl). Old data is untouched.</div>`, 'Migrate ' + sw);
    if (!yes) return;
    const r = await run('/ctl/migrate', { switch_id: sw, target_controller: c, mode: ov ? 'override' : 'safe' });
    if (r) toast(`${sw} → ${up(c)}: ${r.status || 'done'}${r.failure_reason ? ' (' + r.failure_reason + ')' : ''}`, r.status !== 'COMMITTED');
  } else if (act === 'pause' || act === 'unpause') {
    const pz = act === 'pause';
    if (pz && !(await ask('Pause automatic decisions?', `<ul><li>The Twin keeps running, but every plan / execute returns <b>KILL_SWITCH</b>: no automatic migration.</li>
      <li>Manual migrations still work. Undo with "Resume auto decisions".</li></ul><div class="asksafe">Affects only the running LIVE episode.</div>`, 'Pause'))) return;
    const r = await run('/ctl/pause', { paused: pz });
    if (r) { if (S.live) S.live.autoPaused = pz; toast(pz ? 'Automatic decisions paused for the whole system' : 'Automatic decisions resumed for the whole system'); }
  } else if (act === 'restart') {
    if (!(await ask(`Restart controller ${up(c)}?`, `<div class="askchips">${chip('controller', up(c))}${chip('script', 'scripts/start_' + c + '.sh')}</div>
      <ul><li>Only for a <b>killed</b> controller (a frozen one: use Continue).</li>
      <li>The controller process is started again; when every switch has reconnected, its roles are set from the orchestrator's ownership: MASTER of the switches it owns, SLAVE of the others.</li>
      <li>Until then the Twin stays INVALID; after that the Hard Gate needs its recovery time before decisions run again.</li></ul>
      <div class="asksafe">The restarted process is stopped together with the LIVE episode.</div>`, 'Restart ' + up(c)))) return;
    const r = await run('/ctl/restart', { controller: c });
    if (!r) return;
    toast(`${up(c)}: restart started, waiting for the switches to reconnect…`);
    const t0 = Date.now();
    const poll = async () => {
      let st = null; try { st = await call('GET', '/ctl/status'); } catch (_) { /* retry */ }
      const x = st?.restarts?.[c];
      if (x && (x.state === 'done' || x.state === 'error')) { toast(`${up(c)}: ${x.detail}`, x.state === 'error'); return; }
      if (Date.now() - t0 > 150000) { toast(`${up(c)}: no answer from the restart after 150 s (check ~/ndt-live-out/logs)`, true); return; }
      setTimeout(poll, 2000);
    };
    setTimeout(poll, 2000);
  } else if (act === 'freeze' || act === 'resume' || act === 'kill') {
    // One fault at a time: a new Freeze or Kill waits until the twin is VALID again (Continue and Restart are always allowed).
    if (act !== 'resume' && ep) {
      const w = twinWhy(ep, S.t);
      if (!w.valid) { toast(`Wait: the twin is not VALID yet (${w.short}). Inject the next fault after it recovers.`, true); return; }
    }
    const txt = { freeze: 'SIGSTOP: the controller stops answering, its switches keep their role but get no handling. Telemetry goes stale and the Twin turns INVALID.',
      resume: 'SIGCONT: the controller continues where it stopped.', kill: 'SIGKILL: the controller process dies. Use Restart on the same controller to start it again.' }[act];
    if (act !== 'resume' && !(await ask(`${act === 'kill' ? 'Kill' : 'Freeze'} controller ${up(c)}?`, `<div class="askchips">${chip('controller', up(c))}${chip('signal', act === 'kill' ? 'SIGKILL' : 'SIGSTOP')}</div>
      <ul><li>${txt}</li><li>This is the same mechanism as the thesis faults D3, D4 and D6.</li>
      <li>Hard Gate should block decisions; migrations to ${up(c)} fail and roll back.</li></ul>
      <div class="asksafe">Only the running LIVE episode is affected. Stop the episode to clean up everything.</div>`, act === 'kill' ? 'Kill ' + up(c) : 'Freeze ' + up(c)))) return;
    const r = await run('/ctl/proc', { controller: c, action: act });
    if (r) toast(`${up(c)}: ${act} sent (pid ${r.pid})`);
  }
});
