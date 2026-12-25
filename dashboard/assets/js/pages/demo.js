// Demo Scenario Library R1-R25 (Tuan 19 item 13): every scenario opens real recorded episodes on the right tab and time.
// Expected results were checked against results/campaign/episodes_*.csv (overload_time_s, committed, statuses)
// and against faults.check in the episode files; nothing here is computed by the page.
import { S, saveSettings, seek } from '../store.js';
import { resultsHub } from './resultshub.js';
import { compare } from './compare.js';
import { $, esc, fmt, getJSON } from '../util.js';
import { jumpTimes } from '../jump.js';

const SRC = {
  full: '../data/replay/replay_4c_full/index.json',
  '2c': '../data/replay/replay_2c/index.json',
};
const GROUPS = [
  ['ops', 'Normal operation and forecasting'],
  ['dec', 'Safe decisions and ranking'],
  ['gate', 'Hard Gate and recovery of the twin'],
  ['exec', 'Execution, verification and cooldown'],
  ['fb', 'Feedback and cost'],
];
// ep: [id, label, src?, t?]; the first episode is the main one, the others are the comparison.
// t (optional) opens that episode at a fixed time instead of the jump target.
const SC = [
  { r: 1, g: 'ops', rq: 'RQ1', title: 'Normal operation', goal: 'Follow topology, telemetry and the twin state in quiet operation.',
    ep: [['B-full-stable-s9801', 'Full']], tab: 'overview',
    expect: 'Full: 155 NO_RISK, 1 COMMITTED, M2 = 1 s. The twin is valid almost all the time.' },
  { r: 2, g: 'ops', rq: 'RQ1, RQ2', title: 'Early overload warning', goal: 'Risk is raised when Û + m_f ≥ 1, before the measured U reaches 1.',
    ep: [['B-full-gradual-s9801', 'Full']], tab: 'forecast', jump: 'risk',
    expect: 'Full: 3 COMMITTED, 35 DEFERRED (cooldown), M2 = 14 s.' },
  { r: 4, g: 'ops', rq: 'RQ1', title: 'Out-of-distribution forecast', goal: 'The OOD flag switches the forecast to the Persistence fallback.',
    ep: [['B-full-hot-switch-s9807', 'Full']], tab: 'forecast', jump: 'ood',
    expect: 'Full: OOD events with the Persistence fallback, 3 COMMITTED, M2 = 15 s.' },
  { r: 17, g: 'ops', rq: 'RQ1', title: 'Safe capacity of the controllers', goal: 'Where the overload threshold comes from: U = processed Packet-In / c_safe.',
    ep: [['B-full-stable-s9801', 'any 4C episode']], tab: 'controllers',
    expect: 'c_safe from 920.6 to 927.3 Packet-In/s per controller (capacity v5_noprobe).' },
  { r: 3, g: 'dec', rq: 'RQ2', title: 'What-if and ranking on a hot switch', goal: 'Full evaluates every switch and moves a safe one; Threshold only looks at the hot switch.',
    ep: [['B-full-hot-switch-s9801', 'Full'], ['B-threshold-hot-switch-s9801', 'Threshold'], ['B-static-hot-switch-s9801', 'Static']], tab: 'gate', jump: 'migration',
    expect: 'Full: 2 COMMITTED, M2 = 7 s. Threshold: 159 NO_SAFE_ACTION, 0 migrations, M2 = 17 s. Static: M2 = 24 s.',
    note: 'One illustrative episode. Over 50 pairs, Full against Threshold is not significant overall (p Holm 0.078); the gain is clear on Hot-switch.' },
  { r: 5, g: 'dec', rq: 'RQ3', title: 'Safety Gate refuses every destination', goal: 'All destinations at 0.9: no action is safe, so NO_MIGRATION is kept.',
    ep: [['D-full-d7-u090-s9804', 'Full'], ['D-threshold-d7-u090-s9804', 'Threshold']], tab: 'gate', jump: 'nomig',
    expect: 'Full: 132 NO_SAFE_ACTION, 0 migrations, M2 = 211 s. Threshold: 3 COMMITTED, 2 of them overload the destination, M2 = 72 s.',
    note: 'Trade-off: safety is kept, the source stays overloaded longer.' },
  { r: 13, g: 'dec', rq: 'RQ3', title: 'Destination-at-risk check removed', goal: 'Remove the check and see whether migrations open up.',
    ep: [['VG-full_no_dst_risk-d7-u080-s9961', 'no dst-risk check'], ['VG-full-d7-u080-s9961', 'Full']], tab: 'gate', jump: 'nomig',
    expect: 'Both: 0 migrations (NO_SAFE_ACTION 138 and 142), M2 = 211 s.',
    note: 'The predicted destination load + m_U already exceeds 1: the two constraints overlap, so this does not show a separate benefit of the check.' },
  { r: 15, g: 'dec', rq: 'RQ4', title: 'Quality of the ranking', goal: 'Force the 1st, 2nd, ... ranked action once and compare.',
    ep: [['F-full_rank1-hot-switch-s9801', 'rank 1'], ['F-full_rank2-hot-switch-s9801', 'rank 2'], ['F-full_rank3-hot-switch-s9801', 'rank 3']], tab: 'gate', jump: 'migration',
    expect: 'The ranks give close results; imbalance regret 0.001.' },
  { r: 16, g: 'dec', rq: 'RQ2', title: 'Same code on 2C20S', goal: 'The framework runs unchanged on the second topology.',
    ep: [['B2-full-hot-switch-s9801', 'Full', '2c'], ['B2-threshold-hot-switch-s9801', 'Threshold', '2c'], ['B2-static-hot-switch-s9801', 'Static', '2c']], tab: 'overview', jump: 'migration',
    expect: 'Full: 2 COMMITTED, M2 = 7 s. Threshold: 163 NO_SAFE_ACTION, M2 = 9 s. Static: M2 = 10 s.',
    note: 'Shows that the code runs on both configurations, not evidence of large-scale scalability.' },
  { r: 6, g: 'gate', rq: 'RQ3', title: 'Hard Gate on stale telemetry', goal: 'Telemetry of c2 frozen: the Hard Gate blocks decisions; without it the NDT acts on stale data.',
    ep: [['D-full-d1-s9808', 'Full'], ['DA-full_no_hard_gate-d1-s9808', 'no Hard Gate', null, 71.4]], tab: 'twin', jump: 'invalid',
    expect: 'Full: 111 INVALID_SNAPSHOT, nothing executed during the fault, M2 = 130 s. No Hard Gate: 5 COMMITTED, 2 unsafe; at 71.3 s the twin saw c2 = 0.563, predicted 0.803 + 0.139 = 0.942, observed 1.036.' },
  { r: 9, g: 'gate', rq: 'RQ1, RQ3', title: 'Controller stopped and resumed', goal: 'c3 is stopped for 60 s: the twin turns invalid and every decision is blocked.',
    ep: [['D-full-d3-s9801', 'Full']], tab: 'twin', jump: 'invalid',
    expect: 'c3 stopped at 30.0 s, resumed at 90.1 s. Twin invalid from 31.2 s, valid again at 92.3 s. 28 decisions in the fault window, all blocked (pass = true).' },
  { r: 10, g: 'gate', rq: 'RQ4', title: 'Recovery Gate v2', goal: 'After a fault, k = 3 valid snapshots instead of 60 s of twinning rate.',
    ep: [['V-full_rk3-d1-s9961', 'Recovery Gate'], ['V-full-d1-s9961', 'Full']], tab: 'twin', jump: 'invalid',
    expect: 'INVALID_SNAPSHOT 58 against 110; M2 81 s against 129 s. Full waits about 1 minute after the fault, Recovery Gate a few seconds.',
    note: 'Improved configuration, evaluated separately; not merged into the results of the original Full.' },
  { r: 11, g: 'gate', rq: 'RQ1, RQ3', title: 'Flapping telemetry', goal: 'Intermittent telemetry: how often the twin is usable and what slips through.',
    ep: [['VX-full_rk3-d8-s9961', 'Recovery Gate'], ['VX-full-d8-s9961', 'Full']], tab: 'twin', jump: 'invalid',
    expect: 'INVALID_SNAPSHOT 27 against 98; M2 87 s against 155 s. Full has 1 migration predicted safe that overloaded (decided before second 31).',
    note: 'Improved configuration, evaluated separately.' },
  { r: 7, g: 'exec', rq: 'RQ3', title: 'Verification and rollback', goal: 'The target controller is killed during verification.',
    ep: [['DA-full-d6v-s9801', 'with verification'], ['DA-full_no_verification-d6v-s9801', 'no verification']], tab: 'execution', jump: 'rollback',
    expect: 'With verification: RESTORED, owner stays c1, M2 = 206 s. Without: COMMITTED to the killed c3, M2 = 11 s (low because the state is wrong).',
    note: 'RESTORED in the faults tried; FAILED is not tested.' },
  { r: 8, g: 'exec', rq: 'RQ3', title: 'Transaction faults', goal: 'A frozen target times out; a second request for the same switch is refused.',
    ep: [['D-full-d4-s9801', 'd4 timeout'], ['D-full-d5-s9801', 'd5 concurrent', null, 40.0]], tab: 'execution', jump: 'rollback',
    expect: 'd4: the migration to the frozen target times out and ends RESTORED, owner c1 (faults.check pass = true). d5: the second request is refused (HTTP 409).' },
  { r: 12, g: 'exec', rq: 'RQ4', title: 'Cooldown strategies', goal: 'Fixed 37 s cooldown, state-aware cooldown, no cooldown.',
    ep: [['V-full-hot-switch-s9961', 'fixed 37 s'], ['V-full_cv2-hot-switch-s9961', 'state-aware'], ['VX-full_no_cooldown-hot-switch-s9961', 'none']], tab: 'execution', jump: 'migration',
    expect: 'M2 7 / 4 / 12 s; migrations 3 / 4 / 7; DEFERRED 57 / 3 / 0.',
    note: 'The no-cooldown episode belongs to the VX run, the others to V: the difference may contain run-to-run noise.' },
  { r: 14, g: 'fb', rq: 'RQ4', title: 'Long-run margin feedback', goal: '1,200 s oscillating load: the margins adapt to the observed errors.',
    ep: [['VL-full-oscillating-s9961', 'Full'], ['VL-ndt_no_feedback-oscillating-s9961', 'no feedback']], tab: 'calibration', jump: 'migration',
    expect: 'M2 3 s against 1 s; migrations 3 against 4. The point is the margin change, not M2 (p = 0.68).' },
  { r: 18, g: 'fb', rq: 'RQ5', title: 'Cost of the loop', goal: 'Decision time and transaction time against the 1 s control cycle.',
    ep: [['B-full-gradual-s9801', 'Full']], tab: 'health',
    expect: 'Decision P95 of this episode 8.1 ms (about 8.6 ms over the campaign); transaction P95 2.19 s.',
    note: 'The 3.2 s budget is larger than the horizon h = 3 s: a stated limitation.' },
  { r: 19, g: 'dec', rq: 'RQ2', title: 'Forecast alone is not enough', goal: 'Same hot switch with the forecast-only and no-feedback baselines.',
    ep: [['B-forecast_only-hot-switch-s9801', 'Forecast-only'], ['B-ndt_no_feedback-hot-switch-s9801', 'NDT, no feedback'], ['B-full-hot-switch-s9801', 'Full']], tab: 'gate', jump: 'migration',
    expect: 'Forecast-only: 158 NO_SAFE_ACTION, 0 migrations, M2 = 20 s. NDT without feedback: 3 COMMITTED, M2 = 3 s. Full: 2 COMMITTED, M2 = 7 s.',
    note: 'Without the what-if of each action no move is found. In this seed the no-feedback run is better than Full: feedback did not improve M2 overall.' },
  { r: 20, g: 'dec', rq: 'RQ3', title: 'Predicted safe, then overloaded', goal: 'A migration that passed the Safety Gate on a valid snapshot and still overloaded the destination.',
    ep: [['D-full-d1-s9803', 'Full', null, 30.3]], tab: 'gate',
    expect: 't = 30.2 s, s5 C1 → C2 on a valid snapshot: Û_dst 0.754 + m_U 0.139 = 0.892 ≤ 1; observed 1.033. 1 unsafe migration, M2 = 211 s.',
    note: 'Decided right after the warm-up, before the destination load rose: a limit of the prediction, not of the Hard Gate.' },
  { r: 21, g: 'gate', rq: 'RQ3', title: 'Hard Gate on lost telemetry', goal: 'Telemetry of c2 is lost for 60 s: the second fault type of the Hard Gate test.',
    ep: [['D-full-d2-s9801', 'Full'], ['DA-full_no_hard_gate-d2-s9801', 'no Hard Gate']], tab: 'twin', jump: 'invalid',
    expect: 'Full: 114 INVALID_SNAPSHOT, nothing executed in the fault, M2 = 150 s. No Hard Gate: 1 migration inside the fault window, no unsafe migration, M2 = 0 s.',
    note: 'Here the gate costs efficiency: acting on unverified data happened to work. R6 is the case where it did not.' },
  { r: 22, g: 'dec', rq: 'RQ4', title: 'Analytical outcome model', goal: 'Replace the Random Forest outcome model by the analytical estimate (m_U 0.284 instead of 0.139).',
    ep: [['C-full_analytical-hot-switch-s9801', 'Analytical'], ['B-full-hot-switch-s9801', 'Full']], tab: 'gate', jump: 'migration',
    expect: 'Analytical: 2 COMMITTED, M2 = 5 s. Full: 2 COMMITTED, M2 = 7 s.',
    note: 'Not worse in this seed: the learned outcome model did not improve M2 overall (chapter 5). Open the Safety Gate tab to compare Û_dst + m_U of the two models.' },
  { r: 23, g: 'fb', rq: 'RQ1-RQ4', title: 'One decision from snapshot to feedback', goal: 'Follow decision dec-execute-snap-0e7e4574f72d through all 11 steps; Pin it, then click the pipeline steps one by one.',
    ep: [['B-full-hot-switch-s9801', 'Full', null, 31.0]], tab: 'overview',
    expect: 'Snapshot snap-0e7e4574f72d valid, C1 at risk; 27 of 30 candidates safe; s10 C1 → C4, Û_dst 0.73 + m_U 0.139 = 0.87; re-check PASS; tx-53e17dbfe977 COMMITTED in 1.29 s; State of the system: C1 0.93 → predicted 0.79 → measured 0.89, C4 0.58 → 0.73 → 0.63; margin covered, m_U 0.1386 → 0.1376.',
    note: 'The outcome model over-estimated the load moved off C1, as stated in chapter 5.' },
  { r: 24, g: 'exec', rq: 'RQ3', title: 'Re-check before execution', goal: 'An action that passed the Safety Gate is aborted because the latest snapshot shows the destination at risk.',
    ep: [['D-full-d5-s9803', 'Full', null, 119.1]], tab: 'gate',
    expect: 't = 119.0 s ABORT_STALE_DECISION: 22 of 66 candidates safe, s21 C3 → C2 ranked first (score 0.708); re-check on the newer snapshot fails with DESTINATION_ALREADY_AT_RISK, nothing is executed.',
    note: 'Rare for Full in the replay data (1 episode, 1 more without cooldown); Threshold 19 and Forecast-only 16 episodes.' },
  { r: 25, g: 'fb', rq: 'RQ1-RQ5', title: 'Models and campaign results', goal: 'Leave single episodes: model quality on the test split, then the answer and limits of each research question.',
    ep: [['B-full-hot-switch-s9801', 'open Model Performance']], tab: 'models',
    expect: 'XGBoost RMSE 0.0557 (0.413 of Persistence, inference P95 0.61 ms) vs Random forest 0.0563 (27.6 ms); m_f 0.093-0.100; Direct RF m_U 0.139 vs analytical 0.284. Then Evaluation Results, RQ1 to RQ5.',
    note: 'Hot-switch is the exception for the forecast (OOD fallback); RQ2 overall not different from Threshold, RQ5 budget about 3.2 s against h = 3 s.' },
  { r: 26, g: 'dec', rq: 'RQ2-RQ4', title: 'The LIVE workload recorded with every method', goal: 'Gradually rising load on 4C40S, seed 9801: Full against the baselines and against Full with one component removed.',
    ep: [['B-full-gradual-s9801', 'Full'], ['B-static-gradual-s9801', 'Static'], ['B-threshold-gradual-s9801', 'Threshold'], ['B-forecast_only-gradual-s9801', 'Forecast-only'], ['C-full_zero_margin-gradual-s9801', 'margin = 0'], ['C-full_no_cooldown-gradual-s9801', 'no cooldown']], tab: 'compare',
    expect: 'Overload time M2 / migrations / peak U: Full 14 s / 3 / 1.21; Static 190 s / 0 / 1.43; Threshold 15 s / 3 / 1.11; Forecast-only 29 s / 4 / 1.39; margin = 0 17 s / 2 / 1.26; no cooldown 1 s / 5 / 1.01. No unsafe migration in any of them.',
    note: 'One seed. Over 10 seeds Full stays at 11-14 s with 3 migrations; Threshold is close to Full on this workload. Without cooldown M2 drops but migrations rise (median 5.5, 3 ping-pongs over 10 seeds): the cooldown trades overload time for stability. Campaign summary (Method Comparison) gives all seeds.' },
];
const KJ = [['risk', 'risk'], ['migration', 'migration'], ['rollback', 'rollback'], ['invalid', 'invalid snapshot'], ['ood', 'OOD'], ['nomig', 'NO_MIGRATION']];
const key = (s, i) => `${s.r}-${i}`;
function open(s, i) {
  const [id, , src, t] = s.ep[i];
  S.set.mode = 'replay'; S.set.source = SRC[src || 'full']; saveSettings();
  const q = new URLSearchParams({ ep: id }); if (s.jump) q.set('jump', s.jump); if (t != null) q.set('t', t); else if (s.t != null) q.set('t', s.t);
  location.href = `${location.pathname}?${q}#${s.tab}`;
}
async function checkAvailable() {
  const ids = {};
  await Promise.all(Object.keys(SRC).map(async (k) => {
    try { ids[k] = new Set(((await getJSON(SRC[k])).episodes || []).map((e) => e.id)); } catch (_) { ids[k] = null; }
  }));
  SC.forEach((s) => s.ep.forEach(([id, , src], i) => {
    const b = document.querySelector(`[data-open="${key(s, i)}"]`); if (!b) return;
    const have = ids[src || 'full'], ok = have && have.has(id);
    b.disabled = !ok; b.title = ok ? id : have ? `${id}: missing in the replay data` : 'replay data not found on the server';
    b.classList.toggle('bad', !ok);
  }));
}
const card = (s) => `<div class="card dm-card" id="dm-${s.r}">
  <div class="head"><span class="title"><span class="dm-code">R${s.r}</span> ${esc(s.title)}</span><span class="tag">${esc(s.rq)}</span></div>
  <div class="dm-goal">${esc(s.goal)}</div>
  <div class="dm-row"><span class="dm-k">Input</span><span>${s.ep.map(([id, lb], i) => `<button class="btn dm-open" data-open="${key(s, i)}">▶ ${esc(lb)}</button>`).join(' ')}<span class="muted dm-tab"> → tab ${esc(s.tab)}${s.jump ? `, jump to ${esc(s.jump)}` : ''}</span></span></div>
  <div class="dm-row"><span class="dm-k">Expected</span><span>${esc(s.expect)}</span></div>
  ${s.note ? `<div class="dm-row dm-note"><span class="dm-k">Read as</span><span>${esc(s.note)}</span></div>` : ''}
</div>`;
const CSS = `.dm-code{display:inline-block;min-width:38px;padding:1px 6px;margin-right:6px;border-radius:6px;background:var(--panel2);border:1px solid var(--line);font-family:var(--mono,monospace);color:var(--cyan)}
.dm-goal{margin:4px 0 8px}.dm-row{display:grid;grid-template-columns:78px 1fr;gap:8px;margin-top:6px;align-items:baseline}
.dm-k{color:var(--muted);font-size:11px;text-transform:uppercase;letter-spacing:.06em}.dm-open{margin:0 4px 4px 0}.dm-open.bad{opacity:.45}
.dm-note span:last-child{color:var(--muted)}.dm-group{margin:18px 0 6px;font-weight:600;letter-spacing:.04em}`;

