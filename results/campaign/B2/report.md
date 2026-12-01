# Scenario B2: Full vs Static, Threshold

## M2 overload time (s): descriptive only

Improvement = baseline - Full (positive = Full better).

| vs | pairs | zero pairs (dropped) | median improvement | r_rb | p | p (Holm) |
|---|---|---|---|---|---|---|
| Static | 50 | 17 | 5 | 0.99 | 6.7e-07 | (descriptive) |
| Threshold | 50 | 19 | 0 | 0.27 | 0.1939 | (descriptive) |

## Per workload, M2 overload time (s): median [min-max], seeds won by Full

| workload | Full | Static | Threshold |
|---|---|---|---|
| stable | 0 [0-0] | 0 [0-0] (Full won 0/10, tied 10) | 0 [0-0] (Full won 0/10, tied 10) |
| gradual | 14 [13-16] | 190 [189-191] (Full won 10/10, tied 0) | 12 [8-16] (Full won 2/10, tied 1) |
| burst | 9.5 [9-10] | 10 [9-11] (Full won 2/10, tied 7) | 10 [9-10] (Full won 3/10, tied 5) |
| oscillating | 1 [0-2] | 41 [35-43] (Full won 10/10, tied 0) | 1 [0-2] (Full won 3/10, tied 3) |
| hot_switch | 3 [1-7] | 8.5 [6-10] (Full won 10/10, tied 0) | 7 [5-9] (Full won 10/10, tied 0) |

## Secondary metrics (descriptive): median of the five per-workload medians

| metric | Full | Static | Threshold |
|---|---|---|---|
| M2 overload time (s) | 3 | 10 | 7 |
| Overload exposure (U-s above 1) | 0.0542 | 1.37 | 0.232 |
| Peak U | 1.03 | 1.14 | 1.08 |
| M3 mean imbalance (std of U) | 0.0784 | 0.116 | 0.0671 |
| Migrations executed | 2 | 0 | 1 |
| Unsafe migrations (U_dst post > 1) | 0 | 0 | 0 |
| Ping-pong migrations | 0 | 0 | 0 |
| M8 decision time P95 (ms) | 1.49 | 0 | 0.023 |

Per-workload median [min-max] of every metric: summary.csv.
Percent improvements are not reported without the absolute values above.
