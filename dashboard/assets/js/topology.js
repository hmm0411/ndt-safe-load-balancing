// Topology view for any number of controllers: controllers in a row, each switch sits in the
// column of the controller that owns it (moves when ownership changes), dot area ~ its
// Packet-In rate. The last executed migration is drawn as an arc between controllers.
import { S, frameAt, forecastAt, recentExec, decisionAt } from './store.js';
import { ctlColor, esc, fmt, uClass, showTip, hideTip } from './util.js';

const NS = 'http://www.w3.org/2000/svg';
const TOP = 50, BOX_H = 74, CELL = 26;
let W = 760;
const STATUS_COL = { ok: 'var(--green)', warn: 'var(--yellow)', bad: 'var(--red)' };
const EXEC_COL = { COMMITTED: 'var(--green)', RESTORED: 'var(--yellow)', FAILED: 'var(--red)' };

function el(tag, attrs = {}, parent = null) {
  const e = document.createElementNS(NS, tag);
  Object.entries(attrs).forEach(([k, v]) => e.setAttribute(k, v));
  if (parent) parent.appendChild(e);
  return e;
}

export class Topology {
  constructor(host, ep, { onCtl, onSw, twin } = {}) {
    this.ep = ep; this.host = host; this.onCtl = onCtl; this.onSw = onSw; this.twin = !!twin;
    const N = ep.controllers.length, ns = ep.switches.length;
    W = Math.max(600, N * 190);
    this.W = W;
    this.cw = W / N;
    this.cols = Math.max(2, Math.floor((this.cw - 18) / CELL));
    let maxOwned = Math.ceil(ns / N);
    ep.frames.owner.forEach((row) => {
      const cnt = new Array(N).fill(0);
      row.forEach((k) => { if (k >= 0) cnt[k]++; });
      maxOwned = Math.max(maxOwned, ...cnt);
    });
    this.H = TOP + BOX_H + 26 + Math.ceil(maxOwned / this.cols) * CELL + 14;
    this.maxPps = Math.max(1, ...ep.frames.sw_pps.flat().filter((v) => v != null));
    host.innerHTML = '';
    const svg = el('svg', { viewBox: `0 0 ${W} ${this.H}`, role: 'img', 'aria-label': 'Controllers and the switches they own' });
    host.appendChild(svg);
    this.svg = svg;
    this.arcG = el('g', {}, svg);
    this.ctl = ep.controllers.map((cid, k) => {
      const x = k * this.cw + 8, w = this.cw - 16;
      const g = el('g', { class: 'ctl', 'data-c': cid }, svg);
      el('rect', { class: 'box', x, y: TOP, width: w, height: BOX_H, rx: 8, fill: '#0b1520', stroke: ctlColor(ep, cid), 'stroke-width': 1.5 }, g);
      const name = el('text', { x: x + 10, y: TOP + 18, fill: '#cfe3f5', 'font-size': 12, 'font-weight': 800 }, g);
      name.textContent = cid.toUpperCase();
      const val = el('text', { x: x + 10, y: TOP + 44, fill: '#e9f1f8', 'font-size': 20, 'font-weight': 900 }, g);
      const sub = el('text', { x: x + w - 10, y: TOP + 18, fill: '#8ea3b9', 'font-size': 10, 'text-anchor': 'end' }, g);
      el('rect', { x: x + 10, y: TOP + 54, width: w - 20, height: 8, rx: 4, fill: '#07101a', stroke: '#1c2c3e' }, g);
      const bar = el('rect', { x: x + 10, y: TOP + 54, width: 0, height: 8, rx: 4 }, g);
      const one = el('line', { x1: x + 10 + (w - 20) / 1.3, x2: x + 10 + (w - 20) / 1.3, y1: TOP + 50, y2: TOP + 66, stroke: '#efbd55', 'stroke-dasharray': '2 2' }, g);
      const up = el('line', { y1: TOP + 51, y2: TOP + 65, stroke: '#a78bfa', 'stroke-width': 2.5 }, g);
      const risk = el('text', { x: x + w - 10, y: TOP + 44, 'font-size': 10, 'font-weight': 800, 'text-anchor': 'end' }, g);
      g.addEventListener('click', (ev) => this.onCtl && this.onCtl(cid, ev));
      g.addEventListener('mousemove', (ev) => showTip(this.ctlTip(cid), ev.clientX, ev.clientY));
      g.addEventListener('mouseleave', hideTip);
      return { cid, x, w, g, val, sub, bar, up, risk, one };
    });
    this.sw = ep.switches.map((sid, j) => {
      const g = el('g', { class: 'sw', 'data-s': sid }, svg);
      const c = el('circle', { cx: 0, cy: 0, r: 6, stroke: '#070c13', 'stroke-width': 1.5 }, g);
      const t = el('text', { x: 0, y: 3, 'font-size': 8, 'text-anchor': 'middle', fill: '#06111a', 'font-weight': 800 }, g);
      t.textContent = sid.replace(/^s/, '');
      g.addEventListener('click', (ev) => this.onSw && this.onSw(sid, ev));
      g.addEventListener('mousemove', (ev) => showTip(this.swTip(j), ev.clientX, ev.clientY));
      g.addEventListener('mouseleave', hideTip);
      return { sid, g, c, t };
    });
    this.ovl = el('g', { style: 'display:none' }, svg);
    el('rect', { class: 'ovl', x: 2, y: TOP + BOX_H + 8, width: W - 4, height: this.H - TOP - BOX_H - 10, rx: 10 }, this.ovl);
    const ot = el('text', { x: W / 2, y: TOP + BOX_H + 12 + (this.H - TOP - BOX_H) / 2, 'text-anchor': 'middle', fill: '#ff9c9c', 'font-size': 12, 'font-weight': 800 }, this.ovl);
    ot.textContent = 'Twin state INVALID (stale, incomplete or inconsistent): the Hard Gate blocks every decision';
    this.ovl.style.pointerEvents = 'none';
  }