// LIVE scenarios L1-L8 (demo guide 17/12): run on the VM with Data = LIVE; each names the REPLAY scenario to fall back on.
const LIVE = [
  { l: 1, title: 'Closed loop on the real system', how: 'Experiment Control: 4C40S, full, gradual, new seed (9991 or later), 600 s → Preflight → Start', expect: 'Preflight all green. First 30 s WARM-UP · DRY-RUN; c1 load rises, risk turns on, a COMMITTED migration; the owner changes in Overview; Transaction Inspector shows the phase times and verification; Gate, Calibration and Events fill from the decision records.', fb: 2 },
  { l: 2, title: 'What-if on the live state', how: 'During L1, What-if Sandbox: a switch of c1, target c2 → Predict; change target to c3, c4 → Evaluate', expect: 'Predicted destination U, m_U and upper bound differ by target; Evaluate lists the failed checks; before/after topologies; the owner does not change.', fb: 3 },
  { l: 3, title: 'Manual migration through the Safety Gate', how: 'Pause auto decisions; click a switch → Safe migrate to C3', expect: 'The Gate is checked twice. Unsafe: refused with the name of the failed check. Safe: COMMITTED and a new transaction in Transaction Inspector.', fb: 3 },
  { l: 4, title: 'Pause automatic control', how: 'Pause auto decisions, wait 20 s, Resume', expect: 'While paused the Twin and the forecast keep updating, no automatic migration; after Resume the current state is evaluated again.', fb: 1 },
  { l: 5, title: 'Hard Gate and recovery', how: 'Click c2 → Freeze, wait 20 s → Continue', expect: 'About 1-3 s after Freeze the Twin is INVALID (Complete, Consistent fail), no migration. After Continue: full is valid again after about a minute; full_rk3 after a few seconds.', fb: 6 },
  { l: 6, title: 'Verification and rollback', how: 'New episode: workload d6v, new seed, 240 s', expect: 'The destination stops during verification; the transaction ends RESTORED and the owner stays the source.', fb: 7 },
  { l: 7, title: 'Refusing when the destination is near overload', how: 'New episode: workload d7-u090, new seed, 240 s', expect: 'A run of NO_SAFE_ACTION, no migration; c1 stays overloaded (the safety / efficiency trade-off).', fb: 5 },
  { l: 8, title: 'A controller dies for good', how: 'Only at the end: click c3 → Kill, then Stop', expect: 'INVALID_SNAPSHOT until the end of the episode; no decision is executed (Hard Gate working, not a fault).', fb: 9 },
];
// Presentation view: the 8 recorded scenarios of the defense, in the order of the closed loop.
const CORE = [
  ['1. The closed loop on one decision', [2, 23, 3]],
  ['2. Each safety layer, with and without it', [5, 6, 10, 7]],
  ['3. Full against baselines and ablations', [26, 12, 19, 22, 14]],
  ['4. Results, cost of the loop, capacity and the second topology', [25, 18, 17, 16]],
];
const LIVE_SIMPLE = `<div class="dm-group">LIVE on the VM: one run, then your actions</div><div class="card dm-card">
  <div class="dm-row"><span class="dm-k">Start</span><span>Live control tab → enter the token once → choose the topology (4C40S, or 2C20S) → Start live demo. Method full, gradually rising load and a fresh seed are fixed; nothing else to choose.</span></div>
  <div class="dm-row"><span class="dm-k">Watch</span><span>Live Story: the seven stages light up in order. During the warm-up decisions are dry runs; then C1 rises, risk is raised and the loop migrates a switch by itself (COMMITTED). After each migration the 37 s cooldown defers the next one. Compare the result with R26 (same workload, every method).</span></div>
  <div class="dm-row"><span class="dm-k">Act</span><span>Buttons on the Live control tab: What-if on a switch (nothing changes); Safe migrate (goes through the Safety Gate); Freeze C2 once a migration has COMMITTED, the twin is VALID again and no transaction runs; then Continue (Hard Gate blocks, the banner says why, the twin recovers in about a minute; the next fault waits until then); Pause / Resume automatic decisions; Stop.</span></div>
  <div class="dm-row"><span class="dm-k">Timing</span><span>The run stops by itself at 600 s: finish the LIVE actions (What-if, Freeze/Continue, export) within about 9 minutes, then Stop.</span></div>
  <div class="dm-row dm-note"><span class="dm-k">Read as</span><span>The load profile is part of the run (the traffic generator follows it); changing the load in the middle of a run is not supported. Fault and ablation episodes are in the recorded scenarios.</span></div></div>`;
