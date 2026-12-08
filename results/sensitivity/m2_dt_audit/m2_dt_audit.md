# M2 with the measured interval between snapshots

M2 count = 1 s per overloaded snapshot (as reported); M2 dt = measured interval (capped at 1.5 x the episode's median interval); upper = M2 dt + unobserved time (gaps counted as overloaded). Medians over episodes.

| plan method workload | episodes | M2 count | M2 dt | M2 upper | observed (s) | max unobserved (s) | max abs(dt - count) |
|---|---|---|---|---|---|---|---|
| B forecast_only burst | 10 | 10.0 | 10.0 | 10.0 | 215.0 | 0.0 | 0.01 |
| B forecast_only gradual | 10 | 14.5 | 14.5 | 14.5 | 215.0 | 0.0 | 0.03 |
| B forecast_only hot_switch | 10 | 17.5 | 17.4 | 17.4 | 215.0 | 0.0 | 0.09 |
| B forecast_only oscillating | 10 | 6.0 | 6.0 | 6.0 | 215.0 | 0.0 | 0.02 |
| B forecast_only stable | 10 | 0.0 | 0.0 | 0.0 | 215.0 | 0.0 | 0.00 |
| B full burst | 10 | 10.0 | 10.0 | 10.0 | 215.0 | 0.0 | 0.02 |
| B full gradual | 10 | 13.0 | 13.0 | 13.0 | 215.0 | 0.0 | 0.06 |
| B full hot_switch | 10 | 7.5 | 7.5 | 7.5 | 215.0 | 0.0 | 0.13 |
| B full oscillating | 10 | 1.5 | 1.5 | 1.5 | 215.5 | 0.0 | 0.04 |
| B full stable | 10 | 0.0 | 0.0 | 0.0 | 215.0 | 0.0 | 0.09 |
| B ndt_no_feedback burst | 10 | 9.0 | 9.0 | 9.0 | 215.0 | 0.0 | 0.11 |
| B ndt_no_feedback gradual | 10 | 13.0 | 13.0 | 13.0 | 215.0 | 0.0 | 0.11 |
| B ndt_no_feedback hot_switch | 10 | 6.0 | 6.0 | 6.0 | 215.0 | 0.0 | 0.11 |
| B ndt_no_feedback oscillating | 10 | 2.0 | 2.0 | 2.0 | 215.0 | 0.0 | 0.02 |
| B ndt_no_feedback stable | 10 | 0.5 | 0.5 | 0.5 | 215.0 | 0.0 | 0.03 |
| B static burst | 10 | 10.0 | 10.0 | 10.0 | 215.0 | 0.0 | 0.04 |
| B static gradual | 10 | 190.5 | 190.5 | 190.5 | 216.0 | 0.0 | 0.11 |
| B static hot_switch | 10 | 18.0 | 18.0 | 18.0 | 215.0 | 0.0 | 0.06 |
| B static oscillating | 10 | 42.0 | 42.0 | 42.0 | 215.0 | 0.0 | 0.25 |
| B static stable | 10 | 0.0 | 0.0 | 0.0 | 215.0 | 0.0 | 0.02 |
| B threshold burst | 10 | 10.0 | 10.0 | 10.0 | 215.0 | 0.0 | 0.11 |
| B threshold gradual | 10 | 13.0 | 13.0 | 13.0 | 215.0 | 0.0 | 0.09 |
| B threshold hot_switch | 10 | 16.5 | 16.5 | 16.5 | 215.0 | 0.0 | 0.08 |
| B threshold oscillating | 10 | 2.0 | 2.0 | 2.0 | 215.5 | 0.0 | 0.02 |
| B threshold stable | 10 | 0.0 | 0.0 | 0.0 | 215.0 | 0.0 | 0.02 |
| C full_analytical burst | 10 | 10.0 | 10.0 | 10.0 | 216.0 | 0.0 | 0.05 |
| C full_analytical gradual | 10 | 12.5 | 12.5 | 12.5 | 215.0 | 0.0 | 0.04 |
| C full_analytical hot_switch | 10 | 8.0 | 8.0 | 8.0 | 215.5 | 0.0 | 0.02 |
| C full_analytical oscillating | 10 | 1.0 | 1.0 | 1.0 | 215.5 | 0.0 | 0.03 |
| C full_analytical stable | 10 | 0.0 | 0.0 | 0.0 | 216.0 | 0.0 | 0.02 |
| C full_no_cooldown burst | 10 | 9.0 | 9.0 | 9.0 | 215.5 | 0.0 | 0.11 |
| C full_no_cooldown gradual | 10 | 1.0 | 1.0 | 1.0 | 215.5 | 0.0 | 0.05 |
| C full_no_cooldown hot_switch | 10 | 11.5 | 11.5 | 11.5 | 215.0 | 0.0 | 0.10 |
| C full_no_cooldown oscillating | 10 | 1.0 | 1.0 | 1.0 | 215.5 | 0.0 | 0.03 |
| C full_no_cooldown stable | 10 | 0.0 | 0.0 | 0.0 | 216.0 | 0.0 | 0.09 |
| C full_random_rank burst | 10 | 10.0 | 10.0 | 10.0 | 215.0 | 0.0 | 0.12 |
| C full_random_rank gradual | 10 | 14.5 | 14.5 | 14.5 | 216.0 | 0.0 | 0.07 |
| C full_random_rank hot_switch | 10 | 5.5 | 5.4 | 5.4 | 215.0 | 0.1 | 0.16 |
| C full_random_rank oscillating | 10 | 2.0 | 2.0 | 2.0 | 215.0 | 0.0 | 0.02 |
| C full_random_rank stable | 10 | 1.0 | 1.0 | 1.0 | 215.0 | 0.0 | 0.06 |
| C full_zero_margin burst | 10 | 10.0 | 10.0 | 10.0 | 215.5 | 0.0 | 0.02 |
| C full_zero_margin gradual | 10 | 17.0 | 17.0 | 17.0 | 215.0 | 0.0 | 0.13 |
| C full_zero_margin hot_switch | 10 | 11.0 | 11.0 | 11.0 | 215.5 | 0.0 | 0.14 |
| C full_zero_margin oscillating | 10 | 2.0 | 2.0 | 2.0 | 215.0 | 0.0 | 0.07 |
| C full_zero_margin stable | 10 | 0.0 | 0.0 | 0.0 | 215.0 | 0.0 | 0.04 |
| D full d1 | 10 | 130.0 | 130.0 | 130.0 | 215.0 | 0.0 | 0.09 |
| D full d2 | 10 | 128.5 | 128.5 | 128.5 | 155.0 | 0.0 | 0.03 |
| D full d3 | 10 | 103.0 | 117.6 | 132.0 | 199.6 | 15.0 | 15.04 |
| D full d4 | 10 | 54.5 | 55.5 | 56.5 | 214.0 | 1.0 | 1.02 |
| D full d5 | 10 | 18.0 | 18.0 | 18.0 | 215.0 | 0.0 | 0.13 |
| D full d6 | 10 | 210.0 | 209.8 | 210.0 | 215.0 | 0.5 | 0.50 |
| D full d7-u050 | 10 | 42.5 | 42.4 | 42.4 | 215.0 | 0.0 | 0.12 |
| D full d7-u060 | 10 | 41.0 | 41.0 | 41.0 | 215.9 | 0.0 | 0.10 |
| D full d7-u070 | 10 | 42.5 | 42.5 | 42.5 | 215.5 | 0.0 | 0.23 |
| D full d7-u080 | 10 | 211.0 | 211.0 | 211.0 | 215.9 | 0.0 | 0.07 |
| D full d7-u090 | 10 | 211.0 | 211.0 | 211.0 | 215.2 | 0.0 | 0.41 |
| D threshold d7-u050 | 10 | 42.0 | 42.0 | 42.0 | 215.5 | 0.0 | 0.22 |
| D threshold d7-u060 | 10 | 41.5 | 41.6 | 41.6 | 216.0 | 0.0 | 0.31 |
| D threshold d7-u070 | 10 | 43.0 | 43.0 | 43.0 | 215.0 | 0.0 | 0.27 |
| D threshold d7-u080 | 10 | 49.0 | 49.0 | 49.0 | 215.0 | 0.0 | 0.09 |
| D threshold d7-u090 | 10 | 68.5 | 68.5 | 68.5 | 215.0 | 0.0 | 0.10 |
| DA full d6v | 10 | 206.0 | 205.9 | 205.9 | 215.0 | 0.0 | 0.15 |
| DA full_no_hard_gate d1 | 10 | 69.5 | 69.5 | 69.5 | 215.0 | 0.0 | 0.16 |
| DA full_no_hard_gate d2 | 10 | 0.0 | 0.0 | 0.0 | 155.0 | 0.0 | 0.03 |
| DA full_no_verification d6v | 10 | 11.0 | 11.0 | 11.0 | 215.0 | 0.0 | 0.13 |
| F full_rank1 gradual | 3 | 44.0 | 43.9 | 43.9 | 216.0 | 0.0 | 0.14 |
| F full_rank1 hot_switch | 3 | 9.0 | 9.1 | 9.1 | 215.0 | 0.0 | 0.06 |
| F full_rank2 gradual | 3 | 37.0 | 37.0 | 37.0 | 216.0 | 0.0 | 0.14 |
| F full_rank2 hot_switch | 3 | 14.0 | 13.9 | 13.9 | 216.0 | 0.0 | 0.05 |
| F full_rank3 gradual | 3 | 39.0 | 39.0 | 39.0 | 216.0 | 0.0 | 0.03 |
| F full_rank3 hot_switch | 3 | 14.0 | 14.0 | 14.0 | 215.0 | 0.0 | 0.03 |
| F full_rank4 gradual | 3 | 39.0 | 39.0 | 39.0 | 215.0 | 0.0 | 0.06 |
| F full_rank4 hot_switch | 3 | 12.0 | 12.0 | 12.0 | 216.0 | 0.0 | 0.01 |
| F full_rank5 gradual | 3 | 39.0 | 39.0 | 39.0 | 216.0 | 0.0 | 0.14 |
| F full_rank5 hot_switch | 3 | 7.0 | 7.0 | 7.0 | 215.9 | 0.0 | 0.01 |
| V full d1 | 10 | 138.5 | 138.4 | 138.4 | 216.0 | 0.0 | 0.17 |
| V full d2 | 10 | 110.0 | 110.0 | 139.5 | 156.0 | 59.6 | 0.52 |
| V full d3 | 10 | 141.0 | 155.6 | 170.0 | 200.6 | 14.4 | 14.66 |
| V full gradual | 10 | 14.0 | 14.0 | 14.0 | 215.9 | 0.0 | 0.10 |
| V full hot_switch | 10 | 8.0 | 8.0 | 8.0 | 215.9 | 0.0 | 0.11 |
| V full oscillating | 10 | 1.0 | 1.0 | 1.0 | 215.0 | 0.0 | 0.03 |
| V full_cv2 gradual | 10 | 3.0 | 3.0 | 3.0 | 216.0 | 0.0 | 0.05 |
| V full_cv2 hot_switch | 10 | 3.5 | 3.5 | 3.5 | 216.0 | 0.0 | 0.10 |
| V full_cv2 oscillating | 10 | 1.0 | 1.0 | 1.0 | 216.0 | 0.0 | 0.04 |
| V full_rk3 d1 | 10 | 113.5 | 113.5 | 113.5 | 216.0 | 0.0 | 0.15 |
| V full_rk3 d2 | 10 | 53.0 | 53.0 | 53.0 | 155.0 | 59.5 | 0.56 |
| V full_rk3 d3 | 10 | 54.0 | 68.5 | 83.0 | 200.5 | 14.5 | 14.74 |
| VG full d7-u070 | 10 | 43.0 | 43.0 | 43.0 | 215.9 | 0.0 | 0.13 |
| VG full d7-u080 | 10 | 211.0 | 211.0 | 211.0 | 215.0 | 0.0 | 0.05 |
| VG full d7-u090 | 10 | 211.0 | 211.0 | 211.0 | 215.0 | 0.0 | 0.13 |
| VG full_no_dst_risk d7-u070 | 10 | 44.0 | 44.0 | 44.0 | 215.0 | 0.0 | 0.06 |
| VG full_no_dst_risk d7-u080 | 10 | 211.0 | 211.0 | 211.0 | 215.5 | 0.0 | 0.05 |
| VG full_no_dst_risk d7-u090 | 10 | 211.0 | 211.0 | 211.0 | 216.0 | 0.0 | 0.36 |

Main test of plans B / B2 (Full vs baseline, exact Wilcoxon, Holm over the plan's baselines):

| plan metric | baseline | pairs | won/tied/lost | p exact | p Holm |
|---|---|---|---|---|---|
| B m2_count_s | static | 50 | 32/13/5 | 7.5e-09 | 3e-08 |
| B m2_count_s | threshold | 50 | 22/14/14 | 0.038 | 0.075 |
| B m2_count_s | forecast_only | 50 | 25/12/13 | 0.00093 | 0.0028 |
| B m2_count_s | ndt_no_feedback | 50 | 17/12/21 | 0.32 | 0.32 |
| B m2_dt_s | static | 50 | 37/5/8 | 2.5e-08 | 1e-07 |
| B m2_dt_s | threshold | 50 | 27/5/18 | 0.08 | 0.16 |
| B m2_dt_s | forecast_only | 50 | 28/5/17 | 0.0035 | 0.01 |
| B m2_dt_s | ndt_no_feedback | 50 | 20/2/28 | 0.28 | 0.28 |
