# Clean episodes: twin fidelity, runtime horizon, R95 proxy

Runs: /home/tntvy112_gmail_com/w15-day5/data/experiment_runs/campaign_2c (prefixes B2-), 150 episodes, warm-up 30.0 s dropped. Hard Gate limits: age <= 2500.0 ms, completeness >= 1.0, twinning rate >= 0.95.

## 1. Twin fidelity

Invalid within 40.0 s after an executed migration's transaction = 'after migration'. Reasons can overlap.

| method | episodes | snapshots | valid share | invalid (after migration) | episodes with invalid | longest invalid run (snapshots) | stale | incomplete | inconsistent | twinning | other | min twinning rate | quality score (median of episode means) | INVALID_SNAPSHOT decisions |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| full | 50 | 10625 | 0.9800 | 213 (151) | 50 | 3 | 0 | 0 | 213 | 0 | 0 | – | – | 0 |
| static | 50 | 10624 | 0.9944 | 60 (0) | 50 | 2 | 0 | 0 | 60 | 0 | 0 | – | – | 0 |
| threshold | 50 | 10622 | 0.9765 | 250 (188) | 50 | 2 | 0 | 0 | 250 | 0 | 0 | – | – | 0 |
| all | 150 | 31871 | 0.9836 | 523 (339) | 150 | 3 | 0 | 0 | 523 | 0 | 0 | – | – | 0 |

## 2. Forecast horizon from measured latencies (estimate_horizon)

Pooled P95 (nearest rank). Decision time: EXECUTE decisions of method `full`; transaction: every executed migration.

| quantity | n | P95 (ms) |
|---|---|---|
| collection latency (max over controllers) | 0 | – |
| age of the twin | 0 | – |
| decision time | 8033 | 1.55 |
| transaction time | 198 | 2062.2 |

Required lead time (collection + decision + transaction): – s -> h = – steps of 1.0 s. With the twin's age instead of the collection latency: – s -> h = –. Deployed (provisional): 3 steps.

## 3. R95 proxy: controller response_p95_ms against utilization

0 controller samples; Spearman rho(U, response_p95_ms) = –.

| U from | U to | n | median (ms) | P95 (ms) |
|---|---|---|---|---|
| 0.0 | 0.500 | 0 | – | – |
| 0.5 | 0.800 | 0 | – | – |
| 0.8 | 1.000 | 0 | – | – |
| 1.0 | 1.200 | 0 | – | – |
| 1.2 | – | 0 | – | – |

Median over episodes of the episode P95 of the busiest controller's response_p95_ms (ms):

| method |  |
|---|
