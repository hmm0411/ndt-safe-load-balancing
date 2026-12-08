# M2 with the measured interval between snapshots

M2 count = 1 s per overloaded snapshot (as reported); M2 dt = measured interval (capped at 1.5 x the episode's median interval); upper = M2 dt + unobserved time (gaps counted as overloaded). Medians over episodes.

| plan method workload | episodes | M2 count | M2 dt | M2 upper | observed (s) | max unobserved (s) | max abs(dt - count) |
|---|---|---|---|---|---|---|---|
| B2 full burst | 10 | 9.5 | 9.5 | 9.5 | 212.0 | 0.0 | 0.00 |
| B2 full gradual | 10 | 14.0 | 14.0 | 14.0 | 212.0 | 0.0 | 0.05 |
| B2 full hot_switch | 10 | 3.0 | 3.0 | 3.0 | 213.0 | 0.0 | 0.01 |
| B2 full oscillating | 10 | 1.0 | 1.0 | 1.0 | 212.5 | 0.0 | 0.01 |
| B2 full stable | 10 | 0.0 | 0.0 | 0.0 | 212.0 | 0.0 | 0.00 |
| B2 static burst | 10 | 10.0 | 10.0 | 10.0 | 212.0 | 0.0 | 0.01 |
| B2 static gradual | 10 | 190.0 | 190.0 | 190.0 | 212.0 | 0.0 | 0.01 |
| B2 static hot_switch | 10 | 8.5 | 8.5 | 8.5 | 213.0 | 0.0 | 0.02 |
| B2 static oscillating | 10 | 41.0 | 41.0 | 41.0 | 212.0 | 0.0 | 0.07 |
| B2 static stable | 10 | 0.0 | 0.0 | 0.0 | 212.0 | 0.0 | 0.00 |
| B2 threshold burst | 10 | 10.0 | 10.0 | 10.0 | 212.0 | 0.0 | 0.01 |
| B2 threshold gradual | 10 | 12.0 | 12.0 | 12.0 | 212.0 | 0.0 | 0.04 |
| B2 threshold hot_switch | 10 | 7.0 | 7.0 | 7.0 | 213.0 | 0.0 | 0.06 |
| B2 threshold oscillating | 10 | 1.0 | 1.0 | 1.0 | 212.0 | 0.0 | 0.00 |
| B2 threshold stable | 10 | 0.0 | 0.0 | 0.0 | 212.0 | 0.0 | 0.00 |

Main test of plans B / B2 (Full vs baseline, exact Wilcoxon, Holm over the plan's baselines):

| plan metric | baseline | pairs | won/tied/lost | p exact | p Holm |
|---|---|---|---|---|---|
| B2 m2_count_s | static | 50 | 32/17/1 | 9.3e-10 | 1.9e-09 |
| B2 m2_count_s | threshold | 50 | 18/19/13 | 0.2 | 0.2 |
| B2 m2_dt_s | static | 50 | 36/10/4 | 3.1e-10 | 6.1e-10 |
| B2 m2_dt_s | threshold | 50 | 21/11/18 | 0.33 | 0.33 |
