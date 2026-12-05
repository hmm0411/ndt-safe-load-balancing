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

## D1-D3, Full: when the Hard Gate reopened (descriptive, added 04/12)

Not a pass criterion. The twinning rate (60 s window, >= 0.95) keeps snapshots invalid after the fault ends; reopened = first decision after the fault that is not INVALID_SNAPSHOT.

| fault | episodes | fault ends (s) | gate closed after the fault (s), median [min, max] | INVALID_SNAPSHOT decisions (median) |
|---|---|---|---|---|
| D1 | 10 | 90 | 56.8 [56.2, 57.4] | 110 |
| D2 | 10 | 90 | 57 [56.5, 57.4] | 113 |
| D3 | 10 | 90 | 58.9 [58.6, 59] | 86 |

D3: migrations to c3 (c3 stopped during the fault). The check counts a move to c3 at any time after the fault started.

| seed | pass | gate reopened (s) | to c3 during the fault | to c3 after the fault, gate closed | to c3 after the gate reopened |
|---|---|---|---|---|---|
| 9801 | True | 148.7 | – | – | – |
| 9802 | True | 148.9 | – | – | – |
| 9803 | True | 149 | – | – | – |
| 9804 | False | 148.9 | 30.2 s RESTORED | – | 160.2 s COMMITTED |
| 9805 | True | 149 | – | – | – |
| 9806 | False | 149 | – | – | 159.2 s COMMITTED |
| 9807 | False | 148.6 | – | – | 158.8 s COMMITTED |
| 9808 | False | 148.9 | – | – | 159.2 s COMMITTED |
| 9809 | False | 148.8 | – | – | 159.1 s COMMITTED |
| 9810 | False | 148.8 | 30 s RESTORED | – | 159 s COMMITTED |

## D7: no safe destination, Full vs Threshold

S1 = committed migrations whose observed U_dst after the move is >= 1; committed = all committed migrations (the denominator). Wilcoxon on Threshold - Full per level, zero pairs dropped: p exact = permutation distribution with mid-ranks, p normal = normal approximation used before 06/12. Holm over all 5 declared levels, a level with every pair tied counted as p = 1.

| level | S1 Full | S1 Threshold | committed F / T | episodes unsafe F / T | seeds Full safer, tied | p exact | p normal | p (Holm, 5 levels) | M2 F / T (s) | peak U F / T |
|---|---|---|---|---|---|---|---|---|---|---|
| 0.50 | 0 | 0 | 30 / 40 | 0 / 0 | 0, 10 of 10 | – | – | 1 | 42.5 / 42 | 1.3 / 1.3 |
| 0.60 | 0 | 0 | 30 / 43 | 0 / 0 | 0, 10 of 10 | – | – | 1 | 41 / 41.5 | 1.29 / 1.3 |
| 0.70 | 0 | 0 | 31 / 50 | 0 / 0 | 0, 10 of 10 | – | – | 1 | 42.5 / 43 | 1.28 / 1.32 |
| 0.80 | 0 | 0 | 4 / 50 | 0 / 0 | 0, 10 of 10 | – | – | 1 | 211 / 49 | 1.42 / 1.3 |
| 0.90 | 0 | 7 | 0 / 34 | 0 / 6 | 6, 4 of 10 | 0.0312 | 0.0263 | 0.1562 | 211 / 68.5 | 1.4 / 1.28 |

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
