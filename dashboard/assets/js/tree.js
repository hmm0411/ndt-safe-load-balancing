// Tree view of the topology (like the old Dual View): controllers on top, every switch fixed in a
// row below, a line from the switch to the controller that owns it. A migration slides the line to
// the new owner; dots run along the lines (Packet-In). twin=true: the Digital Twin panel.
import { Topology } from './topology.js';
import { S, recentExec, decisionAt } from './store.js';
import { ctlColor, fmt } from './util.js';

const NS = 'http://www.w3.org/2000/svg';
const TOP = 50, BOX_H = 74, GAP = 120, ROW = 34, MAXDOTS = 120, TRAVEL = 1.3;
const mk = (tag, a = {}, p = null) => {
  const e = document.createElementNS(NS, tag);
  Object.entries(a).forEach(([k, v]) => e.setAttribute(k, v));
  if (p) p.appendChild(e);
  return e;
};

export class TreeTopology extends Topology {
  constructor(host, ep, cb = {}) {
    super(host, ep, cb);
    this.twin = !!cb.twin;
    const ns = ep.switches.length;
    this.rows = ns > 12 ? 2 : 1;
    const num = (sid) => Number(String(sid).replace(/\D/g, '')) || 0;
    const order = ep.switches.map((_, j) => j).sort((x, y) => num(ep.switches[x]) - num(ep.switches[y]));
    this.rank = []; order.forEach((j, r) => { this.rank[j] = r; });
    this.y0 = TOP + BOX_H + GAP;
    const H = this.y0 + (this.rows - 1) * ROW + 30;
    this.svg.setAttribute('viewBox', `0 0 ${this.W} ${H}`);
    this.ovl.firstChild.setAttribute('height', H - TOP - BOX_H - 10);
    const first = this.sw[0] ? this.sw[0].g : this.ovl;
    this.lineG = mk('g'); this.svg.insertBefore(this.lineG, first);
    this.dotG = mk('g'); this.svg.insertBefore(this.dotG, first);
    this.candG = mk('g', {}, this.svg);
    this.cdotG = mk('g'); this.svg.insertBefore(this.cdotG, first);
    this.cdots = []; this.cacc = ep.controllers.map(() => Math.random()); this.res = [];
    this.lines = ep.switches.map(() => mk('line', { 'stroke-linecap': 'round' }, this.lineG));
    this.X = []; this.Y = []; this.own = []; this.prev = []; this.tx = []; this.ax = []; this.hot = []; this.wd = [];
    this.rate = []; this.dots = []; this.pulse = ep.switches.map(() => 0); this.acc = ep.switches.map(() => Math.random());
    this.ctl.forEach((c) => {
      c.g.querySelector('text').textContent = this.twin ? `Twin ${c.cid.toUpperCase()}` : `${c.cid.toUpperCase()} (Ryu)`;
    });
    this.last = 0; this.loop = this.loop.bind(this); requestAnimationFrame(this.loop);
  }

  pos(j) {
    const ns = this.ep.switches.length, per = Math.ceil(ns / this.rows);
    const r = this.rank[j], row = this.rows === 2 ? r % 2 : 0, idx = this.rows === 2 ? Math.floor(r / 2) : r;
    const step = (this.W - 40) / per;
    return [20 + step * (idx + 0.5), this.y0 + row * ROW];
  }

  drawArc(ex, t) { if (this.twin) this.arcG.innerHTML = ''; else super.drawArc(ex, t); }

  update(t) {
    super.update(t);
    const f = this.f, fc = this.fc, ex = recentExec(this.ep, t, S.set.migrationGlowS);
    this.sw.forEach((s, j) => {
      const [x, y] = this.pos(j), k = this.ep.controllers.indexOf(f.owner[j]);
      s.g.style.transform = `translate(${x}px,${y}px)`;
      this.X[j] = x; this.Y[j] = y; this.own[j] = k;
      if (this.prev[j] != null && this.prev[j] !== k && k >= 0) this.pulse[j] = 1;
      this.prev[j] = k;
      if (k >= 0) { this.tx[j] = this.ctl[k].x + this.ctl[k].w / 2; if (this.ax[j] == null) this.ax[j] = this.tx[j]; }
      this.hot[j] = !!(ex && ex.selected?.switch === s.sid);
      this.wd[j] = 1 + 2.5 * Math.sqrt(Math.max(0, f.swPps[j] || 0) / this.maxPps);
      this.rate[j] = f.swPps[j] || 0;
    });
    this.ctl.forEach((c, k) => {
      const sum = f.owner.reduce((a, o, j) => a + (o === c.cid ? f.swPps[j] || 0 : 0), 0);
      const tot = f.pps[c.cid] || 0;
      this.res[k] = tot - sum > 0.05 * tot ? tot - sum : 0;
    });
    if (this.twin) {
      this.ctl.forEach((c) => { c.sub.textContent = fc ? `Û ${fmt(fc.upper[c.cid])}` : '—'; });
      this.cand(t);
    }
    this.paint();
  }

  paint() {
    this.sw.forEach((s, j) => {
      const l = this.lines[j], k = this.own[j], p = this.pulse[j];
      if (k == null || k < 0) { l.style.display = 'none'; return; }
      const hot = this.hot[j] || p > 0.05, w = this.wd[j];
      l.style.display = '';
      l.setAttribute('x1', (this.ax[j] ?? this.tx[j]).toFixed(1)); l.setAttribute('y1', TOP + BOX_H);
      l.setAttribute('x2', this.X[j]); l.setAttribute('y2', this.Y[j]);
      l.setAttribute('stroke', hot ? '#ffffff' : ctlColor(this.ep, this.ep.controllers[k]));
      l.setAttribute('stroke-width', (hot ? w + 1.5 : w).toFixed(2));
      l.setAttribute('stroke-opacity', hot ? 0.95 : 0.5);
      if (this.twin) l.setAttribute('stroke-dasharray', '5 4');
      if (p > 0.05) { s.c.setAttribute('stroke', '#fff'); s.c.setAttribute('stroke-width', (1.5 + 3 * p).toFixed(1)); }
    });
  }

