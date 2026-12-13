// SVG charts with a hover layer: time-series lines (crosshair + tooltip, click to seek),
// grouped bars with min-max whiskers, and a scatter. One y-axis per chart, always.
import { esc, fmt, showTip, hideTip } from './util.js';

const NS = 'http://www.w3.org/2000/svg';
const PAD = { l: 44, r: 14, t: 12, b: 26 };

function size(el) {
  return { w: Math.max(320, el.clientWidth || 900), h: Math.max(160, el.clientHeight || 260) };
}

function ticks(lo, hi, n = 5) {
  const span = hi - lo || 1, raw = span / n, mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => span / s <= n) || 10 * mag;
  const out = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(+v.toFixed(10));
  return out;
}

function extent(series, key = 'values') {
  let lo = Infinity, hi = -Infinity;
  series.forEach((s) => s[key].forEach((v) => { if (v != null && Number.isFinite(v)) { lo = Math.min(lo, v); hi = Math.max(hi, v); } }));
  return lo === Infinity ? [0, 1] : [lo, hi];
}

/**
 * Time-series chart.
 * opts: x (shared x array) | per-series s.x, series [{name, color, values, dash, width}],
 *       y [lo, hi] (auto if absent), refs [{y, label}], bands [{x0, x1, cls}],
 *       markers [{x, color, label}], cursor x, xLabel, yLabel, fmtY, onSeek(x)
 * Returns {setCursor(x)} so a playing time line only moves the cursor.
 */
