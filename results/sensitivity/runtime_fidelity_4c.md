# Clean episodes: twin fidelity, runtime horizon, R95 proxy

Runs: data/experiment_runs/campaign_4c (prefixes B-, C-, F-), 480 episodes, warm-up 30.0 s dropped. Hard Gate limits: age <= 2500.0 ms, completeness >= 1.0, twinning rate >= 0.95.

## 1. Twin fidelity

Invalid within 40.0 s after an executed migration's transaction = 'after migration'. Reasons can overlap.

| method | episodes | snapshots | valid share | invalid (after migration) | episodes with invalid | longest invalid run (snapshots) | stale | incomplete | inconsistent | twinning | other | min twinning rate | quality score (median of episode means) | INVALID_SNAPSHOT decisions |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| forecast_only | 50 | 10764 | 0.9776 | 241 (137) | 50 | 3 | 0 | 0 | 241 | 0 | 0 | – | – | 0 |
| full | 50 | 10766 | 0.9717 | 305 (200) | 50 | 3 | 0 | 0 | 305 | 0 | 0 | – | – | 0 |
| full_analytical | 50 | 10778 | 0.9731 | 290 (171) | 50 | 3 | 0 | 0 | 290 | 0 | 0 | – | – | 0 |
| full_no_cooldown | 50 | 10778 | 0.9605 | 426 (317) | 50 | 3 | 0 | 0 | 426 | 0 | 0 | – | – | 1 |
| full_random_rank | 50 | 10771 | 0.9731 | 290 (179) | 50 | 3 | 0 | 0 | 290 | 0 | 0 | – | – | 0 |
| full_rank1 | 6 | 1292 | 0.9830 | 22 (9) | 6 | 3 | 0 | 0 | 22 | 0 | 0 | – | – | 0 |
| full_rank2 | 6 | 1296 | 0.9823 | 23 (9) | 6 | 3 | 0 | 0 | 23 | 0 | 0 | – | – | 0 |
| full_rank3 | 6 | 1294 | 0.9845 | 20 (7) | 6 | 3 | 0 | 0 | 20 | 0 | 0 | – | – | 0 |
| full_rank4 | 6 | 1293 | 0.9830 | 22 (8) | 6 | 3 | 0 | 0 | 22 | 0 | 0 | – | – | 0 |
| full_rank5 | 6 | 1294 | 0.9845 | 20 (7) | 6 | 3 | 0 | 0 | 20 | 0 | 0 | – | – | 0 |
| full_zero_margin | 50 | 10771 | 0.9776 | 241 (130) | 50 | 3 | 0 | 0 | 241 | 0 | 0 | – | – | 0 |
| ndt_no_feedback | 50 | 10761 | 0.9742 | 278 (171) | 50 | 3 | 0 | 0 | 278 | 0 | 0 | – | – | 0 |
| static | 50 | 10771 | 0.9900 | 108 (0) | 50 | 3 | 0 | 0 | 108 | 0 | 0 | – | – | 0 |
| threshold | 50 | 10767 | 0.9718 | 304 (198) | 50 | 3 | 0 | 0 | 304 | 0 | 0 | – | – | 0 |
| all | 480 | 103396 | 0.9750 | 2590 (1543) | 480 | 3 | 0 | 0 | 2590 | 0 | 0 | – | – | 1 |

## 2. Forecast horizon from measured latencies (estimate_horizon)

Pooled P95 (nearest rank). Decision time: EXECUTE decisions of method `full`; transaction: every executed migration.

| quantity | n | P95 (ms) |
|---|---|---|
| collection latency (max over controllers) | 0 | – |
| age of the twin | 0 | – |
| decision time | 7837 | 10.55 |
| transaction time | 920 | 2186.9 |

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
