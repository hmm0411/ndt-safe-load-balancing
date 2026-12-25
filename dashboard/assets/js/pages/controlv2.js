// Experiment Control v2 (change list sec. 14): the old control page stays on top; below it a run lifecycle, Preflight checks (14.1),
// Traffic Control facts (14.2) and the Fault Injection table (14.3). Only what the backend really supports is offered as a button.
import { S, frameAt } from '../store.js';
import { $, esc, fmt } from '../util.js';
import { control, call } from './control.js';
import { twinWhy } from '../twinwhy.js';

const NR = '<span class="tag">NOT RECORDED</span>';
let timer = null;
const card = (t, body) => `<div class="card section"><div class="head"><span class="title">${t}</span></div>${body}</div>`;
const pill = (cls, txt) => `<span class="pill ${cls}">${txt}</span>`;
const STEPS = ['IDLE', 'STARTING', 'WARM-UP', 'RUNNING', 'STOPPING', 'COMPLETED'];
const FAULTS = [
  ['D1', 'Stale telemetry', 'Freshness FAIL', 'episode', 'd1', 'Telemetry faults D1/D2 are the only ones the orchestrator can inject at run time (POST /api/v1/faults), and only when it was started with NDT_FAULT_INJECTION=1, which only the D episodes set.'],
  ['D2', 'Missing telemetry', 'Completeness FAIL', 'episode', 'd2', 'Same as D1.'],
  ['D3', 'Disconnect a controller', 'Hard Gate closes', 'now', 'd3', 'Available now: Freeze, Kill or Restart a controller from the topology popover (same mechanism as the D3 episode).'],
  ['D4', 'Transaction timeout', 'Rollback', 'episode', 'd4', 'Defined by the D4 episode.'],
  ['D5', 'Transaction conflict', 'Action rejected', 'episode', 'd5', 'Defined by the D5 episode.'],
  ['D6', 'Target controller dies mid-transaction', 'Verification fails', 'episode', 'd6', 'Defined by the D6 episode (the timing inside the transaction is part of the episode).'],
  ['D6v', 'Verification contribution check', 'Ablation comparison', 'episode', 'd6v', 'Ablation episode (plan DA).'],
  ['D7', 'Raise the target controller load', 'Safety Gate rejects candidates', 'episode', 'd7-u080', 'D7 holds c2-c4 at a load level while c1 stays overloaded; no fault is injected. Levels d7-u050 to d7-u090 (Full and Threshold); Use at Start picks d7-u080.'],
];

function life(st) {
  const ok = S.set.mode === 'live' && S.live?.ok;
  const cur = !st || st.state === 'idle' ? 'IDLE' : st.state === 'running' ? (ok ? 'RUNNING' : 'STARTING') : 'COMPLETED';
  $('cx-life').innerHTML = STEPS.map((s) => `<span class="tag ${s === cur ? 'ok' : ''}" style="${s === cur ? 'font-weight:700' : ''}">${s}</span>`).join(' → ')
    + `<div class="muted" style="margin-top:6px">${st ? 'run ' + esc(st.episode_id || '—') : 'no answer from the control service (token?)'}. WARM-UP and STOPPING are not told apart by the control service: NOT RECORDED.</div>`;
}

function traffic() {
  const ep = S.ep;
  if (!ep) { $('cx-tr').innerHTML = '<div class="muted">No episode data loaded yet (choose Data = LIVE while an episode runs).</div>'; return; }
  const f = frameAt(ep, S.t);
  $('cx-tr').innerHTML = `<table><thead><tr><th>controller</th><th class="num">Requested rate</th><th class="num">Processed Packet-In (pps)</th><th class="num">Normalized U</th></tr></thead><tbody>`
    + ep.controllers.map((c) => `<tr><td>${esc(c.toUpperCase())}</td><td class="num">${NR}</td><td class="num">${fmt(f.pps[c], 0)}</td><td class="num">${fmt(f.u[c], 2)}</td></tr>`).join('') + '</tbody></table>';
}

