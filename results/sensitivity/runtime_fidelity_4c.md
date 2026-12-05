# Clean episodes: twin fidelity, runtime horizon, R95 proxy

Runs: data/experiment_runs/campaign_4c (prefixes B-, C-, F-), 480 episodes; window = after the 30.0 s warm-up and up to 1 s after the episode's last decision. Later snapshots (tail) are left out: the post window without decisions up to the episode duration, then the teardown.

## 1. Twin fidelity

Snapshot columns read the stored NetworkSnapshot quality (fresh, complete, consistent; reasons can overlap). Invalid snapshots are split into: during a transaction (0.5 s before the decision to 1 s after the transaction), within 40.0 s after one, other. The Hard Gate (which also needs twinning rate >= 0.95) is read from the decisions: INVALID_SNAPSHOT / all decisions in the window.

| method | episodes | snapshots | valid share | invalid: during tx / after tx / other | episodes with invalid | longest invalid run | stale | incomplete | inconsistent | conflict kinds | min role consistency | role consistency (median of episode means) | decisions | INVALID_SNAPSHOT (share) |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| forecast_only | 50 | 8312 | 0.9835 | 137: 137 / 0 / 0 | 39 | 3 | 0 | 0 | 137 | role_mismatch 137 | 0.988 | 0.9999 | 7904 | 0 (0.0000) |
| full | 50 | 8303 | 0.9759 | 200: 200 / 0 / 0 | 47 | 3 | 0 | 0 | 200 | role_mismatch 200 | 0.988 | 0.9997 | 7837 | 0 (0.0000) |
| full_analytical | 50 | 8310 | 0.9794 | 171: 171 / 0 / 0 | 42 | 3 | 0 | 0 | 171 | role_mismatch 171 | 0.988 | 0.9997 | 7848 | 0 (0.0000) |
| full_no_cooldown | 50 | 8311 | 0.9619 | 317: 317 / 0 / 0 | 48 | 3 | 0 | 0 | 317 | role_mismatch 317 | 0.988 | 0.9995 | 7652 | 1 (0.0001) |
| full_random_rank | 50 | 8303 | 0.9784 | 179: 179 / 0 / 0 | 48 | 3 | 0 | 0 | 179 | role_mismatch 179 | 0.988 | 0.9997 | 7829 | 0 (0.0000) |
| full_rank1 | 6 | 998 | 0.9910 | 9: 9 / 0 / 0 | 6 | 2 | 0 | 0 | 9 | role_mismatch 9 | 0.988 | 0.9999 | 954 | 0 (0.0000) |
| full_rank2 | 6 | 999 | 0.9910 | 9: 9 / 0 / 0 | 6 | 2 | 0 | 0 | 9 | role_mismatch 9 | 0.988 | 0.9999 | 953 | 0 (0.0000) |
| full_rank3 | 6 | 997 | 0.9930 | 7: 7 / 0 / 0 | 6 | 2 | 0 | 0 | 7 | role_mismatch 7 | 0.988 | 0.9999 | 952 | 0 (0.0000) |
| full_rank4 | 6 | 997 | 0.9920 | 8: 8 / 0 / 0 | 6 | 2 | 0 | 0 | 8 | role_mismatch 8 | 0.988 | 0.9999 | 953 | 0 (0.0000) |
| full_rank5 | 6 | 997 | 0.9930 | 7: 7 / 0 / 0 | 6 | 2 | 0 | 0 | 7 | role_mismatch 7 | 0.988 | 0.9999 | 954 | 0 (0.0000) |
| full_zero_margin | 50 | 8313 | 0.9844 | 130: 130 / 0 / 0 | 42 | 3 | 0 | 0 | 130 | role_mismatch 130 | 0.988 | 0.9998 | 7919 | 0 (0.0000) |
| ndt_no_feedback | 50 | 8304 | 0.9794 | 171: 171 / 0 / 0 | 46 | 3 | 0 | 0 | 171 | role_mismatch 171 | 0.988 | 0.9998 | 7861 | 0 (0.0000) |
| static | 50 | 8305 | 1.0000 | 0: 0 / 0 / 0 | 0 | 0 | 0 | 0 | 0 | - | 1.000 | 1.0000 | 8045 | 0 (0.0000) |
| threshold | 50 | 8308 | 0.9763 | 197: 197 / 0 / 0 | 41 | 3 | 0 | 0 | 197 | role_mismatch 197 | 0.988 | 0.9997 | 7855 | 0 (0.0000) |
| all | 480 | 79757 | 0.9807 | 1542: 1542 / 0 / 0 | 383 | 3 | 0 | 0 | 1542 | role_mismatch 1542 | 0.988 | 0.9998 | 75516 | 1 (0.0000) |

Tail, left out above: post window 21058 snapshots, 1 invalid; after the episode duration 2581 snapshots, 1047 invalid.

## 2. Forecast horizon from measured latencies (estimate_horizon)

Pooled P95 (nearest rank). Decision time: EXECUTE decisions of method `full`; transaction: every executed migration.

| quantity | n | P95 (ms) |
|---|---|---|
| collection latency recorded with each decision | 75516 | 999.5 |
| data age of the snapshot (max_data_age_ms) | 79757 | 1056.2 |
| decision time | 7837 | 10.55 |
| transaction time | 920 | 2186.9 |

Required lead time (collection + decision + transaction): 3.197 s -> h = 4 steps of 1.0 s. With the data age instead of the collection latency: 3.254 s -> h = 4. Deployed (provisional): 3 steps.

## 3. R95 proxy: controller response_p95_ms against utilization

319028 controller samples; Spearman rho(U, response_p95_ms) = -0.367.

| U from | U to | n | median (ms) | P95 (ms) |
|---|---|---|---|---|
| 0.0 | 0.500 | 3614 | 1.024 | 1.128 |
| 0.5 | 0.800 | 278371 | 0.985 | 1.102 |
| 0.8 | 1.000 | 31477 | 0.906 | 1.018 |
| 1.0 | 1.200 | 5027 | 0.827 | 0.997 |
| 1.2 | – | 539 | 0.719 | 0.823 |

Median over episodes of the episode P95 of the busiest controller's response_p95_ms (ms):

| method | burst | gradual | hot_switch | oscillating | stable |
|---|---|---|---|---|---|
| forecast_only | 1.075 | 1.057 | 1.082 | 1.080 | 1.091 |
| full | 1.086 | 1.039 | 1.084 | 1.076 | 1.064 |
| full_analytical | 1.112 | 1.098 | 1.107 | 1.109 | 1.085 |
| full_no_cooldown | 1.098 | 1.067 | 1.100 | 1.094 | 1.140 |
| full_random_rank | 1.081 | 1.071 | 1.121 | 1.104 | 1.084 |
| full_rank1 | – | 1.202 | 1.089 | – | – |
| full_rank2 | – | 1.102 | 1.241 | – | – |
| full_rank3 | – | 1.151 | 1.082 | – | – |
| full_rank4 | – | 1.320 | 1.091 | – | – |
| full_rank5 | – | 1.180 | 1.068 | – | – |
| full_zero_margin | 1.085 | 1.115 | 1.113 | 1.108 | 1.099 |
| ndt_no_feedback | 1.070 | 1.057 | 1.058 | 1.080 | 1.081 |
| static | 1.055 | 1.029 | 1.089 | 1.071 | 1.061 |
| threshold | 1.051 | 1.033 | 1.086 | 1.070 | 1.069 |