  loop(ts) {
    if (!this.host.isConnected) return;
    requestAnimationFrame(this.loop);
    const dt = Math.min(0.1, (ts - this.last) / 1000 || 0); this.last = ts;
    if (!dt || !this.X.length) return;
    const k = 1 - Math.exp(-dt * 5);
    let moving = false;
    this.sw.forEach((s, j) => {
      if (this.tx[j] == null) return;
      if (Math.abs(this.tx[j] - this.ax[j]) > 0.3) { this.ax[j] += (this.tx[j] - this.ax[j]) * k; moving = true; } else this.ax[j] = this.tx[j];
      if (this.pulse[j] > 0) { this.pulse[j] = Math.max(0, this.pulse[j] - dt / 2); moving = true; }
    });
    const mode = S.set.flowMode || (S.set.flow === false ? 'off' : 'all');
    this.flow(dt, mode !== 'off');
    this.cflow(dt, mode === 'all');
    if (moving) this.paint();
  }

  flow(dt, on) {
    if (!on) { if (this.dots.length) { this.dots = []; this.dotG.innerHTML = ''; } return; }
    this.dots.forEach((d) => { d.t += dt / TRAVEL; });
    this.dots = this.dots.filter((d) => d.t < 1);
    this.sw.forEach((s, j) => {
      if (!(this.own[j] >= 0)) return;
      const r = this.rate[j] > 0.01 ? Math.min(6, 0.6 + 1.4 * Math.log10(1 + this.rate[j])) : 0;
      this.acc[j] += r * dt;
      while (this.acc[j] >= 1) { this.acc[j] -= 1; if (this.dots.length < MAXDOTS) this.dots.push({ j, t: 0 }); }
    });
    this.dotG.innerHTML = this.dots.map((d) => {
      const j = d.j, k = this.own[j];
      if (!(k >= 0)) return '';
      const u = 1 - d.t, x1 = this.ax[j] ?? this.tx[j], x = x1 + (this.X[j] - x1) * u, y = TOP + BOX_H + (this.Y[j] - TOP - BOX_H) * u;
      const col = ctlColor(this.ep, this.ep.controllers[k]), o = (0.2 + 0.8 * Math.sin(Math.PI * d.t)).toFixed(2);
      return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="2.6" ${this.twin ? `fill="none" stroke="${col}"` : `fill="${col}"`} opacity="${o}"/>`;
    }).join('');
  }

  cflow(dt, on) {
    if (!on) { if (this.cdots.length) { this.cdots = []; this.cdotG.innerHTML = ''; } return; }
    this.cdots.forEach((d) => { d.t += dt / TRAVEL; });
    this.cdots = this.cdots.filter((d) => d.t < 1);
    this.ctl.forEach((c, k) => {
      const r = this.res[k] > 1 ? Math.min(8, 0.6 + 1.4 * Math.log10(1 + this.res[k] / 5)) : 0;
      this.cacc[k] += r * dt;
      while (this.cacc[k] >= 1) {
        this.cacc[k] -= 1;
        if (this.cdots.length < MAXDOTS) this.cdots.push({ k, t: 0, dx: (Math.random() - 0.5) * 26 });
      }
    });
    const y1 = TOP + BOX_H, y0 = y1 + 56;
    const dots = this.cdots.map((d) => {
      const c = this.ctl[d.k], x = c.x + c.w / 2 + d.dx * (1 - d.t), y = y0 - (y0 - y1) * d.t;
      const col = ctlColor(this.ep, c.cid), o = (0.2 + 0.8 * Math.sin(Math.PI * d.t)).toFixed(2);
      const fl = this.twin ? `fill="none" stroke="${col}"` : `fill="${col}"`;
      return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="2.6" ${fl} opacity="${o}"/>`;
    }).join('');
    const ts = 'text-anchor="middle" fill="#9fb3c8" font-size="10" paint-order="stroke" stroke="#0b1520" stroke-width="3"';
    const lbl = this.ctl.map((c, k) => (this.res[k] > 1
      ? `<text class="pps-note" x="${c.x + c.w / 2}" y="${y0 + 13}" ${ts}>${Math.round(this.res[k])} pps not per-switch</text>` : '')).join('');
    this.cdotG.innerHTML = dots + lbl;
  }

  cand(t) {
    this.candG.innerHTML = '';
    const dec = decisionAt(this.ep, t), sel = dec?.selected;
    if (!sel || !sel.switch) return;
    const j = this.ep.switches.indexOf(sel.switch), dst = this.ctl.find((c) => c.cid === sel.dst);
    if (j < 0 || !dst || this.X[j] == null) return;
    const x1 = this.X[j], y1 = this.Y[j], x2 = dst.x + dst.w / 2, y2 = TOP + BOX_H;
    mk('path', { d: `M${x1},${y1} Q${(x1 + x2) / 2},${y2 + 20} ${x2},${y2 + 2}`, fill: 'none', stroke: '#22d3ee', 'stroke-width': 2.5, 'stroke-dasharray': '6 4' }, this.candG);
    const lab = mk('text', { x: (x1 + x2) / 2, y: y2 + 14, 'text-anchor': 'middle', fill: '#e9f1f8', 'font-size': 11, 'font-weight': 700 }, this.candG);
    lab.textContent = `what-if ${sel.switch}: ${String(sel.src).toUpperCase()} → ${String(sel.dst).toUpperCase()} · ${dec.status}`;
  }
}