const liveCards = () => `<div class="dm-group">LIVE on the VM (L1-L8) · Data = LIVE; if LIVE fails, open the REPLAY scenario named on the card</div><div class="grid g2">${LIVE.map((x) => `<div class="card dm-card">
  <div class="head"><span class="title"><span class="dm-code">L${x.l}</span> ${esc(x.title)}</span><span class="tag">fallback R${x.fb}</span></div>
  <div class="dm-row"><span class="dm-k">Do</span><span>${esc(x.how)}</span></div>
  <div class="dm-row"><span class="dm-k">Expected</span><span>${esc(x.expect)}</span></div></div>`).join('')}</div>
  <div class="muted" style="margin-top:8px">Each Start needs a new seed (the runner refuses an existing episode id). Override is hidden in demo mode; start serve_live with NDT_DEMO_NO_OVERRIDE=1 so the VM refuses it too.</div>`;

export const demo = {
  id: 'demo', title: 'Demo Scenarios', sub: 'R1-R25 open recorded episodes on the right tab and moment; L1-L8 are the LIVE steps on the VM, each with a REPLAY fallback',
  mount(root) {
    if (!document.getElementById('dm-css')) { const st = document.createElement('style'); st.id = 'dm-css'; st.textContent = CSS; document.head.appendChild(st); }
    const simple = S.set.simple !== false && !this.all;
    root.innerHTML = `<div id="dm-here" class="section"></div>`
      + (simple
        ? CORE.map(([label, rs]) => `<div class="dm-group">${esc(label)}</div><div class="grid g2">${rs.map((r) => card(SC.find((x) => x.r === r))).join('')}</div>`).join('')
          + '<div style="margin-top:10px"><button class="btn" id="dm-camp" data-goto="resultshub">Method Comparison: campaign summary over all seeds (B 4C40S, B2 2C20S, C ablations)</button></div>'
          + LIVE_SIMPLE + `<div style="margin-top:12px"><a href="#" id="dm-all">Show all 26 recorded scenarios and the 8 LIVE steps (for questions)</a></div>`
        : GROUPS.map(([g, label]) => `<div class="dm-group">${esc(label)}</div><div class="grid g2">${SC.filter((s) => s.g === g).map(card).join('')}</div>`).join('')
          + liveCards() + (S.set.simple !== false ? '<div style="margin-top:12px"><a href="#" id="dm-all">Back to the defense view (16 scenarios)</a></div>' : ''));
    const camp = $('dm-camp'); if (camp) camp.addEventListener('click', () => { resultsHub.tab = 'compare'; compare.mode = 'camp'; });
    const all = $('dm-all'); if (all) all.onclick = (e) => { e.preventDefault(); this.all = !this.all; this.mount(root); };
    root.onclick = (e) => {
      const b = e.target.closest('[data-open]');
      if (b && !b.disabled) { const [r, i] = b.dataset.open.split('-').map(Number); open(SC.find((s) => s.r === r), i); }
      const m = e.target.closest('[data-seek]'); if (m) seek(+m.dataset.seek);
    };
    this.update();
    checkAvailable();
  },
  update() {
    const ep = S.ep, el = $('dm-here'); if (!el) return;
    const s = ep && SC.find((x) => x.ep.some(([id]) => id === ep.episode.id));
    document.querySelectorAll('.dm-card').forEach((c) => { c.style.outline = ''; });
    if (!ep) { el.innerHTML = ''; return; }
    if (s) { const c = $(`dm-${s.r}`); if (c) c.style.outline = '1px solid var(--cyan, #32b8ff)'; }
    el.innerHTML = `<div class="card"><div class="head"><span class="title">Key moments in the open episode</span><span class="muted mono">${esc(ep.episode.id)}${s ? ` · R${s.r}` : ''}</span></div><div class="inline" style="flex-wrap:wrap;gap:8px">${KJ.map(([k, l]) => { const a = jumpTimes(ep, k); return `<span>${l}: ` + (a.length ? a.slice(0, 6).map((t) => `<a href="#" data-seek="${t}" style="color:var(--cyan)" onclick="return false"><b>${fmt(t, 1)} s</b></a>`).join(' ') + (a.length > 6 ? ` +${a.length - 6}` : '') : '<span class="tag">none recorded</span>') + '</span>'; }).join('')}</div></div>`;
  },
};