  ctlTip(cid) {
    const f = this.f, fc = this.fc;
    if (!f) return '';
    const owned = f.owner.filter((o) => o === cid).length;
    return `<b>${cid.toUpperCase()}</b><div>U <b>${fmt(f.u[cid])}</b> · ${fmt(f.pps[cid], 0)} pps · c_safe ${fmt(this.ep.capacity[cid], 0)}</div>`
      + `<div>Response p95 ${fmt(f.rt[cid], 1)} ms · ${owned} switches</div>`
      + (fc ? `<div>Forecast Û ${fmt(fc.uHat[cid])} + m_f ${fmt(fc.margin[cid], 3)} = <b>${fmt(fc.upper[cid])}</b>${fc.ood[cid] ? ' · OOD→persistence' : ''}</div>` : '')
      + '<div class="k">Click for details</div>';
  }

  swTip(j) {
    const f = this.f;
    if (!f) return '';
    const cid = f.owner[j];
    return `<b>${this.ep.switches[j]}</b><div>owner ${cid ? cid.toUpperCase() : '—'} · ${fmt(f.swPps[j], 0)} pps</div>`
      + (cid && f.pps[cid] ? `<div>share of ${cid.toUpperCase()}: ${fmt((100 * (f.swPps[j] || 0)) / f.pps[cid], 1)}%</div>` : '');
  }

