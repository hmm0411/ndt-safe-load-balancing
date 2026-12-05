# Clean episodes: twin fidelity, runtime horizon, R95 proxy

Runs: data/experiment_runs/campaign_4c (prefixes B-, C-, F-), 480 episodes, warm-up 30.0 s dropped.

## 1. Twin fidelity

Snapshot columns read the stored NetworkSnapshot quality (fresh, complete, consistent; reasons can overlap). Invalid within 40.0 s after an executed migration's transaction = 'after migration'. The Hard Gate (which also needs twinning rate >= 0.95) is read from the decisions: INVALID_SNAPSHOT / all decisions after the warm-up.

| method | episodes | snapshots | valid share | invalid (after migration) | episodes with invalid | longest invalid run (snapshots) | stale | incomplete | inconsistent | other | min role consistency | role consistency (median of episode means) | decisions | INVALID_SNAPSHOT (share) |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| forecast_only | 50 | 10764 | 0.9776 | 241 (137) | 50 | 3 | 0 | 0 | 241 | 0 | 0.000 | 0.9948 | 7904 | 0 (0.0000) |
| full | 50 | 10766 | 0.9717 | 305 (200) | 50 | 3 | 0 | 0 | 305 | 0 | 0.000 | 0.9943 | 7837 | 0 (0.0000) |
| full_analytical | 50 | 10778 | 0.9731 | 290 (171) | 50 | 3 | 0 | 0 | 290 | 0 | 0.000 | 0.9930 | 7848 | 0 (0.0000) |
| full_no_cooldown | 50 | 10778 | 0.9605 | 426 (317) | 50 | 3 | 0 | 0 | 426 | 0 | 0.000 | 0.9935 | 7652 | 1 (0.0001) |
| full_random_rank | 50 | 10771 | 0.9731 | 290 (179) | 50 | 3 | 0 | 0 | 290 | 0 | 0.000 | 0.9937 | 7829 | 0 (0.0000) |
| full_rank1 | 6 | 1292 | 0.9830 | 22 (9) | 6 | 3 | 0 | 0 | 22 | 0 | 0.000 | 0.9958 | 954 | 0 (0.0000) |
| full_rank2 | 6 | 1296 | 0.9823 | 23 (9) | 6 | 3 | 0 | 0 | 23 | 0 | 0.000 | 0.9931 | 953 | 0 (0.0000) |
| full_rank3 | 6 | 1294 | 0.9845 | 20 (7) | 6 | 3 | 0 | 0 | 20 | 0 | 0.000 | 0.9953 | 952 | 0 (0.0000) |
| full_rank4 | 6 | 1293 | 0.9830 | 22 (8) | 6 | 3 | 0 | 0 | 22 | 0 | 0.000 | 0.9941 | 953 | 0 (0.0000) |
| full_rank5 | 6 | 1294 | 0.9845 | 20 (7) | 6 | 3 | 0 | 0 | 20 | 0 | 0.000 | 0.9932 | 954 | 0 (0.0000) |
| full_zero_margin | 50 | 10771 | 0.9776 | 241 (130) | 50 | 3 | 0 | 0 | 241 | 0 | 0.000 | 0.9941 | 7919 | 0 (0.0000) |
| ndt_no_feedback | 50 | 10761 | 0.9742 | 278 (171) | 50 | 3 | 0 | 0 | 278 | 0 | 0.000 | 0.9945 | 7861 | 0 (0.0000) |
| static | 50 | 10771 | 0.9900 | 108 (0) | 50 | 3 | 0 | 0 | 108 | 0 | 0.000 | 0.9942 | 8045 | 0 (0.0000) |
| threshold | 50 | 10767 | 0.9718 | 304 (198) | 50 | 3 | 0 | 0 | 304 | 0 | 0.000 | 0.9945 | 7855 | 0 (0.0000) |
| all | 480 | 103396 | 0.9750 | 2590 (1543) | 480 | 3 | 0 | 0 | 2590 | 0 | 0.000 | 0.9942 | 75516 | 1 (0.0000) |

## 2. Forecast horizon from measured latencies (estimate_horizon)

Pooled P95 (nearest rank). Decision time: EXECUTE decisions of method `full`; transaction: every executed migration.

| quantity | n | P95 (ms) |
|---|---|---|
| collection latency recorded with each decision | 75516 | 999.5 |
| data age of the snapshot (max_data_age_ms) | 103396 | 1052.3 |
| decision time | 7837 | 10.55 |
| transaction time | 920 | 2186.9 |

Required lead time (collection + decision + transaction): 3.197 s -> h = 4 steps of 1.0 s. With the data age instead of the collection latency: 3.250 s -> h = 4. Deployed (provisional): 3 steps.

## 3. R95 proxy: controller response_p95_ms against utilization

413584 controller samples; Spearman rho(U, response_p95_ms) = -0.290.

| U from | U to | n | median (ms) | P95 (ms) |
|---|---|---|---|---|
| 0.0 | 0.500 | 13917 | 0.884 | 1.099 |
| 0.5 | 0.800 | 356720 | 0.985 | 1.100 |
| 0.8 | 1.000 | 36655 | 0.906 | 1.018 |
| 1.0 | 1.200 | 5744 | 0.827 | 0.988 |
| 1.2 | – | 548 | 0.719 | 0.817 |

Median over episodes of the episode P95 of the busiest controller's response_p95_ms (ms):

| method | burst | gradual | hot_switch | oscillating | stable |
|---|---|---|---|---|---|
| forecast_only | 1.078 | 1.065 | 1.101 | 1.084 | 1.088 |
| full | 1.083 | 1.040 | 1.080 | 1.082 | 1.069 |
| full_analytical | 1.113 | 1.098 | 1.117 | 1.120 | 1.094 |
| full_no_cooldown | 1.099 | 1.069 | 1.108 | 1.101 | 1.151 |
| full_random_rank | 1.109 | 1.068 | 1.122 | 1.117 | 1.098 |
| full_rank1 | – | 1.184 | 1.077 | – | – |
| full_rank2 | – | 1.107 | 1.305 | – | – |
| full_rank3 | – | 1.145 | 1.085 | – | – |
| full_rank4 | – | 1.311 | 1.089 | – | – |
| full_rank5 | – | 1.182 | 1.096 | – | – |
| full_zero_margin | 1.086 | 1.113 | 1.125 | 1.108 | 1.101 |
| ndt_no_feedback | 1.087 | 1.053 | 1.071 | 1.086 | 1.077 |
| static | 1.073 | 1.032 | 1.093 | 1.080 | 1.058 |
| threshold | 1.059 | 1.044 | 1.083 | 1.079 | 1.064 |
