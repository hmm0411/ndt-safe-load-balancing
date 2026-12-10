// Demo Scenario Library: ten prepared scenarios, each tied to a real recorded episode (change list item 19).
import { S, saveSettings, seek } from '../store.js';
import { $, esc, fmt } from '../util.js';
import { jumpTimes } from '../jump.js';
const SRC = { '4c': '../data/replay/replay_4c/index.json', '2c': '../data/replay/replay_2c/index.json', live: '../data/replay/replay_live/index.json' };
const SC = [
  { n: 1, title: 'Normal Network Operation', goal: 'Follow topology, telemetry and the TwinState in quiet operation.', wl: 'stable', ep: 'B-full-stable-s9801', src: '4c', tab: 'overview', expect: 'Recorded: 1 COMMITTED migration.' },
  { n: 2, title: 'Proactive Overload Detection', goal: 'See the early warning before the load passes the threshold.', wl: 'gradual', ep: 'B-full-gradual-s9801', src: '4c', tab: 'forecast', jump: 'risk', expect: 'Recorded: 3 COMMITTED migrations. Opens at the first risk flag.' },
  { n: 3, title: 'Safe Load Balancing', goal: 'Follow What-if, Safety Gate, ranking and the migration.', wl: 'hot_switch', ep: 'B-full-hot-switch-s9801', src: '4c', tab: 'gate', jump: 'migration', expect: 'Recorded: 2 COMMITTED migrations. Opens at the first one.' },
  { n: 4, title: 'No Safe Destination', goal: 'Explain why the NDT keeps the mapping and does not migrate.', wl: 'D7 (target load 0.9)', ep: 'D-full-d7-u090-s9801', src: '4c', tab: 'gate', jump: 'nomig', expect: 'Recorded: 0 COMMITTED migrations in this episode. The jump bar shows the NO_MIGRATION count.' },
  { n: 5, title: 'Invalid Twin State', goal: 'Watch the Hard Gate block decisions while the telemetry of c2 is frozen.', wl: 'D1 (telemetry freeze)', ep: 'D-full-d1-s9801', src: '4c', tab: 'twin', jump: 'invalid', expect: 'Recorded (faults): telemetry of c2 frozen for 60 s from t = 30 s. Snapshot invalid from t = 31.2 s to 89.2 s. In the window 54 decisions, all INVALID_SNAPSHOT, 0 executed (pass = true).' },
  { n: 6, title: 'Controller Failure and Recovery', goal: 'Follow the loss of a controller and the recovery of the state.', wl: 'D3 (controller STOP/CONT)', ep: 'D-full-d3-s9801', src: '4c', tab: 'twin', jump: 'invalid', expect: 'Recorded (faults): c3 stopped at t = 30.0 s, resumed at t = 90.1 s. Snapshot invalid from t = 31.2 s to 91.3 s, valid again at 92.3 s. In the window 28 decisions, all blocked, 0 executed (pass = true).' },
  { n: 7, title: 'Verified Migration and Rollback', goal: 'Show a failed transaction and the restore of ownership.', wl: 'D6v (with verification)', ep: 'DA-full-d6v-s9801', src: '4c', tab: 'execution', jump: 'rollback', expect: 'Recorded (faults.check): migration_status RESTORED, owner_after c1, pass = true. Controller c3 is killed at t = 40.3 s during the verification delay.' },
  { n: 8, title: 'Why Verification Matters', goal: 'Compare the same fault with and without verification.', wl: 'D6v (no verification)', ep: 'DA-full_no_verification-d6v-s9801', src: '4c', tab: 'execution', t: 44, expect: 'Recorded (faults.check): migration_status COMMITTED, owner_after c3 (the killed controller), pass = false. Compare with scenario 7.' },
  { n: 9, title: 'Out-of-Distribution Forecast', goal: 'See OOD and the fallback of the forecast model.', wl: 'hot_switch', ep: 'B-full-hot-switch-s9807', src: '4c', tab: 'forecast', jump: 'ood', expect: 'Recorded: 3 COMMITTED migrations, 4 OOD events (jump bar).' },
  { n: 10, title: 'Baseline Comparison', goal: 'Compare effect and safety between the methods.', wl: 'hot_switch', ep: 'B-full-hot-switch-s9801', src: '4c', tab: 'compare', expect: 'Recorded: the same workload and seed exist for Threshold, Static, Forecast-only and NDT without Feedback. Pick the baseline in Compare with.' },
];
const KJ = [['risk', 'risk'], ['migration', 'migration'], ['rollback', 'rollback'], ['invalid', 'invalid snapshot'], ['ood', 'OOD'], ['nomig', 'NO_MIGRATION']];
function open(s) {
  S.set.mode = 'replay'; S.set.source = SRC[s.src]; saveSettings();
  const q = new URLSearchParams({ ep: s.ep }); if (s.jump) q.set('jump', s.jump); if (s.t != null) q.set('t', s.t);
  location.href = `${location.pathname}?${q}#${s.tab}`;
}
export const demo = {
  id: 'demo', title: 'Demo Scenarios', sub: 'Prepared scenarios for the defence: each opens a real recorded episode on the right tab and time',
  mount(root) {
    root.innerHTML = `<div class="note">Every scenario is tied to an episode that exists in the replay data. The goal is the purpose of the demonstration; the expected result states only what was recorded. Open loads the episode, the tab and the first matching time.</div><div id="dm-here" class="section"></div><div class="grid g2 section">${SC.map((s) => `<div class="card" id="dm-${s.n}"><div class="head"><span class="title">${String(s.n).padStart(2, '0')} · ${esc(s.title)}</span><span class="tag">${esc(s.wl)}</span></div><div>${esc(s.goal)}</div><div class="kv" style="margin-top:8px"><span>episode</span><b class="mono">${esc(s.ep)}</b><span>seed</span><b>${esc(s.ep.match(/-s(\d+)$/)?.[1] || 'NOT RECORDED')}</b><span>opens tab</span><b>${esc(s.tab)}</b><span>opens at</span><b>${s.jump ? 'first ' + esc(s.jump) + ' event' : s.t != null ? 't = ' + s.t + ' s' : 'start of episode'}</b></div><div class="muted" style="margin:8px 0">${esc(s.expect)}</div><button class="btn primary" data-open="${s.n}">Open scenario</button></div>`).join('')}</div>`;
    root.onclick = (e) => {
      const b = e.target.closest('[data-open]'); if (b) open(SC.find((s) => s.n === +b.dataset.open));
      const m = e.target.closest('[data-seek]'); if (m) seek(+m.dataset.seek);
    };
    this.update();
  },
  update() {
    const ep = S.ep, s = ep && SC.find((x) => x.ep === ep.episode.id), el = $('dm-here'); if (!el) return;
    document.querySelectorAll('[id^="dm-"].card').forEach((c) => { c.style.outline = ''; });
    if (!ep) { el.innerHTML = ''; return; }
    if (s) { const c = $(`dm-${s.n}`); if (c) c.style.outline = '1px solid var(--cyan, #32b8ff)'; }
    el.innerHTML = `<div class="card"><div class="head"><span class="title">Key moments in the open episode</span><span class="muted mono">${esc(ep.episode.id)}${s ? ` · scenario ${s.n}` : ' · not one of the ten scenarios'}</span></div><div class="inline" style="flex-wrap:wrap;gap:8px">${KJ.map(([k, l]) => { const a = jumpTimes(ep, k); return `<span>${l}: ` + (a.length ? a.slice(0, 6).map((t) => `<a href="#" data-seek="${t}" style="color:#32b8ff" onclick="return false"><b>${fmt(t, 1)} s</b></a>`).join(' ') + (a.length > 6 ? ` +${a.length - 6}` : '') : '<span class="tag">none recorded</span>') + '</span>'; }).join('')}</div></div>`;
  },
};
