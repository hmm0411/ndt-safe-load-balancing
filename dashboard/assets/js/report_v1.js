// Numbers copied from "Bao cao tong hop danh gia NDT-SDN" (06/12/2026, v1 results). Each block names its table/figure.
// Nothing here is computed or invented; a value the report does not give is null and shown as "not reported".
export const R1 = {
  src: 'Evaluation report 06/12/2026 (v1)',
  episodes: { total: 830, byCampaign: { B: 250, B2: 150, C: 200, D: 118, DA: 12, DX: 70, F: 30 }, note: 'Sum of listed campaigns; unique run IDs not yet audited (report Table 4).' },
  setup: { testbed: 'Ryu + Open vSwitch + Mininet, GCP e2-standard-8', topo: '4C40S (main), 2C20S (trend)', episode: '240 s, warm-up 30 s dry-run', seeds: '9801-9810', capacity: '2C v4 933 pps; 4C v5 noprobe 921 pps/controller', horizon: '3 s', cooldown: '37 s' },
  rq1: {
    capacity: [['2C20S v4', 933], ['4C40S v5', 921]], valid: [['2C20S', 98.64], ['4C40S', 98.07]], blocked: '1 of 75,516 decisions blocked in a clean run',
    gateClosed: [['D1 stale snapshot', 56.8], ['D2 missing telemetry', 57], ['D3 controller down', 58.9]],
    gateRows: [['D1-D3', 'not executed inside the fault window', '30/30'], ['D1/D2 with Hard Gate removed', 'executed inside the fault window', '20/20'], ['D1/D2 Full', 'executed inside the fault window', '0/20']],
    src: 'Fig. 3-5, Table 6',
  },
  rq2: {
    wl: ['Gradual', 'Oscillating', 'Hot-switch'], full: [13, 1.5, 7.5], thr: [13, 2, 16.5], note: 'Stable and burst are only approximate in the report (about 0 s and about 10 s), so they are not drawn.',
    hot: { cats: ['4C40S', '2C20S'], full: [7.5, 3], thr: [16.5, 7], red: ['54.5%', '57.1%'], seeds: ['9/10', '10/10'] },
    methods: ['Full', 'Threshold', 'Static', 'Forecast-only', 'No feedback'],
    t11: [['M2 (s)', [7.5, 10, 18, 10, 6]], ['Overload exposure (U*s)', [0.373, 0.867, 1.72, 1.0, 0.276]], ['Peak U', [1.13, 1.21, 1.21, 1.18, 1.13]], ['Imbalance M3', [0.0595, 0.059, 0.102, 0.0724, 0.0598]], ['Migrations (median)', [2.5, 2, 0, 1, 2]], ['Ping-pong', [0, 0, 0, 0, 0]]],
    stats: [['Static', 13, 8, 0.94, '6.9e-7', '2.8e-6'], ['Forecast-only', 12, 0.5, 0.59, '0.0014', '0.0042'], ['Threshold', 14, 0, 0.39, '0.039', '0.078'], ['NDT no feedback', 12, 0, -0.18, '0.31', '0.31']],
    src: 'Fig. 10-12, Tables 10-12 (4C40S unless stated; 50 workload x seed pairs)',
  },
  rq3: {
    faults: [['D1', 'Stale snapshot', 10, 'Blocked on old telemetry'], ['D2', 'Missing telemetry', 10, 'Blocked on missing data'], ['D3', 'Controller lost', 4, '6 episodes migrated after recovery; criterion kept'], ['D4', 'Transaction timeout', 10, '10/10 RESTORED'], ['D5', 'Transaction conflict', 10, 'Second request rejected'], ['D6', 'Target controller dies', 10, '10/10 RESTORED']],
    d7: [['COMMITTED', 0, 34], ['Unsafe (S1)', 0, 7], ['Episodes with unsafe', '0/10', '6/10'], ['M2 median (s)', 211, 68.5], ['Peak U', 1.4, 1.28]], reject: [['Destination forecast risk', 860], ['Other candidates', 100]],
    d6v: [['With verification', '10/10 RESTORED'], ['Without verification', '10/10 COMMITTED on a dead target']], src: 'Fig. 13-19, Tables 13-14 (target load 0.9 for D7 table; rejection split at 0.8)',
  },
  rq4: {
    abl: [['Analytical-only', 0, -0.04, '0.85'], ['No uncertainty margin', 1, 0.68, '0.00017'], ['Random ranking', 0, 0.22, '0.24'], ['No cooldown', -1, -0.48, '0.0063'], ['No feedback', 0, -0.18, '0.31']],
    margin: { cats: ['Gradual', 'Hot-switch'], full: [13, 7.5], none: [17, 11] }, cool: { full: [13, 7.5], zero: [1, 11.5] },
    cdRows: [['Migrations, median', 2.5, 4], ['Migrations, hot-switch', 2.5, 8], ['Ping-pong (50 episodes)', 0, 8], ['P95 decision (ms)', 8.65, 44.3]],
    fb: { before: 0.1386, after: 0.1356, updates: 106, perEp: 2.12, p: '0.31' }, src: 'Fig. 20-22, Tables 15-17 (p values are raw, not Holm-adjusted)',
  },
  rq5: { ms: [['Forecast inference P95', 0.61], ['Decision P95, 2C', 1.49], ['Decision P95, 4C', 8.65]], tx: 2.25, stab: 35.6, src: 'Fig. 26, Table 20' },
  whatif: { rmse: [['Analytical', 0.149], ['Hybrid RF', 0.084], ['Direct RF', 0.083]], mU: 0.139, cov: '100% (chosen action only)', n: 1202 },
};
