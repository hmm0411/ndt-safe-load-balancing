# Exploration: margin m_U, cooldown and feedback (seeds 9801-9810, offline)

Not a confirmatory result: these seeds were already seen. Used only to decide on a declared v2 run on fresh seeds.

## 1. m_U in the closed loop (e = observed - predicted U_dst)

| group | n | mean e | q50 | q90 | q95 (finite-sample) | max | coverage of deployed m_U | observed U_dst >= 1 |
|---|---|---|---|---|---|---|---|---|
| all | 1202 | -0.059 | -0.065 | 0.027 | 0.047 | 0.112 | 1.000 | 7 |
| method forecast_only | 80 | -0.022 | -0.000 | 0.043 | 0.069 | 0.082 | – | 0 |
| workload burst | 112 | -0.099 | -0.103 | -0.005 | -0.001 | 0.007 | 1.000 | 0 |
| workload gradual | 263 | -0.056 | -0.072 | 0.037 | 0.054 | 0.112 | 1.000 | 0 |
| workload oscillating | 245 | -0.070 | -0.093 | 0.027 | 0.045 | 0.094 | 1.000 | 0 |
| workload stable | 70 | -0.117 | -0.129 | -0.009 | -0.000 | 0.032 | 1.000 | 0 |
| method full | 201 | -0.090 | -0.099 | -0.007 | 0.008 | 0.095 | 1.000 | 0 |
| workload hot_switch | 200 | -0.064 | -0.076 | 0.004 | 0.025 | 0.103 | 1.000 | 0 |
| method ndt_no_feedback | 97 | -0.104 | -0.102 | -0.067 | -0.049 | 0.025 | 1.000 | 0 |
| method threshold | 324 | -0.011 | 0.003 | 0.046 | 0.061 | 0.103 | – | 7 |
| method full_analytical | 103 | 0.001 | -0.001 | 0.062 | 0.083 | 0.112 | 1.000 | 0 |
| method full_no_cooldown | 212 | -0.088 | -0.088 | -0.014 | 0.021 | 0.103 | 1.000 | 0 |
| method full_random_rank | 110 | -0.095 | -0.099 | -0.044 | 0.003 | 0.025 | 1.000 | 0 |
| method full_zero_margin | 75 | -0.108 | -0.104 | -0.079 | -0.059 | -0.027 | 1.000 | 0 |
| D7 | 312 | -0.022 | 0.000 | 0.045 | 0.061 | 0.098 | 1.000 | 7 |

## 2. D7, Full: first at-risk decision unlocked by a margin m (deployed 0.1386)

Cell = episodes unlocked / episodes; in brackets the mean estimated P(U_dst >= 1) of the best unlocked candidate (empirical errors of section 1, all groups).

| level | m = 0.1386 | m = 0.12 | m = 0.1 | m = 0.08 | m = 0.06 | m = 0.04 | m = 0 |
|---|---|---|---|---|---|---|---|
| d7-u050 | 10/10 (0.00) | 10/10 (0.00) | 10/10 (0.00) | 10/10 (0.00) | 10/10 (0.00) | 10/10 (0.00) | 10/10 (0.00) |
| d7-u060 | 10/10 (0.00) | 10/10 (0.00) | 10/10 (0.00) | 10/10 (0.00) | 10/10 (0.00) | 10/10 (0.00) | 10/10 (0.00) |
| d7-u070 | 6/10 (0.00) | 6/10 (0.00) | 6/10 (0.00) | 6/10 (0.00) | 6/10 (0.00) | 6/10 (0.00) | 6/10 (0.00) |
| d7-u080 | 0/10 (–) | 0/10 (–) | 0/10 (–) | 2/10 (0.00) | 3/10 (0.01) | 3/10 (0.01) | 3/10 (0.01) |
| d7-u090 | 0/10 (–) | 0/10 (–) | 0/10 (–) | 0/10 (–) | 1/10 (0.02) | 1/10 (0.02) | 1/10 (0.02) |

Why candidates failed at the first at-risk decision (count of candidates), and the status of every at-risk decision after warm-up:

- d7-u050: failed {'pass': 300, 'DESTINATION_ALREADY_AT_RISK': 40, 'DESTINATION_ALREADY_AT_RISK + DST_UTILIZATION_UNSAFE': 20}; statuses {'SELECTED': 144, 'NO_SAFE_ACTION': 68, 'COMMITTED': 30, 'DEFERRED': 755, 'NO_BENEFICIAL_ACTION': 260}
- d7-u060: failed {'pass': 300}; statuses {'SELECTED': 163, 'NO_SAFE_ACTION': 12, 'COMMITTED': 30, 'DEFERRED': 646, 'NO_BENEFICIAL_ACTION': 1}
- d7-u070: failed {'pass': 180, 'DESTINATION_ALREADY_AT_RISK': 360, 'DESTINATION_ALREADY_AT_RISK + DST_UTILIZATION_UNSAFE': 120}; statuses {'SELECTED': 168, 'COMMITTED': 31, 'DEFERRED': 687, 'NO_SAFE_ACTION': 7}
- d7-u080: failed {'DST_UTILIZATION_UNSAFE': 100, 'DESTINATION_ALREADY_AT_RISK + DST_UTILIZATION_UNSAFE': 860}; statuses {'NO_SAFE_ACTION': 1388, 'NO_BENEFICIAL_ACTION': 95, 'COMMITTED': 4, 'DEFERRED': 78}
- d7-u090: failed {'DST_UTILIZATION_UNSAFE': 120, 'DESTINATION_ALREADY_AT_RISK + DST_UTILIZATION_UNSAFE': 720}; statuses {'NO_SAFE_ACTION': 1510}

## 3. Full, scenario B: at-risk decisions blocked by the cooldown (deployed 37 s)

| workload | episodes | blocked | unblocked if 37 s | unblocked if 30 s | unblocked if 25 s | unblocked if 20 s | unblocked if 15 s | unblocked if 10 s |
|---|---|---|---|---|---|---|---|---|
| burst | 10 | 14 | 0 | 0 | 0 | 0 | 3 | 8 |
| gradual | 10 | 448 | 5 | 104 | 186 | 267 | 350 | 428 |
| hot_switch | 10 | 375 | 0 | 50 | 101 | 166 | 244 | 321 |
| oscillating | 10 | 135 | 0 | 8 | 23 | 70 | 91 | 117 |
| stable | 10 | 2 | 0 | 0 | 0 | 0 | 0 | 2 |

## 4. Feedback: how far the margins moved (scenario B)

| method | episodes | m_U updates | m_U first (median) | m_U last (median) | m_f span per controller (median / max) |
|---|---|---|---|---|---|
| full | 50 | 106 | 0.1376 | 0.1356 | 0.0320 / 0.0782 |
| ndt_no_feedback | 50 | 0 | – | – | 0.0000 / 0.0000 |