export function lineChart(el, opts) {
  const { w, h } = size(el);
  const series = opts.series.filter((s) => s.values.some((v) => v != null));
  if (!series.length) { el.innerHTML = `<div class="chart-empty">${esc(opts.empty || 'No data')}</div>`; el._chart = null; return null; }
  const xs = series.map((s) => s.x || opts.x);
  const xlo = opts.xRange ? opts.xRange[0] : Math.min(...xs.map((a) => a[0]));
  const xhi = opts.xRange ? opts.xRange[1] : Math.max(...xs.map((a) => a[a.length - 1]));
  let [ylo, yhi] = opts.y || extent(series);
  (opts.refs || []).forEach((r) => { ylo = Math.min(ylo, r.y); yhi = Math.max(yhi, r.y); });
  if (!opts.y) { const pad = (yhi - ylo) * 0.08 || 0.1; ylo = Math.max(opts.yMin ?? -Infinity, ylo - pad); yhi += pad; }
  const X = (v) => PAD.l + ((v - xlo) / (xhi - xlo || 1)) * (w - PAD.l - PAD.r);
  const Y = (v) => h - PAD.b - ((v - ylo) / (yhi - ylo || 1)) * (h - PAD.t - PAD.b);
  const fy = opts.fmtY || ((v) => fmt(v, yhi - ylo < 3 ? 2 : 0));
  let s = `<svg xmlns="${NS}" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">`;
  (opts.bands || []).forEach((b) => {
    s += `<rect class="chart-band ${b.cls || ''}" x="${X(b.x0)}" y="${PAD.t}" width="${Math.max(0, X(b.x1) - X(b.x0))}" height="${h - PAD.t - PAD.b}"/>`;
  });
  (opts.ribbons || []).forEach((r) => {
    let up = [], dn = [];
    const fl = () => { if (up.length > 1) s += `<path d="M${up.join('L')}L${dn.reverse().join('L')}Z" fill="${r.color}" opacity="${r.opacity ?? 0.22}"/>`; up = []; dn = []; };
    r.x.forEach((x, i) => { const a = r.lo[i], b = r.hi[i]; if (a == null || b == null || !Number.isFinite(a + b)) { fl(); return; } up.push(`${X(x).toFixed(1)},${Y(b).toFixed(1)}`); dn.push(`${X(x).toFixed(1)},${Y(a).toFixed(1)}`); });
    fl();
  });
  ticks(ylo, yhi).forEach((v) => {
    s += `<line class="chart-grid" x1="${PAD.l}" x2="${w - PAD.r}" y1="${Y(v)}" y2="${Y(v)}"/><text class="chart-axis" x="${PAD.l - 6}" y="${Y(v) + 3}" text-anchor="end">${fy(v)}</text>`;
  });
  ticks(xlo, xhi, Math.max(3, Math.floor(w / 110))).forEach((v) => {
    s += `<text class="chart-axis" x="${X(v)}" y="${h - 8}" text-anchor="middle">${fmt(v, 0)}</text>`;
  });
  if (opts.xLabel) s += `<text class="chart-axis" x="${w - PAD.r}" y="${h - 8}" text-anchor="end">${esc(opts.xLabel)}</text>`;
  if (opts.yLabel) s += `<text class="chart-axis" x="${PAD.l}" y="${PAD.t - 2}">${esc(opts.yLabel)}</text>`;
  (opts.refs || []).forEach((r) => {
    s += `<line class="chart-ref" x1="${PAD.l}" x2="${w - PAD.r}" y1="${Y(r.y)}" y2="${Y(r.y)}"/>`;
    if (r.label) s += `<text class="chart-label" x="${w - PAD.r - 4}" y="${Y(r.y) - 4}" text-anchor="end">${esc(r.label)}</text>`;
  });
  series.forEach((ser, k) => {
    const xa = xs[k];
    let d = '', pen = false;
    ser.values.forEach((v, i) => {
      if (v == null || !Number.isFinite(v)) { pen = false; return; }
      d += `${pen ? 'L' : 'M'}${X(xa[i]).toFixed(1)},${Y(v).toFixed(1)}`; pen = true;
    });
    s += `<path class="chart-line" d="${d}" stroke="${ser.color}" stroke-width="${ser.width || 2}" ${ser.dash ? `stroke-dasharray="${ser.dash}"` : ''} stroke-linejoin="round" ${ser.opacity ? `opacity="${ser.opacity}"` : ''}/>`;
  });
  (opts.markers || []).forEach((m) => {
    const cy = m.pos === 'bottom' ? h - PAD.b - 6 : m.y == null ? Y(yhi) + 6 : Y(m.y);
    s += `<circle cx="${X(m.x)}" cy="${cy}" r="4.5" fill="${m.color}" stroke="#070c13" stroke-width="1.5"/>`;
  });
  // direct labels at the right end when there are <= 4 series
  if (series.length <= 4 && !opts.noLabels) {
    const ends = series.map((ser, k) => {
      const i = ser.values.map((v, j) => (v == null ? -1 : j)).filter((j) => j >= 0).pop();
      return { ser, y: Y(ser.values[i]), x: X(xs[k][i]) };
    }).sort((a, b) => a.y - b.y);
    for (let i = 1; i < ends.length; i++) ends[i].y = Math.max(ends[i].y, ends[i - 1].y + 11);
    ends.forEach((e) => { s += `<text class="chart-label" x="${Math.min(e.x + 4, w - PAD.r)}" y="${e.y + 3}" text-anchor="${e.x > w - 80 ? 'end' : 'start'}">${esc(e.ser.name)}</text>`; });
  }
  s += `<line class="chart-cursor" x1="0" x2="0" y1="${PAD.t}" y2="${h - PAD.b}" style="display:none"/>`;
  s += `<line class="chart-cursor hov" x1="0" x2="0" y1="${PAD.t}" y2="${h - PAD.b}" style="display:none;stroke-dasharray:3 3"/>`;
  s += `<rect class="chart-hit" x="${PAD.l}" y="${PAD.t}" width="${w - PAD.l - PAD.r}" height="${h - PAD.t - PAD.b}"/></svg>`;
  el.innerHTML = s;
  const svg = el.querySelector('svg');
  const [cur, hov] = svg.querySelectorAll('.chart-cursor');
  const hit = svg.querySelector('.chart-hit');
  const xOf = (ev) => {
    const r = svg.getBoundingClientRect();
    return xlo + ((ev.clientX - r.left) * (w / r.width) - PAD.l) / (w - PAD.l - PAD.r) * (xhi - xlo);
  };
  hit.addEventListener('mousemove', (ev) => {
    const xv = xOf(ev);
    hov.style.display = ''; hov.setAttribute('x1', X(xv)); hov.setAttribute('x2', X(xv));
    let html = `<div class="k">${esc(opts.xLabel || 'x')} ${fmt(xv, 1)}</div>`;
    series.forEach((ser, k) => {
      const xa = xs[k];
      let best = -1, bd = Infinity;
      for (let i = 0; i < xa.length; i++) { const d = Math.abs(xa[i] - xv); if (d < bd) { bd = d; best = i; } }
      const v = best >= 0 && bd <= (opts.snap ?? 2) ? ser.values[best] : null;
      html += `<div><span class="cdot" style="background:${ser.color}"></span>${esc(ser.name)} <b>${v == null ? '—' : fy(v)}</b></div>`;
    });
    if (opts.hoverExtra) html += opts.hoverExtra(xv) || '';
    showTip(html, ev.clientX, ev.clientY);
  });
  hit.addEventListener('mouseleave', () => { hov.style.display = 'none'; hideTip(); });
  if (opts.onSeek) { hit.style.cursor = 'pointer'; hit.addEventListener('click', (ev) => opts.onSeek(xOf(ev))); }
  const api = {
    setCursor(x) {
      if (x == null || x < xlo || x > xhi) { cur.style.display = 'none'; return; }
      cur.style.display = ''; cur.setAttribute('x1', X(x)); cur.setAttribute('x2', X(x));
    },
  };
  api.setCursor(opts.cursor);
  el._chart = api;
  return api;
}