  update(t) {
    const ep = this.ep, f0 = frameAt(ep, t), fc = forecastAt(ep, t), dec = decisionAt(ep, t);
    // Left panel = what the controllers report (observed roles), right panel = ownership held by the Twin.
    const f = !this.twin && f0.obs ? { ...f0, owner: f0.obs } : f0;
    this.diff = f0.obs ? f0.owner.map((o, j) => f0.obs[j] !== o) : [];
    this.f = f; this.fc = fc;
    const risk = new Set(dec?.at_risk || []);
    this.ctl.forEach((c) => {
      const u = f.u[c.cid], cls = uClass(u, S.set.warnU), span = c.w - 20;
      c.val.textContent = u == null ? '—' : fmt(u);
      c.val.setAttribute('fill', STATUS_COL[cls] ? `${STATUS_COL[cls]}` : '#e9f1f8');
      const down = this.ep.live && S.live && S.live.reach && Date.now() - S.live.reachAt < 8000 && S.live.reach[c.cid] === false;
      c.sub.textContent = down ? 'NOT REACHABLE' : `${fmt(f.pps[c.cid], 0)} pps`;
      c.bar.setAttribute('width', Math.max(0, Math.min(1.3, u || 0) / 1.3 * span));
      c.bar.setAttribute('fill', STATUS_COL[cls] || '#35d39b');
      const up = fc?.upper[c.cid];
      if (up != null) { const x = c.x + 10 + Math.min(1.3, up) / 1.3 * span; c.up.setAttribute('x1', x); c.up.setAttribute('x2', x); c.up.style.display = ''; } else c.up.style.display = 'none';
      c.risk.textContent = down ? 'DOWN' : (risk.has(c.cid) ? 'AT RISK' : '');
      c.risk.setAttribute('fill', down ? '#d0393f' : 'var(--orange)');
      c.g.classList.toggle('sel', S.sel.ctl === c.cid);
    });
    const slot = new Array(ep.controllers.length).fill(0);
    const ex = recentExec(ep, t, S.set.migrationGlowS);
    // LIVE: the scale was fixed from the first snapshot (tiny) and the dots grew huge; keep it growing with the data, floor 150 pps
    if (ep.live) this.maxPps = Math.max(this.maxPps, 150, ...f.swPps.filter((v) => v > 0));
    this.sw.forEach((s, j) => {
      const cid = f.owner[j], k = ep.controllers.indexOf(cid);
      const n = slot[Math.max(0, k)]++;
      const x = (k < 0 ? 0 : k * this.cw) + 9 + CELL / 2 + (n % this.cols) * CELL + (this.cw - 18 - this.cols * CELL) / 2;
      const y = TOP + BOX_H + 26 + Math.floor(n / this.cols) * CELL;
      s.g.style.transform = `translate(${x}px,${y}px)`;
      const r = (ep.live ? 4 : 5) + (ep.live ? 3.5 : 6) * Math.min(1, Math.sqrt(Math.max(0, f.swPps[j] || 0) / this.maxPps));
      s.c.setAttribute('r', r.toFixed(1));
      s.c.setAttribute('fill', k < 0 ? '#3b4d61' : ctlColor(ep, cid));
      s.t.style.display = r > 8.5 ? '' : 'none';
      const hot = ex && ex.selected?.switch === s.sid;
      const bad = this.diff[j];  // observed owner differs from the Twin's
      s.c.setAttribute('stroke', hot ? '#fff' : bad ? '#ff6b6b' : '#070c13');
      s.c.setAttribute('stroke-width', hot ? 3 : bad ? 3 : 1.5);
      s.g.classList.toggle('sel', S.sel.sw === s.sid);
    });
    if (!this.placed) {   // first placement without the move animation
      this.placed = true;
      this.sw.forEach((s) => { s.g.style.transition = 'none'; });
      this.svg.getBoundingClientRect();
      requestAnimationFrame(() => this.sw.forEach((s) => { s.g.style.transition = ''; }));
    }
    this.drawArc(ex, t);
    this.ovl.style.display = f.valid === false ? '' : 'none';
  }

  drawArc(ex, t) {
    this.arcG.innerHTML = '';
    if (!ex || !ex.selected) return;
    const a = this.ctl.find((c) => c.cid === ex.selected.src), b = this.ctl.find((c) => c.cid === ex.selected.dst);
    if (!a || !b) return;
    const x1 = a.x + a.w / 2, x2 = b.x + b.w / 2, col = EXEC_COL[ex.status] || 'var(--cyan)';
    const fade = 1 - Math.min(1, (t - ex.t) / S.set.migrationGlowS) * 0.6;
    const g = el('g', { opacity: fade.toFixed(2) }, this.arcG);
    el('path', { d: `M${x1},${TOP - 2} Q${(x1 + x2) / 2},${TOP - 46} ${x2},${TOP - 2}`, fill: 'none', stroke: col, 'stroke-width': 2.5, 'marker-end': 'url(#arrowhead)' }, g);
    const defs = el('defs', {}, g);
    const m = el('marker', { id: 'arrowhead', viewBox: '0 0 10 10', refX: 8, refY: 5, markerWidth: 7, markerHeight: 7, orient: 'auto-start-reverse' }, defs);
    el('path', { d: 'M0,0 L10,5 L0,10 z', fill: col }, m);
    const lab = el('text', { x: (x1 + x2) / 2, y: TOP - 28, 'text-anchor': 'middle', fill: '#e9f1f8', 'font-size': 11, 'font-weight': 700 }, g);
    lab.textContent = `${ex.selected.switch}: ${ex.selected.src.toUpperCase()} → ${ex.selected.dst.toUpperCase()} · ${ex.status} (t=${fmt(ex.t, 0)} s)`;
  }
}

export const TOPO_LEGEND = (ep) => `<div class="legend">${ep.controllers.map((c) => `<span class="lg"><i style="background:${ctlColor(ep, c)}"></i>${esc(c.toUpperCase())} and its switches</span>`).join('')}`
  + '<span class="lg"><i style="background:#a78bfa;border-radius:1px;width:3px"></i>forecast upper bound Û+m_f</span>'
  + '<span class="lg"><i style="background:#efbd55;border-radius:1px;width:3px"></i>U = 1</span>'
  + '<span class="lgnote">Dot area ~ the switch\'s Packet-In rate. A switch moves to another column when its owner changes; the arc marks the last executed migration.</span></div>';