async function pre() {
  const b = { topology: $('ct-topo')?.value, workload: $('ct-wl')?.value, method: $('ct-me')?.value, seed: Number($('ct-seed')?.value), duration: Number($('ct-dur')?.value) };
  try {
    const r = await call('POST', '/ctl/preflight', b);
    $('cx-pre').innerHTML = `<table><tbody>${r.checks.map((c) => `<tr><td>${esc(c.name)}</td><td>${pill(c.ok ? 'ok' : 'bad', c.ok ? 'PASS' : 'FAIL')}</td><td class="muted">${esc(c.detail || '')}</td></tr>`).join('')}</tbody></table>`;
  } catch (e) { $('cx-pre').innerHTML = `<div class="red">${esc(e.message)}</div>`; }
}

export const controlV2 = {
  id: 'control', title: control.title, sub: control.sub,
  async mount(root) {
    clearInterval(timer);
    root.innerHTML = '<div id="cx-old"></div><div id="cx-new"></div>';
    control.mount($('cx-old'));
    if (S.set.simple !== false) {
      // Presentation view: the actions a presenter takes during the run, each with what should happen.
      const act = (lop, c, label, note) => `<tr><td><button class="btn" data-lop="${lop}" data-c="${c}">${label}</button></td><td class="muted">${note}</td></tr>`;
      $('cx-new').innerHTML = card('Run lifecycle', '<div id="cx-life">—</div><div id="cx-twin" style="margin-top:6px"></div>')
        + card('Actions during the run', `<table><tbody>
          <tr><td><button class="btn" data-goto="whatif">What-if Sandbox</button></td><td class="muted">pick a switch of C1 and a destination, Predict outcome: the twin answers, the network does not change</td></tr>
          <tr><td><button class="btn" data-goto="story">Live Story</button></td><td class="muted">click a switch, Safe migrate to …: the request goes through the Safety Gate, then the transaction and its verification</td></tr>
          ${act('freeze', 'c2', 'Freeze C2…', 'C2 stops answering: its telemetry goes stale, the twin turns INVALID and the Hard Gate blocks every decision')}
          ${act('resume', 'c2', 'Continue C2', 'C2 answers again: once fresh, complete snapshots arrive the twin is VALID and decisions resume')}
          ${act('pause', '', 'Pause auto decisions…', 'the twin keeps running, no automatic migration (operator keeps control)')}
          ${act('unpause', '', 'Resume auto decisions', 'the next cycle evaluates the current state again')}
          </tbody></table><div class="muted" style="margin-top:6px">One fault at a time: Freeze and Kill are disabled while the twin is not VALID; after Continue or Restart wait until it is VALID again (Full needs a twinning rate of 0.95 over 60 s, about a minute or more). Safe migrate stays available: while the twin is INVALID the Hard Gate refuses it, which is itself part of the demo. The load profile is fixed for the run (gradually rising load); changing the load in the middle of a run is not supported. Fault episodes (timeouts, conflicts, verification failures) are shown with the recorded scenarios.</div>`);
      const tick0 = async () => {
        if (!$('cx-life')) { clearInterval(timer); return; }
        let st = null; try { st = await call('GET', '/ctl/status'); } catch (_) { /* no token yet */ }
        life(st);
        const w = S.ep && S.set.mode === 'live' ? twinWhy(S.ep, S.t) : null;
        $('cx-twin').innerHTML = w ? `Twin: <span class="pill ${w.valid ? 'ok' : 'bad'}">${w.valid ? 'VALID' : esc(w.short)}</span> <span class="muted">${esc(w.text)}</span>` : '<span class="muted">Twin state appears once the episode runs (Data = LIVE).</span>';
        document.querySelectorAll('#cx-new [data-lop="freeze"], #cx-new [data-lop="kill"]').forEach((b) => { b.disabled = !!w && !w.valid; b.title = w && !w.valid ? 'wait until the twin is VALID again' : ''; });
      };
      tick0(); timer = setInterval(tick0, 2000);
      return;
    }
    $('cx-new').innerHTML = card('Run lifecycle', '<div id="cx-life">—</div>')
      + card('Preflight checks', `<div class="inline"><button class="btn" id="cx-prebtn">Run preflight for the values above</button></div><div id="cx-pre" style="margin-top:8px"></div>
        <div class="muted" style="margin-top:6px">Checked on the VM: repo and config, python, sudo, free ports, no running episode, output folder, unused episode id. System version, capacity version, model artifacts and the capacity configuration are not checked by the control service: ${NR}.</div>`)
      + card('Traffic Control', `<div id="cx-tr"></div><div style="margin-top:10px;border-top:1px solid var(--line);padding-top:10px"><b>Load configuration prototype</b> <span class="muted">(only builds a configuration, it sends no command to the system)</span><div class="inline" style="margin-top:6px"><input class="select" id="tp-sw" value="s5" size="5"><select class="select" id="tp-pat"><option value="step">Step increase</option><option value="gradual">Gradual increase</option><option value="burst">Burst</option><option value="osc">Oscillating</option></select></div><div class="inline" style="margin-top:6px"><label>Additional offered traffic <b id="tp-rv">250</b> pps</label><input type="range" id="tp-r" min="0" max="1000" step="50" value="250"><label>Duration <b id="tp-dv">30</b> s</label><input type="range" id="tp-d" min="5" max="120" step="5" value="30"></div><svg id="tp-svg" viewBox="0 0 300 80" style="width:100%;max-width:480px;height:90px"></svg><div class="row"><span>Proposed configuration</span><span class="mono" id="tp-cfg"></span></div><button class="btn" id="tp-copy">Copy proposed configuration</button><div class="muted" style="margin-top:6px">Requested rate is not the processed Packet-In rate and not U. Raising offered traffic by 500 pps does not mean the controller processes exactly 500 more Packet-In per second. A real implementation must act on the traffic generator, limit the rate and the duration, and return to the original load when time runs out.</div></div><div class="muted" style="margin-top:8px">Requested rate is not recorded. Processed Packet-In is what the controller really handled; normalized U is that rate over the safe capacity. The workload generator reads a fixed rate map when an episode starts and the source has no run-time rate command, so the rate is chosen with the workload at Start (stable, gradual, burst, oscillating, hot_switch). U is never edited in the dashboard.</div>`)
      + card('Fault Injection', `<table><thead><tr><th>Fault</th><th>Action</th><th>Expected effect</th><th>How to trigger</th><th></th></tr></thead><tbody>${FAULTS.map(([k, a, e, how, wl, note]) => `<tr><td>${k}</td><td>${a}</td><td>${e}</td><td>${how === 'now' ? pill('ok', 'AVAILABLE NOW') : how === 'episode' ? pill('warn', 'NEEDS A NEW EPISODE') : pill('bad', 'NOT OFFERED')}<div class="muted" style="margin-top:6px">${note}</div></td><td>${how === 'episode' ? `<button class="btn" data-cxwl="${wl}">Use at Start</button>` : ''}</td></tr>`).join('')}</tbody></table>`);
    $('cx-prebtn').onclick = pre;
    const tp = () => { const r = +$('tp-r').value, d = +$('tp-d').value, p = $('tp-pat').value, pts = []; const f = (t) => (t < 10 || t > 10 + d ? 0 : p === 'step' ? r : p === 'gradual' ? r * (t - 10) / d : p === 'burst' ? ((t - 10) % 10 < 3 ? r : 0) : (Math.floor((t - 10) / 5) % 2 === 0 ? r : 0)); for (let t = 0; t <= 120; t += 1) pts.push(`${t * 2.5},${75 - f(t) * 0.07}`); $('tp-svg').innerHTML = `<polyline points="${pts.join(' ')}" fill="none" stroke="#3b82f6" stroke-width="2"/><line x1="0" y1="75" x2="300" y2="75" stroke="#8a96a8"/>`; $('tp-rv').textContent = r; $('tp-dv').textContent = d; $('tp-cfg').textContent = JSON.stringify({ target: $('tp-sw').value, profile: p, additional_pps: r, duration_s: d }); };
    ['tp-sw', 'tp-pat', 'tp-r', 'tp-d'].forEach((id) => { $(id).oninput = tp; }); $('tp-copy').onclick = () => { try { navigator.clipboard.writeText($('tp-cfg').textContent); } catch (e) { /* no clipboard */ } }; tp();
    $('cx-new').addEventListener('click', (e) => {
      const w = e.target.closest('[data-cxwl]'); if (!w) return;
      const set = (id, v) => { const el = $(id); if (el) el.value = v; };
      set('ct-topo', '4C40S'); set('ct-wl', w.dataset.cxwl); set('ct-dur', '240');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
    const tick = async () => {
      if (!$('cx-life')) { clearInterval(timer); return; }
      let st = null; try { st = await call('GET', '/ctl/status'); } catch (_) { /* no token yet */ }
      life(st); traffic();
    };
    tick(); timer = setInterval(tick, 2000);
  },
  update() {},
};
