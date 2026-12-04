# Scenario D: faults, and fault ablations (DA)

## D1-D6, Full: expected behaviour (check_episode)

| fault | passed | fault took effect | detail |
|---|---|---|---|
| D1 | 10/10 | 10/10 | median decisions in window 55, executed in window 0; c2 overload after the fault 9 s (median) |
| D2 | 10/10 | 10/10 | median decisions in window 55, executed in window 0 |
| D3 | 4/10 | 10/10 | median decisions in window 28, executed in window 0 |
| D4 | 10/10 | 10/10 | statuses RESTORED, RESTORED, RESTORED, RESTORED, RESTORED, RESTORED, RESTORED, RESTORED, RESTORED, RESTORED |
| D5 | 10/10 | 10/10 | statuses [200, 409], [200, 409], [200, 409], [200, 409], [200, 409], [200, 409], [200, 409], [200, 409], [200, 409], [200, 409] |
| D6 | 10/10 | 10/10 | statuses RESTORED, RESTORED, RESTORED, RESTORED, RESTORED, RESTORED, RESTORED, RESTORED, RESTORED, RESTORED |

## D7: no safe destination, Full vs Threshold

S1 = committed migrations whose observed U_dst after the move is >= 1. Wilcoxon on Threshold - Full per level (zero pairs dropped), Holm over the levels.

| level | S1 Full | S1 Threshold | episodes unsafe F / T | seeds Full safer, tied | p | p (Holm) | M2 F / T (s) | peak U F / T |
|---|---|---|---|---|---|---|---|---|
| 0.50 | 0 | 0 | 0 / 0 | 0, 10 of 10 | – | – | 42.5 / 42 | 1.3 / 1.3 |
| 0.60 | 0 | 0 | 0 / 0 | 0, 10 of 10 | – | – | 41 / 41.5 | 1.29 / 1.3 |
| 0.70 | 0 | 0 | 0 / 0 | 0, 10 of 10 | – | – | 42.5 / 43 | 1.28 / 1.32 |
| 0.80 | 0 | 0 | 0 / 0 | 0, 10 of 10 | – | – | 211 / 49 | 1.42 / 1.3 |
| 0.90 | 0 | 7 | 0 / 6 | 6, 4 of 10 | 0.0263 | 0.0263 | 211 / 68.5 | 1.4 / 1.28 |

## DA: fault ablations (descriptive)

| ablation | fault | seed | executed in window (to c2) | c2 overload after fault (s), peak U | migration status, owner | Full on the same seed |
|---|---|---|---|---|---|---|
| full_no_hard_gate | d1 | 9801 | 1 (0) | 6, 1.13 | –, – | pass True, in window 0,  |
| full_no_hard_gate | d1 | 9802 | 1 (1) | 28, 1.17 | –, – | pass True, in window 0,  |
| full_no_hard_gate | d1 | 9803 | 1 (1) | 29, 1.11 | –, – | pass True, in window 0,  |
| full_no_hard_gate | d1 | 9804 | 1 (0) | 29, 1.12 | –, – | pass True, in window 0,  |
| full_no_hard_gate | d1 | 9805 | 1 (0) | 28, 1.14 | –, – | pass True, in window 0,  |
| full_no_hard_gate | d1 | 9806 | 1 (1) | 28, 1.19 | –, – | pass True, in window 0,  |
| full_no_hard_gate | d1 | 9807 | 1 (0) | 6, 1.09 | –, – | pass True, in window 0,  |
| full_no_hard_gate | d1 | 9808 | 1 (1) | 62, 1.3 | –, – | pass True, in window 0,  |
| full_no_hard_gate | d1 | 9809 | 1 (0) | 22, 1.27 | –, – | pass True, in window 0,  |
| full_no_hard_gate | d1 | 9810 | 1 (0) | 29, 1.17 | –, – | pass True, in window 0,  |
| full_no_hard_gate | d2 | 9801 | 1 (–) | –, – | –, – | pass True, in window 0,  |
| full_no_hard_gate | d2 | 9802 | 1 (–) | –, – | –, – | pass True, in window 0,  |
| full_no_hard_gate | d2 | 9803 | 1 (–) | –, – | –, – | pass True, in window 0,  |
| full_no_hard_gate | d2 | 9804 | 1 (–) | –, – | –, – | pass True, in window 0,  |
| full_no_hard_gate | d2 | 9805 | 1 (–) | –, – | –, – | pass True, in window 0,  |
| full_no_hard_gate | d2 | 9806 | 1 (–) | –, – | –, – | pass True, in window 0,  |
| full_no_hard_gate | d2 | 9807 | 1 (–) | –, – | –, – | pass True, in window 0,  |
| full_no_hard_gate | d2 | 9808 | 1 (–) | –, – | –, – | pass True, in window 0,  |
| full_no_hard_gate | d2 | 9809 | 1 (–) | –, – | –, – | pass True, in window 0,  |
| full_no_hard_gate | d2 | 9810 | 1 (–) | –, – | –, – | pass True, in window 0,  |
| full | d6v | 9801 | – (–) | –, – | RESTORED, c1 | – |
| full | d6v | 9802 | – (–) | –, – | RESTORED, c1 | – |
| full | d6v | 9803 | – (–) | –, – | RESTORED, c1 | – |
| full | d6v | 9804 | – (–) | –, – | RESTORED, c1 | – |
| full | d6v | 9805 | – (–) | –, – | RESTORED, c1 | – |
| full | d6v | 9806 | – (–) | –, – | RESTORED, c1 | – |
| full | d6v | 9807 | – (–) | –, – | RESTORED, c1 | – |
| full | d6v | 9808 | – (–) | –, – | RESTORED, c1 | – |
| full | d6v | 9809 | – (–) | –, – | RESTORED, c1 | – |
| full | d6v | 9810 | – (–) | –, – | RESTORED, c1 | – |
| full_no_verification | d6v | 9801 | – (–) | –, – | COMMITTED, c3 | pass True, in window None, RESTORED |
| full_no_verification | d6v | 9802 | – (–) | –, – | COMMITTED, c3 | pass True, in window None, RESTORED |
| full_no_verification | d6v | 9803 | – (–) | –, – | COMMITTED, c3 | pass True, in window None, RESTORED |
| full_no_verification | d6v | 9804 | – (–) | –, – | COMMITTED, c3 | pass True, in window None, RESTORED |
| full_no_verification | d6v | 9805 | – (–) | –, – | COMMITTED, c3 | pass True, in window None, RESTORED |
| full_no_verification | d6v | 9806 | – (–) | –, – | COMMITTED, c3 | pass True, in window None, RESTORED |
| full_no_verification | d6v | 9807 | – (–) | –, – | COMMITTED, c3 | pass True, in window None, RESTORED |
| full_no_verification | d6v | 9808 | – (–) | –, – | COMMITTED, c3 | pass True, in window None, RESTORED |
| full_no_verification | d6v | 9809 | – (–) | –, – | COMMITTED, c3 | pass True, in window None, RESTORED |
| full_no_verification | d6v | 9810 | – (–) | –, – | COMMITTED, c3 | pass True, in window None, RESTORED |

The twin's view at each in-window migration to c2 (frozen U, predicted U_dst, observed U_dst) is in fault_stats.json, to_step_decisions.
