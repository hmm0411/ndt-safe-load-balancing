# Clean episodes: twin fidelity, runtime horizon, R95 proxy

Runs: /home/tntvy112_gmail_com/w15-day5/data/experiment_runs/campaign_2c (prefixes B2-), 150 episodes, warm-up 30.0 s dropped.

## 1. Twin fidelity

Snapshot columns read the stored NetworkSnapshot quality (fresh, complete, consistent; reasons can overlap). Invalid within 40.0 s after an executed migration's transaction = 'after migration'. The Hard Gate (which also needs twinning rate >= 0.95) is read from the decisions: INVALID_SNAPSHOT / all decisions after the warm-up.

| method | episodes | snapshots | valid share | invalid (after migration) | episodes with invalid | longest invalid run (snapshots) | stale | incomplete | inconsistent | other | min role consistency | role consistency (median of episode means) | decisions | INVALID_SNAPSHOT (share) |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| full | 50 | 10625 | 0.9800 | 213 (151) | 50 | 3 | 0 | 0 | 213 | 0 | 0.000 | 0.9965 | 8033 | 0 (0.0000) |
| static | 50 | 10624 | 0.9944 | 60 (0) | 50 | 2 | 0 | 0 | 60 | 0 | 0.000 | 0.9975 | 8191 | 0 (0.0000) |
| threshold | 50 | 10622 | 0.9765 | 250 (188) | 50 | 2 | 0 | 0 | 250 | 0 | 0.000 | 0.9963 | 8003 | 0 (0.0000) |
| all | 150 | 31871 | 0.9836 | 523 (339) | 150 | 3 | 0 | 0 | 523 | 0 | 0.000 | 0.9965 | 24227 | 0 (0.0000) |

## 2. Forecast horizon from measured latencies (estimate_horizon)

Pooled P95 (nearest rank). Decision time: EXECUTE decisions of method `full`; transaction: every executed migration.

| quantity | n | P95 (ms) |
|---|---|---|
| collection latency recorded with each decision | 24227 | 996.3 |
| data age of the snapshot (max_data_age_ms) | 31871 | 1008.9 |
| decision time | 8033 | 1.55 |
| transaction time | 198 | 2062.2 |

Required lead time (collection + decision + transaction): 3.060 s -> h = 4 steps of 1.0 s. With the data age instead of the collection latency: 3.073 s -> h = 4. Deployed (provisional): 3 steps.

## 3. R95 proxy: controller response_p95_ms against utilization

63742 controller samples; Spearman rho(U, response_p95_ms) = -0.497.

| U from | U to | n | median (ms) | P95 (ms) |
|---|---|---|---|---|
| 0.0 | 0.500 | 1421 | 1.004 | 1.148 |
| 0.5 | 0.800 | 46399 | 0.973 | 1.096 |
| 0.8 | 1.000 | 12865 | 0.901 | 1.018 |
| 1.0 | 1.200 | 2930 | 0.849 | 0.958 |
| 1.2 | – | 127 | 0.777 | 0.870 |

Median over episodes of the episode P95 of the busiest controller's response_p95_ms (ms):

| method | burst | gradual | hot_switch | oscillating | stable |
|---|---|---|---|---|---|
| full | 1.085 | 1.008 | 1.045 | 1.076 | 1.050 |
| static | 1.075 | 1.048 | 1.010 | 1.090 | 1.066 |
| threshold | 1.080 | 1.011 | 1.095 | 1.088 | 1.108 |
