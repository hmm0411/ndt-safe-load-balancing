// Readable, one-screen layout (works only while "Compact: on"; Compact off gives back the previous layout).
// 1. Larger text everywhere for reading from a distance.
// 2. On the main tabs the cards are placed on a 6-column grid so the key cards fit one 1920x1080 screen, and the cards that
//    repeat what the Decision trace already says are folded into one "More on this tab" bar at the bottom.
// Nothing is deleted or recomputed: cards keep their place in the page code, they are only placed (CSS grid) or hidden.
import { S } from './store.js';
const $ = (i) => document.getElementById(i);
const L0 = ['overview', 'gate', 'controllers', 'forecast', 'execution', 'calibration', 'demo', 'evalv1', 'control'];
const T = (t) => `body.tidy:has(#nav button.active[data-page=${t}]) #page`;
const G = `:is(${L0.map(T).join(',')})`;
const F = G;
const CSS = `
body.tidy{font-size:14px}
body.tidy .muted,body.tidy .note,body.tidy .small,body.tidy .oc-l,body.tidy .field small{font-size:12.5px}
body.tidy .title{font-size:13px}
body.tidy table{font-size:13px}body.tidy th,body.tidy td{padding:6px 7px}
body.tidy .metric-box .label{font-size:12px}body.tidy .metric-box .value{font-size:24px}
body.tidy .tag{font-size:11.5px}body.tidy .pill{font-size:11.5px;padding:5px 9px}
body.tidy .btn{font-size:12.5px}body.tidy .select{font-size:13px}
body.tidy header{height:58px}body.tidy header h1{font-size:20px}body.tidy .header-sub{font-size:12px}
body.tidy .sbar{font-size:12.5px}
body.tidy.fit-rp:not(.det) .sbar{display:none}
body.tidy .nav button{font-size:14px;padding:8px 10px}body.tidy .group{font-size:11px}body.tidy .brand small{font-size:11px}body.tidy .brand{min-height:58px}
body.tidy .tbar label{font-size:12.5px}body.tidy .tbar .select{font-size:13px}body.tidy .tclock{font-size:15px}
body.tidy .tbar{display:grid;grid-template-columns:minmax(0,1fr) auto;column-gap:14px;row-gap:2px;padding:6px 18px}
body.tidy .tbar>.tbar-row:first-child,body.tidy .tbar>.tlegend{grid-column:1/-1}
body.tidy .tbar>.tbar-row+.tbar-row{grid-column:1}
body.tidy .dk-bar{grid-column:2;grid-row:2;font-size:12.5px;margin:0;align-self:center}body.tidy .dk-bar .dk-long{display:none}
body.tidy.no-time .dk-bar{grid-column:1/-1}
body.tidy .chart-axis{font-size:12px}body.tidy .chart-label{font-size:12.5px}
body.tidy .legend,body.tidy .tlegend,body.tidy .hb,body.tidy .seg{font-size:12.5px}
body.tidy .kv{font-size:13px}body.tidy .tip{font-size:12.5px;max-width:360px}body.tidy .pop{font-size:13px}
body.tidy .panel-tag{font-size:11.5px}
body.tidy [style*="font-size:9px"],body.tidy [style*="font-size:10px"],body.tidy [style*="font-size: 10px"]{font-size:12px!important}
body.tidy [style*="font-size:11px"],body.tidy [style*="font-size:11.5px"]{font-size:12.5px!important}
body.tidy svg text[font-size="9"],body.tidy svg text[font-size="10"]{font-size:11px}
body.tidy .tr-bar{padding:8px 14px;margin:0}
body.tidy .tr-top .btn{padding:4px 9px}
body.tidy .tr-steps{margin-top:6px;gap:5px}
body.tidy .tr-s{min-height:0;padding:5px 8px}
body.tidy .tr-s>b{font-size:13.5px}
body.tidy .tr-s>span{font-size:13px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
body.tidy .tr-id{font-size:12px}

${G}{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:8px 12px;align-items:stretch}
${G} > *,${G} .xw > *{grid-column:1/-1;margin:0!important;min-width:0}
${G} .xw{display:contents!important}
${G} .s2{grid-column:span 2}${G} .s3{grid-column:span 3}${G} .s4{grid-column:span 4}${G} .r2{grid-row:span 2}
${G} .o1{order:1}${G} .o2{order:2}${G} .o3{order:3}
body.tidy[data-fit]:not(.xopen) #page .xf{display:none!important}
${G} .kv{gap:1px 12px}${G} td,${G} th{padding:5px 7px}${G} .mx td{padding:0}${G} .mx th{padding:2px 4px}${G} .card{padding:12px 14px}${G} .head{margin-bottom:8px}
${G} .chart-empty,${G} .card .empty{height:auto;min-height:0;padding:16px}
${G} .xf{order:60}${G} .xmore{order:50}
.xmore{display:none}
body.tidy[data-fit] .xmore{display:flex;gap:10px;align-items:center;cursor:pointer;border:1px dashed var(--line);border-radius:8px;padding:7px 14px;color:var(--muted);font-size:12.5px;background:var(--panel2)}
body.tidy[data-fit] .xmore:hover{border-color:var(--cyan);color:var(--text)}
body.tidy[data-fit] .xmore b{color:var(--cyan);white-space:nowrap}
body.tidy[data-fit] .xmore span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}

/* per tab */
body.tidy[data-fit=gate] #xWhy tbody tr:nth-child(n+4):not(.sel):not(:last-child){display:none}
body.tidy[data-fit=gate] #xWhy .x-why{margin:2px 0 6px}body.tidy[data-fit=gate] #xWhy .x-why>.muted{display:none}
body.tidy.present .content{zoom:1}
${T('gate')} .card:has(> table.mx ~ table.mx) .mx .c{padding:0 4px;line-height:1.25;font-size:11.5px}
${T('gate')} .card:has(> table.mx){max-height:500px;overflow:auto}
${T('forecast')} #xEarly{max-height:262px;overflow:auto}${T('forecast')} #xEarly thead th{position:sticky;top:0;background:var(--panel)}
body.tidy .mx td{padding:0}body.tidy .mx th{padding:2px 4px;font-size:12px}body.tidy .mx .c{padding:1px 4px;line-height:1.35}body.tidy[data-fit] .mx{border-spacing:3px}
body.tidy[data-fit=gate] #xWhy .head .muted{display:none}
body.tidy[data-fit] .gk code,body.tidy[data-fit] .gk td br{display:none}body.tidy[data-fit] .gk td{padding:3px 6px}
body.tidy[data-fit] #page .check{padding:4px 0}body.tidy[data-fit] #page .ly{margin:6px 0 2px}
${F} .o1{order:1}${F} .o2{order:2}${F} .o3{order:3}
${T('controllers')} .grid.g2:has(#ct-pps){display:contents}
${T('controllers')} .card:has(> #ct-u){grid-column:span 4;grid-row:span 2}${T('controllers')} #ct-u{height:400px}
${T('controllers')} .card:has(> #ct-pps),${T('controllers')} .card:has(> #ct-rt){grid-column:span 2}${T('controllers')} #ct-pps,${T('controllers')} #ct-rt{height:165px}
${T('calibration')} #fb-host,${T('calibration')} #fb-host > .grid.g2,${T('calibration')} #cv-old{display:contents}
${T('calibration')} .card:has(#fb-bars),${T('calibration')} .card:has(#fb-mf),${T('calibration')} .card:has(#fb-mu){grid-column:span 2}
${T('calibration')} .card:has(#fb-bars) #fb-tab,${T('calibration')} #cv-phase [style*="margin-top:6px;font-size:12px"]{display:none}${T('calibration')} .card:has(> #cv-tab){max-height:235px;overflow:auto}
${T('forecast')} #fc-charts [style*="height:420px"]{height:260px!important}${T('forecast')} #fc-charts [style*="height:340px"]{height:210px!important}
${T('evalv1')} #e-body,${T('evalv1')} #e-body > .grid.g2{display:contents}${T('evalv1')} #e-body > .card,${T('evalv1')} #e-body > .grid.g2 > .card{grid-column:span 3}
${T('execution')} #tx-fault{display:contents}
${T('execution')}:has(#tx-fault > .card) #xRec,${T('execution')}:has(#tx-fault > .card) .card:has(> #ex-table),${T('execution')} #tx-fault > .card{grid-column:span 2!important;order:1!important}
${T('execution')}:has(#tx-fault > .card) :is(#xRec,#tx-fault > .card,#tx-old > .card){max-height:250px;overflow:auto}
${T('execution')}:has(#tx-fault > .card) #xRec > .grid.g2{grid-template-columns:1fr;gap:6px}
${T('execution')} #tx-body > table[style*="margin-top:10px"]{display:none}
${T('control')} #cx-old,${T('control')} #cx-old > .grid.g2,${T('control')} #cx-new{display:contents}
${T('control')} #cx-old > .grid.g2 > .card{grid-column:span 2;grid-row:span 2}
${T('control')} #cx-new > .card{grid-column:span 2}${T('control')} #cx-new > .card:nth-child(n+3){grid-column:span 3;max-height:450px;overflow:auto}${T('control')} #cx-new > .card:nth-child(n+3) thead th{position:sticky;top:-12px;background:var(--panel);z-index:1}
${T('demo')} #page > .grid.g2{display:contents}${T('demo')} .dm-card{grid-column:span 2}
`;
// selector → class. 't:' = card whose title starts with the text. Classes: xw wrapper (its children are placed on the grid),
// xf folded into "More on this tab", s2/s3/s4 = 2, 3 or 4 of the 6 columns, r2 = two rows high.
const L = {
  overview: [['#o3-old', 'xw'], ['#o3nr', 'xf'], ['#o3p', 'xf'], ['#o3c', 'xf'], ['.cc', 'xf'], ['#o3-old > *', 'xf']],
  gate: [['#g2', 'xw'], ['#g2 > .grid.g2', 'xw'], ['#g2 > .section:not(.card)', 'xw'], ['#g2-old', 'xw'], ['#xWhy', 's3 o1'], ['t:/^candidate s\\d/', 's3 r2 o2'], ['t:candidate gate layers', 's3 r2 o2'], ['t:candidate safety matrix', 's3 o3'],
    ['.stopbox', 'xf'], ['t:no_migration:', 'xf'], ['t:candidate evaluation funnel', 'xf'], ['t:hard gate at', 'xf'], ['t:decision trace:', 'xf'], ['.cc', 'xf'], ['#g2-old > *', 'xf']],
  controllers: [['.grid.g2:has(#ct-pps)', 'xw'], ['#ct-cap', 'xf']],
  forecast: [['#fv-old', 'xw'], ['#xEarly', 's3'], ['t:controller state', 's3'], ['.cc', 'xf'], ['t:how the forecast did', 'xf']],
  execution: [['#tx-old', 'xw'], ['#xRec', 's3 o1'], ['t:transactions in this episode', 's3 o2'], ['t:transaction inspector', 'o3'], ['t:selected transaction', 'xf']],
  calibration: [['#fb-host', 'xw'], ['#fb-host > .grid.g2', 'xw'], ['#cv-old', 'xw'],
    ['t:prediction vs actual', 'xf'], ['t:error margin against', 'xf'], ['#cv-old > *', 'xf']],
  demo: [['#page > .grid.g2', 'xw']],
  evalv1: [['#e-body', 'xw'], ['#e-body > .grid.g2', 'xw']],
  control: [['#cx-old', 'xw'], ['#cx-old > .grid.g2', 'xw'], ['#cx-new', 'xw']],
};
const opened = new Set();
if (Object.keys(L).join() !== L0.join()) console.warn('fit: tab lists differ');
const st = document.createElement('style'); st.id = 'fit-css'; st.textContent = CSS; document.head.appendChild(st);
const tab = () => document.querySelector('#nav button.active')?.dataset.page;
function item(el, page) {
  while (el.parentElement && el.parentElement !== page && !el.parentElement.classList.contains('xw')) el = el.parentElement;
  return el.parentElement ? el : null;
}
function find(page, sel) {
  if (!sel.startsWith('t:')) { try { return [...page.querySelectorAll(sel)]; } catch (_) { return []; } }
  const k = sel.slice(2), re = k[0] === '/' ? new RegExp(k.slice(1, -1)) : null;
  return [...page.querySelectorAll('.card .title, .card > .head > span:first-child')].filter((t) => { const x = t.textContent.trim().toLowerCase(); return re ? re.test(x) : x.startsWith(k); }).map((t) => t.closest('.card'));
}
function apply() {
  const page = $('page'), id = tab(), cfg = S.set.tidy !== false && L[id];
  const b = document.body;
  b.classList.toggle('fit-rp', S.set.mode !== 'live');
  if (!cfg) { if (b.dataset.fit) delete b.dataset.fit; b.classList.remove('xopen'); return; }
  if (b.dataset.fit !== id) b.dataset.fit = id;
  b.classList.toggle('xopen', opened.has(id));
  if (!page) return;
  const ph = id === 'calibration' && page.querySelector('#cv-phase [style*="margin-top:6px;font-size:12px"]');   // hidden sentence stays readable on hover
  if (ph && ph.parentElement.title !== ph.textContent) ph.parentElement.title = ph.textContent;
  cfg.filter(([, c]) => c === 'xw').forEach(([s]) => find(page, s).forEach((e) => e.classList.add('xw')));
  cfg.filter(([, c]) => c !== 'xw').forEach(([s, c]) => find(page, s).forEach((e) => { const it = item(e, page); if (it && it !== page) c.split(' ').forEach((x) => it.classList.add(x)); }));
  const fold = [...page.querySelectorAll('.xf')];
  let m = page.querySelector(':scope > .xmore');
  if (!fold.length) { m?.remove(); return; }
  const names = [...new Set(fold.map((e) => (e.querySelector('.title')?.textContent || '').trim().replace(/ at t = .*/, '')).filter(Boolean))];
  const txt = `${opened.has(id) ? '▾ Hide' : '▸ More on this tab'} (${names.length || fold.length})`;
  if (!m) { m = document.createElement('div'); m.className = 'xmore'; m.innerHTML = '<b></b><span></span>'; m.onclick = () => { opened.has(id) ? opened.delete(id) : opened.add(id); apply(); window.dispatchEvent(new Event('resize')); }; page.appendChild(m); }
  if (m.firstChild.textContent !== txt) m.firstChild.textContent = txt;
  const n = names.join(' · '); if (m.lastChild.textContent !== n) m.lastChild.textContent = n;
}
let sched = 0;
const tick = () => { if (sched) return; sched = requestAnimationFrame(() => { sched = 0; apply(); }); };
const boot = setInterval(() => { const p = $('page'); if (p && !p._fit) { p._fit = 1; new MutationObserver(tick).observe(p, { childList: true, subtree: true }); clearInterval(boot); tick(); } }, 60);
document.addEventListener('click', (e) => { if (e.target.closest('#btnTidy,#nav button')) setTimeout(tick, 0); });