/**
 * Grouped vertical bars. cats: category labels; groups [{name, color, values, lo, hi}].
 * Whiskers show lo-hi when given. Hover gives the exact numbers.
 */
export function barChart(el, { cats, groups, yLabel, fmtY = (v) => fmt(v, 1), refs = [] }) {
  const { w, h } = size(el);
  let hi = 0;
  groups.forEach((g) => (g.hi || g.values).forEach((v) => { if (v != null) hi = Math.max(hi, v); }));
  refs.forEach((r) => { hi = Math.max(hi, r.y); });
  hi = hi * 1.08 || 1;
  const Y = (v) => h - PAD.b - (v / hi) * (h - PAD.t - PAD.b);
  const cw = (w - PAD.l - PAD.r) / cats.length, gap = 2, bw = Math.max(3, Math.min(34, (cw * 0.78) / groups.length - gap));
  let s = `<svg xmlns="${NS}" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">`;
  ticks(0, hi).forEach((v) => {
    s += `<line class="chart-grid" x1="${PAD.l}" x2="${w - PAD.r}" y1="${Y(v)}" y2="${Y(v)}"/><text class="chart-axis" x="${PAD.l - 6}" y="${Y(v) + 3}" text-anchor="end">${fmtY(v)}</text>`;
  });
  if (yLabel) s += `<text class="chart-axis" x="${PAD.l}" y="${PAD.t - 2}">${esc(yLabel)}</text>`;
  refs.forEach((r) => { s += `<line class="chart-ref" x1="${PAD.l}" x2="${w - PAD.r}" y1="${Y(r.y)}" y2="${Y(r.y)}"/>`; });
  cats.forEach((c, i) => {
    const x0 = PAD.l + i * cw + (cw - groups.length * (bw + gap)) / 2;
    groups.forEach((g, k) => {
      const v = g.values[i];
      if (v == null) return;
      const x = x0 + k * (bw + gap), y = Y(Math.max(0, v)), bh = Math.max(1, h - PAD.b - y);
      s += `<path data-i="${i}" data-k="${k}" class="bar" d="M${x},${y + bh} V${y + Math.min(4, bh)} q0,-4 4,-4 H${x + bw - 4} q4,0 4,4 V${y + bh} Z" fill="${g.color}"/>`;
      if (g.lo && g.hi && g.lo[i] != null) {
        const cx = x + bw / 2;
        s += `<line x1="${cx}" x2="${cx}" y1="${Y(g.lo[i])}" y2="${Y(g.hi[i])}" stroke="#cfe3f5" stroke-opacity=".7"/><line x1="${cx - 3}" x2="${cx + 3}" y1="${Y(g.hi[i])}" y2="${Y(g.hi[i])}" stroke="#cfe3f5" stroke-opacity=".7"/>`;
      }
    });
    s += `<text class="chart-axis" x="${PAD.l + i * cw + cw / 2}" y="${h - 8}" text-anchor="middle">${esc(c)}</text>`;
  });
  s += '</svg>';
  el.innerHTML = s;
  el.querySelectorAll('.bar').forEach((b) => {
    b.addEventListener('mousemove', (ev) => {
      const i = +b.dataset.i, g = groups[+b.dataset.k];
      const range = g.lo && g.lo[i] != null ? ` <span class="k">[${fmtY(g.lo[i])}–${fmtY(g.hi[i])}]</span>` : '';
      showTip(`<div class="k">${esc(cats[i])}</div><span class="cdot" style="background:${g.color}"></span>${esc(g.name)} <b>${fmtY(g.values[i])}</b>${range}`, ev.clientX, ev.clientY);
    });
    b.addEventListener('mouseleave', hideTip);
  });
}

