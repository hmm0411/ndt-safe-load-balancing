# v2 evaluation (plan V)

Improvement > 0 = v2 better. p exact = exact Wilcoxon signed-rank (two-sided, zeros dropped); Holm over the primary tests R and K.

| test | metric | pairs | won/tied/lost | median improvement [95% CI] | rank-biserial | p exact | p Holm |
|---|---|---|---|---|---|---|---|
| R full_rk3 vs full | ready_after_fault_s | 30 | 30/0/0 | 53.90 [53.70, 54.30] | 1.00 | 0.0000 | 0.0000 |
| K full_cv2 vs full | overload_time_s | 30 | 19/7/4 | 2.50 [0.00, 9.00] | 0.76 | 0.0007 | 0.0007 |

## R per workload

| workload | n | won | tied | reference median | v2 median | improvement median (min - max) |
|---|---|---|---|---|---|---|
| d1 | 10 | 10 | 0 | 56.50 | 2.70 | 53.75 (53.20 - 54.50) |
| d2 | 10 | 10 | 0 | 57.45 | 2.55 | 54.75 (53.10 - 56.70) |
| d3 | 10 | 10 | 0 | 58.90 | 4.85 | 53.90 (53.30 - 55.10) |

R secondary (sum / median over episodes):

| method | episodes | committed | executed_on_invalid | migrations | overload_time_s | rollbacks | step_overload_after_fault_s |
|---|---|---|---|---|---|---|---|
| full | 30 | 55.00 / 2.00 | 0.00 / 0.00 | 60.00 / 2.00 | 4057.00 / 146.00 | 5.00 / 0.00 | 400.00 / 24.00 |
| full_rk3 | 30 | 99.00 / 3.00 | 0.00 / 0.00 | 102.00 / 3.00 | 2136.00 / 54.00 | 3.00 / 0.00 | 297.00 / 39.00 |

## K per workload

| workload | n | won | tied | reference median | v2 median | improvement median (min - max) |
|---|---|---|---|---|---|---|
| gradual | 10 | 10 | 0 | 14.00 | 3.00 | 11.50 (8.00 - 16.00) |
| oscillating | 10 | 2 | 6 | 1.00 | 1.00 | 0.00 (-2.00 - 2.00) |
| hot_switch | 10 | 7 | 1 | 8.00 | 3.50 | 2.50 (-11.00 - 10.00) |

K secondary (sum / median over episodes):

| method | episodes | committed | confounded_windows | max_u | migrations | overload_exposure_normalized | ping_pongs | unsafe_migrations |
|---|---|---|---|---|---|---|---|---|
| full | 30 | 86.00 / 3.00 | 0.00 / 0.00 | 34.04 / 1.13 | 86.00 / 3.00 | 0.02 / 0.00 | 0.00 / 0.00 | 0.00 / 0.00 |
| full_cv2 | 30 | 142.00 / 5.00 | 83.00 / 3.00 | 32.45 / 1.08 | 142.00 / 5.00 | 0.01 / 0.00 | 0.00 / 0.00 | 0.00 / 0.00 |

D3 (check of protocol 4.D, moves to c3 after the fault started):

- full: pass 5/10, executed to c3 5
- full_rk3: pass 0/10, executed to c3 10

## VG Gate-no-risk (descriptive)

| level | method | episodes | committed | unsafe | seeds with unsafe | M2 median |
|---|---|---|---|---|---|---|
| 0.70 | full | 10 | 30 | 0 | 0 | 43.00 |
| 0.70 | full_no_dst_risk | 10 | 32 | 0 | 0 | 44.00 |
| 0.80 | full | 10 | 0 | 0 | 0 | 211.00 |
| 0.80 | full_no_dst_risk | 10 | 2 | 0 | 0 | 211.00 |
| 0.90 | full | 10 | 0 | 0 | 0 | 211.00 |
| 0.90 | full_no_dst_risk | 10 | 0 | 0 | 0 | 211.00 |
