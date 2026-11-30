# Scenario C: Full vs No learned outcome, Zero margin, Random ranking, No cooldown

## M2 overload time (s): descriptive only

Improvement = baseline - Full (positive = Full better).

| vs | pairs | zero pairs (dropped) | median improvement | r_rb | p | p (Holm) |
|---|---|---|---|---|---|---|
| No learned outcome | 50 | 22 | 0 | -0.04 | 0.8527 | (descriptive) |
| Zero margin | 50 | 11 | 1 | 0.68 | 1.7e-04 | (descriptive) |
| Random ranking | 50 | 14 | 0 | 0.22 | 0.2381 | (descriptive) |
| No cooldown | 50 | 8 | -1 | -0.48 | 0.0063 | (descriptive) |

## Per workload, M2 overload time (s): median [min-max], seeds won by Full

| workload | Full | No learned outcome | Zero margin | Random ranking | No cooldown |
|---|---|---|---|---|---|
| stable | 0 [0-1] | 0 [0-1] (Full won 2/10, tied 5) | 0 [0-1] (Full won 2/10, tied 4) | 1 [0-1] (Full won 4/10, tied 4) | 0 [0-1] (Full won 3/10, tied 4) |
| gradual | 13 [11-14] | 12.5 [3-16] (Full won 3/10, tied 4) | 17 [13-20] (Full won 9/10, tied 1) | 14.5 [12-16] (Full won 6/10, tied 3) | 1 [0-4] (Full won 0/10, tied 0) |
| burst | 10 [9-11] | 10 [9-11] (Full won 2/10, tied 7) | 10 [9-11] (Full won 3/10, tied 3) | 10 [9-11] (Full won 4/10, tied 2) | 9 [6-11] (Full won 0/10, tied 2) |
| oscillating | 1.5 [1-2] | 1 [1-3] (Full won 2/10, tied 5) | 2 [2-5] (Full won 8/10, tied 2) | 2 [1-3] (Full won 4/10, tied 4) | 1 [0-2] (Full won 2/10, tied 2) |
| hot_switch | 7.5 [3-15] | 8 [3-15] (Full won 5/10, tied 1) | 11 [8-16] (Full won 7/10, tied 1) | 5.5 [1-17] (Full won 4/10, tied 1) | 11.5 [5-19] (Full won 6/10, tied 0) |

## Secondary metrics (descriptive): median of the five per-workload medians

| metric | Full | No learned outcome | Zero margin | Random ranking | No cooldown |
|---|---|---|---|---|---|
| M2 overload time (s) | 7.5 | 8 | 10 | 5.5 | 1 |
| Overload exposure (U-s above 1) | 0.373 | 0.425 | 0.529 | 0.368 | 0.102 |
| Peak U | 1.13 | 1.14 | 1.13 | 1.15 | 1.08 |
| M3 mean imbalance (std of U) | 0.0595 | 0.0615 | 0.0702 | 0.0771 | 0.054 |
| Migrations executed | 2.5 | 3 | 2 | 3 | 4 |
| Unsafe migrations (U_dst post > 1) | 0 | 0 | 0 | 0 | 0 |
| Ping-pong migrations | 0 | 0 | 0 | 0 | 0 |
| M8 decision time P95 (ms) | 8.65 | 8.63 | 8.37 | 8.74 | 44.3 |

Per-workload median [min-max] of every metric: summary.csv.
Percent improvements are not reported without the absolute values above.