/** Scatter with an identity line; points [{x, y, color, label}]. */
export function scatter(el, { points, xLabel, yLabel, lo = 0, hi = 1.2, onClick }) {
  const { w, h } = size(el);
  const X = (v) => PAD.l + ((v - lo) / (hi - lo)) * (w - PAD.l - PAD.r);
  const Y = (v) => h - PAD.b - ((v - lo) / (hi - lo)) * (h - PAD.t - PAD.b);
  let s = `<svg xmlns="${NS}" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">`;
  ticks(lo, hi).forEach((v) => {
    s += `<line class="chart-grid" x1="${PAD.l}" x2="${w - PAD.r}" y1="${Y(v)}" y2="${Y(v)}"/><text class="chart-axis" x="${PAD.l - 6}" y="${Y(v) + 3}" text-anchor="end">${fmt(v, 1)}</text><text class="chart-axis" x="${X(v)}" y="${h - 8}" text-anchor="middle">${fmt(v, 1)}</text>`;
  });
  s += `<line class="chart-ref" x1="${X(lo)}" y1="${Y(lo)}" x2="${X(hi)}" y2="${Y(hi)}"/>`;
  s += `<text class="chart-axis" x="${w - PAD.r}" y="${h - 18}" text-anchor="end">${esc(xLabel)}</text><text class="chart-axis" x="${PAD.l}" y="${PAD.t - 2}">${esc(yLabel)}</text>`;
  points.forEach((p, i) => { s += `<circle data-i="${i}" cx="${X(p.x)}" cy="${Y(p.y)}" r="6" fill="${p.color}" stroke="#070c13" stroke-width="2"/>`; });
  s += '</svg>';
  el.innerHTML = s;
  el.querySelectorAll('circle').forEach((c) => {
    const p = points[+c.dataset.i];
    c.style.cursor = onClick ? 'pointer' : '';
    c.addEventListener('mousemove', (ev) => showTip(p.label, ev.clientX, ev.clientY));
    c.addEventListener('mouseleave', hideTip);
    if (onClick) c.addEventListener('click', () => onClick(p));
  });
}

/** Horizontal bars as HTML rows: items [{label, value, color, note}]. */
export function hbars(el, items, fmtV = (v) => String(v)) {
  const max = Math.max(1, ...items.map((i) => i.value));
  el.innerHTML = items.length ? items.map((i) => `<div class="hb" title="${esc(i.note || '')}"><span class="lab">${esc(i.label)}</span><span class="tr"><i style="width:${(100 * i.value) / max}%;background:${i.color || 'var(--cyan)'}"></i></span><span class="v">${fmtV(i.value)}</span></div>`).join('')
    : '<div class="note">None.</div>';
}
