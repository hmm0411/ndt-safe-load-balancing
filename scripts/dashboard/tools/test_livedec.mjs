// Checks of the LIVE decision merge (A4, dashboard side). Usage: node tools/test_livedec.mjs   (from ~/dash-dev)
// Cases: rewritten record replaces the old copy; two records with the same time stay two; lost connection keeps the data;
// episode ended (409) stops the poller and keeps the data; a decision's transaction gets the per-state history.
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
// works in ~/dash-dev/tools and in the repo's scripts/dashboard/tools
let dir = dirname(fileURLToPath(import.meta.url));
while (!existsSync(join(dir, 'dashboard/assets/js/livedec.js')) && dirname(dir) !== dir) dir = dirname(dir);
const { mergeDecisions, rebuild, nextState, liveEvents, newEpisode } = await import(pathToFileURL(join(dir, 'dashboard/assets/js/livedec.js')).href);

let ok = true;
const check = (name, cond, info = '') => { ok &&= !!cond; console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${!cond && info !== '' ? '  (' + JSON.stringify(info) + ')' : ''}`); };
const T0 = 1000;
const m = new Map();
const d = (id, t, status = 'NO_RISK', extra = {}) => ({ id, t, status, mode: 'execute', candidates: [], ...extra });

check('first answer merges', mergeDecisions(m, [d('a', 1010), d('b', 1012), d('c', 1012)], T0) && m.size === 3);
check('t is relative to the page t0', m.get('a').t === 10, m.get('a').t);
check('same answer again: nothing changes', mergeDecisions(m, [d('a', 1010)], T0) === false);
check('rewritten record replaces the old copy', mergeDecisions(m, [d('b', 1012, 'COMMITTED', { transaction: { transaction_id: 'tx1', status: 'COMMITTED' }, actual_post: { u_dst: 0.6 } })], T0) && m.get('b').status === 'COMMITTED' && m.size === 3);
check('two records with the same time stay two', [...m.values()].filter((x) => x.t === 12).length === 2);
check('before the page opened: left out', mergeDecisions(m, [d('old', 990)], T0) === false && !m.has('old'));
check('record without id: ignored', mergeDecisions(m, [{ t: 1020 }], T0) === false);

const tx = [{ id: 'tx1', t: 12.1, status: 'COMMITTED', mode: 'MANUAL', transaction: { transaction_id: 'tx1', history: [{ state: 'ROLE_SWITCHING' }, { state: 'COMMITTED' }], verification: { ok: true } } },
  { id: 'tx9', t: 30, status: 'RESTORED', mode: 'MANUAL', transaction: { transaction_id: 'tx9', history: [] } }];
const r = rebuild(m, tx);
check('decisions sorted, decT matches', r.decT.join() === r.decisions.map((x) => x.t).join() && r.decT[0] <= r.decT[r.decT.length - 1]);
check('executed decision gets the transaction history', r.exec[0].id === 'b' && r.exec[0].transaction.history.length === 2 && r.exec[0].actual_post.u_dst === 0.6, r.exec[0]);
check('manual transaction stays as MANUAL', r.exec.some((x) => x.id === 'tx9' && x.mode === 'MANUAL') && r.exec.length === 2, r.exec.map((x) => x.id));

let s = nextState({}, 200, { now: 2000, decisions: [] }, 1);
check('ok answer: next since = now - 3', s.state === 'ok' && s.since === 1997, s);
s = nextState({ n: 3 }, 0, { error: 'control service not reachable' }, 2);
check('lost connection: error state, data kept (no since change)', s.state === 'error' && s.since === undefined && m.size === 3, s);
s = nextState({ n: 3 }, 409, { error: 'no episode is running' }, 3);
check('episode ended: 409 stops the poller', s.state === 'ended', s);
s = nextState({}, 403, { error: 'token' }, 4);
check('no token: asks for it', s.state === 'token', s);
s = nextState({}, 404, { error: 'unknown' }, 5);
check('old control service (404): says restart serve_live', s.state === 'old', s);

const ev = liveEvents(r.decisions, r.exec, { t: [0, 1, 2, 3], valid: [true, false, false, true] });
check('events: migration, manual move and validity changes', ev.some((e) => e.kind === 'committed' && e.decision === 'b') && ev.some((e) => /manual/.test(e.text)) && ev.filter((e) => e.kind === 'invalid').length === 1 && ev.filter((e) => e.kind === 'valid').length === 1, ev);
check('new episode after the previous one ended: restart clean', newEpisode({ state: 'ended' }, { state: 'ok' }) && !newEpisode({ state: 'ok' }, { state: 'ok' }) && !newEpisode(undefined, { state: 'ok' }));
console.log(ok ? 'ALL PASS' : 'SOME FAILED');
process.exit(ok ? 0 : 1);
