// Shared helpers: DOM, formatting, fetching, CSV and a small Markdown renderer.

export const $ = (id) => document.getElementById(id);

export function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function fmt(v, d = 2) {
  const n = Number(v);
  return v == null || v === '' || !Number.isFinite(n) ? '—' : n.toFixed(d);
}

export const pct = (v, d = 1) => (v == null ? '—' : `${fmt(100 * v, d)}%`);

export async function getJSON(url) {
  const r = await fetch(url, { cache: 'no-store' });
  if (!r.ok) throw new Error(`HTTP ${r.status} ${url}`);
  return r.json();
}

export async function getText(url) {
  const r = await fetch(url, { cache: 'no-store' });
  if (!r.ok) throw new Error(`HTTP ${r.status} ${url}`);
  return r.text();
}

export function parseCSV(text) {
  const rows = [];
  let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.length > 1 || row[0] !== '') rows.push(row);
      row = [];
    } else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  const head = rows.shift() || [];
  return rows.map((r) => Object.fromEntries(head.map((k, i) => [k, r[i] ?? ''])));
}

/** Last index i with arr[i] <= x (arr ascending), or -1. */
export function bisect(arr, x) {
  let lo = 0, hi = arr.length - 1, ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (arr[mid] <= x) { ans = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return ans;
}

const CTL_VARS = ['--c1', '--c2', '--c3', '--c4', '--c5', '--c6', '--c7', '--c8'];
export function ctlColor(ep, cid) {
  const i = Math.max(0, (ep?.controllers || []).indexOf(cid));
  return getComputedStyle(document.documentElement).getPropertyValue(CTL_VARS[i % 8]).trim();
}

/** Status class of a utilization: ok < warn <= bad (U >= 1 is overload). */
export function uClass(u, warn = 0.8) {
  if (u == null) return '';
  return u >= 1 ? 'bad' : u >= warn ? 'warn' : 'ok';
}

const STATUS = {
  COMMITTED: 'ok', NO_RISK: 'ok', RESTORED: 'warn', DEFERRED: 'warn', NO_SAFE_ACTION: 'warn',
  FAILED: 'bad', INVALID_SNAPSHOT: 'bad', ONE_SHOT_DONE: '', RANK_UNAVAILABLE: 'warn',
};
export const statusClass = (s) => STATUS[s] ?? '';

export const upper = (s) => String(s ?? '').toUpperCase();

/** Tiny Markdown: headings, pipe tables, lists, paragraphs, **bold**, `code`. */
export function md(text) {
  const inline = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`(.+?)`/g, '<code>$1</code>');
  const lines = String(text || '').split(/\r?\n/);
  let html = '', i = 0;
  while (i < lines.length) {
    const l = lines[i];
    if (/^#{1,3} /.test(l)) {
      const n = l.match(/^#+/)[0].length;
      html += `<h${n}>${inline(l.slice(n + 1))}</h${n}>`; i++;
    } else if (l.trim().startsWith('|')) {
      const block = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) block.push(lines[i++]);
      const cells = (r) => r.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      const body = block.filter((r, k) => !(k === 1 && /^[\s|:-]+$/.test(r)));
      html += '<table><thead><tr>' + cells(body[0]).map((c) => `<th>${inline(c)}</th>`).join('')
        + '</tr></thead><tbody>' + body.slice(1).map((r) => '<tr>' + cells(r).map((c) => `<td>${inline(c)}</td>`).join('') + '</tr>').join('')
        + '</tbody></table>';
    } else if (/^\s*[-*] /.test(l)) {
      html += '<ul>';
      while (i < lines.length && /^\s*[-*] /.test(lines[i])) html += `<li>${inline(lines[i++].replace(/^\s*[-*] /, ''))}</li>`;
      html += '</ul>';
    } else if (l.trim() === '') i++;
    else {
      const p = [];
      while (i < lines.length && lines[i].trim() !== '' && !/^(#|\||\s*[-*] )/.test(lines[i])) p.push(lines[i++]);
      html += `<p>${inline(p.join(' '))}</p>`;
    }
  }
  return html;
}

let tipEl = null;
export function showTip(html, x, y) {
  if (!tipEl) { tipEl = document.createElement('div'); tipEl.className = 'tip'; document.body.appendChild(tipEl); }
  tipEl.innerHTML = html;
  tipEl.style.display = 'block';
  const w = tipEl.offsetWidth, h = tipEl.offsetHeight;
  tipEl.style.left = `${Math.min(window.innerWidth - w - 8, x + 14)}px`;
  tipEl.style.top = `${Math.min(window.innerHeight - h - 8, y + 14)}px`;
}
export function hideTip() { if (tipEl) tipEl.style.display = 'none'; }

export function load(key, dflt) {
  try { const v = localStorage.getItem(key); return v == null ? dflt : { ...dflt, ...JSON.parse(v) }; } catch (_) { return dflt; }
}
export function save(key, v) { try { localStorage.setItem(key, JSON.stringify(v)); } catch (_) { /* private mode */ } }
