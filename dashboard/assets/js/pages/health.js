// System Health: what the recording says about the twin data, the forecast service, the decision loop and the transactions.
// CPU, memory and API latency are not recorded in replay; in LIVE this page only shows the connection state it can observe.
import { S } from '../store.js';
import { $, esc, fmt, pct, upper } from '../util.js';

const NR = '<span class="tag">NOT RECORDED</span>';
const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
const p95 = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.ceil(0.95 * s.length) - 1)]; };
const share = (a) => { const v = a.filter((x) => x != null); return v.length ? v.filter(Boolean).length / v.length : null; };

export const health = {
  id: 'health', title: 'System Health', sub: 'Twin data, forecast service, decision loop and transactions, from the recording',
  mount(root) {
    const ep = S.ep, f = ep.frames, F = ep.forecast, C = ep.controllers;
    const after = f.t.map((t, i) => i).filter((i) => f.t[i] >= (ep.episode.warmup_s || 0));
    const pick = (a) => after.map((i) => a?.[i]);
    let longest = 0, run = 0, runs = 0;
    f.t.forEach((t, i) => { if (f.valid[i] === false) { run++; if (run === 1) runs++; longest = Math.max(longest, run); } else run = 0; });
    const w0 = ep.episode.warmup_s || 0, dec = ep.decisions.filter((d) => d.t >= w0), tms = dec.map((d) => (typeof d.timing_ms === 'number' ? d.timing_ms : d.timing_ms?.total)).filter((x) => typeof x === 'number');
    const st = {}; dec.forEach((d) => { st[d.status] = (st[d.status] || 0) + 1; });
    const tx = (ep.exec || []).map((d) => d.transaction?.duration_s).filter((x) => typeof x === 'number');
    const ood = C.map((c) => F.ood[c].filter(Boolean).length), nF = F.t.length;
    const sts = {}; C.forEach((c) => (F.status?.[c] || []).forEach((s) => { sts[s] = (sts[s] || 0) + 1; }));
    const L = S.live, live = S.set.mode === 'live';
    const card = (t, body, note = '') => `<div class="card"><div class="head"><span class="title">${t}</span></div>${body}${note ? `<div class="muted" style="margin-top:6px">${note}</div>` : ''}</div>`;
    const kv = (rows) => `<div class="kv">${rows.map(([k, v]) => `<span>${k}</span><b>${v}</b>`).join('')}</div>`;
    root.innerHTML = `<div class="grid g2">`
      + card('Twin data (after warm-up)', kv([['snapshot valid', pct(share(pick(f.valid)))], ['fresh', pct(share(pick(f.fresh)))], ['complete', pct(share(pick(f.complete)))], ['consistent', pct(share(pick(f.consistent)))], ['twinning rate (mean)', f.twinning_rate ? pct(mean(pick(f.twinning_rate).filter((x) => x != null))) : NR], ['Quality Score (mean)', f.quality_score ? fmt(mean(pick(f.quality_score).filter((x) => x != null)), 3) : NR], ['invalid intervals / longest', `${runs} / ${longest} s`], ['snapshot age, jitter, collection time', NR]]), 'Valid = fresh and complete and consistent (Hard Gate). The score components are not stored in replay.')
      + card('Forecast service', kv([['model', esc(F.model_version || 'NOT RECORDED')], ['forecasts recorded', nF], ...C.map((c, k) => [`${upper(c)} OOD fallback`, `${ood[k]} of ${nF}`]), ['status values seen', Object.keys(sts).length ? Object.entries(sts).map(([k, v]) => `${esc(k)} x${v}`).join(', ') : NR], ['inference latency', NR]]))
      + card('Decision loop', kv([['decisions after warm-up', dec.length], ['status counts', Object.entries(st).map(([k, v]) => `${esc(k)} x${v}`).join(', ') || '—'], ['decision time mean / P95', tms.length ? `${fmt(mean(tms), 2)} / ${fmt(p95(tms), 2)} ms` : NR], ['decision time max', tms.length ? fmt(Math.max(...tms), 2) + ' ms' : NR], ['auto decision enabled', NR]]), 'Same rule as results/campaign (decision_p95_ms): decisions taken at t ≥ warm-up.')
      + card('Transactions', kv([['executed', (ep.exec || []).length], ['committed / restored / failed', ['COMMITTED', 'RESTORED', 'FAILED'].map((s) => (ep.exec || []).filter((d) => d.status === s).length).join(' / ')], ['duration mean / P95 / max', tx.length ? `${fmt(mean(tx), 2)} / ${fmt(p95(tx), 2)} / ${fmt(Math.max(...tx), 2)} s` : NR], ['per-state timestamps', NR]]))
      + card('Controllers (load)', `<table><thead><tr><th>controller</th><th class="num">U mean</th><th class="num">U max</th><th class="num">time with U ≥ 1</th><th class="num">Packet-In mean (pps)</th></tr></thead><tbody>${C.map((c) => { const u = pick(f.u[c]).filter((x) => x != null), p = pick(f.pps?.[c]).filter((x) => x != null); const t1 = u.filter((x) => x >= 1).length; return `<tr><td><b>${upper(c)}</b></td><td class="num">${fmt(mean(u))}</td><td class="num">${fmt(Math.max(...u))}</td><td class="num">${t1} of ${u.length} samples</td><td class="num">${p.length ? fmt(mean(p), 0) : '—'}</td></tr>`; }).join('')}</tbody></table>`, 'After warm-up, as in results/campaign. Controller connectivity, CPU and memory are not stored in replay.')
      + card('Connection (LIVE)', kv([['mode', live ? 'LIVE' : 'REPLAY'], ['API reachable', live ? (L?.ok ? 'yes' : '<span class="tag bad">NO</span>') : 'not applicable in replay'], ['last response', live && L?.lastOk ? fmt((Date.now() - L.lastOk) / 1000, 0) + ' s ago' : '—'], ['orchestrator version, CPU, RAM, API latency', NR]]), 'In LIVE the dashboard only knows what the API answers. Fields the API does not return are shown as NOT RECORDED.')
      + card('Services (LIVE)', '<div id="hl-svc" class="muted">loading</div>') + card('Resource usage (recorded campaign)', '<div id="hl-res" class="muted">loading</div>')
      + `</div><div class="card section"><div class="head"><span class="title">Colour and status guide</span></div><div class="muted"><span class="tag" style="border-color:#35d39b;color:#35d39b">green</span> OK, PASS, COMMITTED, VALID · <span class="tag" style="border-color:#f3c24f;color:#f3c24f">yellow</span> warning, RESTORED, predicted risk, SKIPPED · <span class="tag" style="border-color:#ff6b6b;color:#ff6b6b">red</span> FAIL, overload, INVALID, DISCONNECTED · <span class="tag" style="border-color:#6f849b;color:#6f849b">grey</span> NOT RECORDED, UNKNOWN, not reached · <span class="tag" style="border-color:#32b8ff;color:#32b8ff">blue / purple</span> controller identity and forecast. A controller keeps one colour on every page.</div></div>`;
    this.extra();
  },
  async extra() {
    const svc = $('hl-svc'), res = $('hl-res');
    if (!svc || !res) return;
    const get = async (u) => { const r = await fetch(u, { cache: 'no-store' }); if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); };
    const row = (cells) => `<tr>${cells.map((c, i) => `<td${i ? ' class="num"' : ''}>${c}</td>`).join('')}</tr>`;
    if (S.set.mode !== 'live' || !S.live) svc.innerHTML = 'Shown in LIVE only: it reads GET /health and GET /api/v1/state from the running system. A replay has no service status.';
    else {
      try {
        const [h, st] = await Promise.all([get(`${S.live.base}/health`), get(`${S.live.base}/api/v1/state`).catch(() => null)]);
        const snap = {}; ((st && st.latest_snapshot && st.latest_snapshot.controllers) || []).forEach((c) => { snap[String(c.controller_id)] = c; });
        const rows = Object.entries(h.controllers || {}).map(([cid, v]) => {
          const sw = ((v && v.state && v.state.switches) || []).map((x) => `${esc(x.switch_id || 's' + x.dpid)} ${esc(x.role)}${x.connected ? '' : ' (disconnected)'}`).join(', ') || NR, c = snap[cid] || {};
          return row([upper(esc(cid)), v && v.reachable ? 'reachable' : '<span class="tag bad">NOT REACHABLE</span>', sw, typeof c.process_cpu_percent === 'number' ? fmt(c.process_cpu_percent, 1) : NR, typeof c.process_memory_rss_mb === 'number' ? fmt(c.process_memory_rss_mb, 1) : NR]);
        });
        svc.innerHTML = `<div class="kv"><span>orchestrator /health</span><b>${esc(h.status || 'NOT RECORDED')}</b></div><table><thead><tr><th>controller</th><th class="num">status</th><th class="num">switches and roles</th><th class="num">CPU (%)</th><th class="num">RSS (MB)</th></tr></thead><tbody>${rows.join('')}</tbody></table><div class="muted" style="margin-top:6px">From GET /health and the latest snapshot. CPU is the controller process CPU as reported by its telemetry.</div>`;
      } catch (e) { svc.innerHTML = `${NR} <span class="muted">${esc(String(e.message || e))}</span>`; }
    }
    try {
      const d = await get(`${S.set.results}campaign/V/resources.json`), m = (d.by_method_median || {}).full || {};
      const rows = Object.entries(m).filter(([k]) => k !== 'vm_load1').map(([k, v]) => row([esc(k.replace('_', ' ')), fmt(v.cpu_percent, 1), v.rss_mb ? fmt(v.rss_mb, 0) : NR]));
      const ld = m.vm_load1 && typeof m.vm_load1.cpu_percent === 'number' ? m.vm_load1.cpu_percent : null;
      res.innerHTML = `<table><thead><tr><th>process</th><th class="num">CPU (% of one core)</th><th class="num">RSS (MB)</th></tr></thead><tbody>${rows.join('')}</tbody></table><div class="muted" style="margin-top:6px">Campaign V, method full, median over episodes${ld == null ? '' : '; VM load average (1 min) ' + fmt(ld, 2)}. ${esc(d.note || '')} Disk usage is not recorded.</div>`;
    } catch (e) { res.innerHTML = `${NR} <span class="muted">results/campaign/V/resources.json could not be read (${esc(String(e.message || e))}); check the results path in Settings.</span>`; }
  },
  update() {},
};
