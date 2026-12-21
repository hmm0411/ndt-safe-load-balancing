// Feedback & Calibration: where each executed migration is in the feedback loop at time t, and where the
// episode is (warm-up, decision loop, post window). Timings follow configs/decision/closed_loop.yaml:
// the observed outcome is the mean of the first 5 Hard-Gate-valid snapshots taken at least 35 s after the
// transaction finished; only then is the margin m_U updated (method full) or left fixed.
import { esc, fmt } from '../util.js';

const SETTLE_S = 35;      // post_settle_seconds
const WINDOW = 5;         // post_window_valid_snapshots
const POST_S = 45;        // post window at the end of an episode (run_campaign_episode.py --post-window)
const STEPS = ['Transaction', 'Settle 35 s', 'Observe 5 snapshots', 'Feedback'];

export const PROG_CSS = `.pg{display:flex;gap:3px;margin-bottom:3px}.pg i{flex:1;height:7px;border-radius:2px;background:#26384b}
.pg i.on{background:#35d39b}.pg i.now{background:#f3c24f}.pg i.bad{background:#ff6b6b}.pgt{font-size:11.5px}
.ph{position:relative;display:flex;height:22px;border-radius:5px;overflow:hidden;font-size:11px;font-weight:700}
.ph span{display:flex;align-items:center;justify-content:center;color:#0b1520;white-space:nowrap;overflow:hidden}
.ph .cur{position:absolute;top:-2px;bottom:-2px;width:2px;background:#fff;box-shadow:0 0 0 1px #000}`;

const rel = (ep, iso) => {
  const s = ep.episode?.workload_started_at;
  return iso && s ? (Date.parse(iso) - Date.parse(s)) / 1000 : null;
};

function bar(k, now, bad) {
  return `<div class="pg">${STEPS.map((s, i) => `<i class="${bad && i === k - 1 ? 'bad' : i < k - (now ? 1 : 0) ? 'on' : i === k - 1 && now ? 'now' : ''}" title="${s}"></i>`).join('')}</div>`;
}
const cell = (k, now, text, bad = false) => `${bar(k, now, bad)}<div class="pgt">${k ? `<b>${k}/4 ${STEPS[k - 1]}</b> · ` : ''}${text}</div>`;

/** HTML of the progress cell of executed decision d at time t. */
export function progressAt(ep, d, t) {
  if (t < d.t) return cell(0, false, `starts at t = ${fmt(d.t, 1)} s`);
  const dur = d.transaction?.duration_s, tEnd = dur == null ? null : d.t + dur;
  if (tEnd == null || t < tEnd) return cell(1, true, dur == null ? 'running' : `running ${fmt(t - d.t, 1)} / ${fmt(dur, 1)} s`);
  if (d.status === 'RESTORED' || d.status === 'FAILED') return cell(1, false, `${esc(d.status)}: rolled back, so no outcome and no feedback`, true);
  const ap = d.actual_post;
  const settleEnd = rel(ep, ap?.not_before) ?? tEnd + SETTLE_S;
  if (t < settleEnd) return cell(2, true, `waiting for the load to settle ${fmt(t - tEnd, 0)} / ${fmt(settleEnd - tEnd, 0)} s`);
  if (!ap) {
    return cell(3, true, ep.live ? 'observing (the observed outcome is not exposed by the API in LIVE)'
      : 'observing valid snapshots; the window did not complete before the episode ended, so no outcome was recorded');
  }
  const F = ep.frames, times = (ap.snapshot_ids || []).map((id) => F.t[F.snapshot_id.indexOf(id)]).filter((x) => x != null).sort((a, b) => a - b);
  const need = times.length, seen = times.filter((x) => x <= t + 1e-6).length;
  if (seen < need) return cell(3, true, `${seen} / ${need} valid snapshots observed`);
  const fb = d.margin_feedback;
  let txt = `observed U_dst ${fmt(ap.u_dst)} vs predicted ${fmt(d.selected?.pred_dst)}`;
  if (ap.confounded) txt += ' · m_U not updated: another migration disturbed the window';
  else if (fb && fb.covered != null) txt += ` · m_U updated (${fb.covered ? 'covered' : 'missed'}${fb.margin?.value != null ? ', now ' + fmt(fb.margin.value, 4) : ''})`;
  else if (fb) txt += ' · margin fixed in this method, no update';
  else if (['static', 'threshold', 'forecast_only'].includes(ep.episode?.method)) txt += ` · method ${esc(ep.episode.method)} has no margin, nothing to update`;
  return cell(4, false, txt);
}

/** Time at which the observed outcome of d is in (step 4 above), or null when it never is. */
export function outcomeTime(ep, d) {
  const ap = d.actual_post, dur = d.transaction?.duration_s;
  if (!ap || dur == null || d.status === 'RESTORED' || d.status === 'FAILED') return null;
  const tEnd = d.t + dur, settleEnd = rel(ep, ap.not_before) ?? tEnd + SETTLE_S;
  const F = ep.frames, times = (ap.snapshot_ids || []).map((id) => F.t[F.snapshot_id.indexOf(id)]).filter((x) => x != null);
  return Math.max(tEnd, settleEnd, ...times);
}

/** Phases of a recorded episode with the current time. */
export function phaseBar(ep, t) {
  if (!ep || ep.live) return '';
  const T = ep.duration || ep.episode.duration_s || 1, w = ep.episode.warmup_s || 0, end = Math.max(w, (ep.episode.duration_s || T) - POST_S);
  const seg = [['Warm-up (dry run)', 0, w, '#8ea3b9'], ['Decision loop (migrations allowed)', w, end, '#35d39b'], ['Post window (outcomes only)', end, T, '#32b8ff']];
  const name = seg.find(([, a, b]) => t >= a && t < b)?.[0] || 'Episode ended';
  return `<div class="card"><div class="head"><span class="title">Episode progress</span><span class="muted">t = ${fmt(t, 1)} / ${fmt(T, 0)} s · now: <b>${name}</b></span></div>`
    + `<div class="ph">${seg.map(([n, a, b, c]) => `<span style="width:${(100 * (b - a)) / T}%;background:${c}" title="${n}: ${fmt(a, 0)}-${fmt(b, 0)} s">${n}</span>`).join('')}<i class="cur" style="left:${Math.min(100, (100 * t) / T)}%"></i></div>`
    + '<div style="margin-top:6px;font-size:12px">Each migration below goes through 4 steps: transaction → settle 35 s → mean of 5 valid snapshots → margin feedback. The progress column shows the step reached at the current time.</div></div>';
}
