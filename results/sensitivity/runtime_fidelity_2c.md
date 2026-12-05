# Clean episodes: twin fidelity, runtime horizon, R95 proxy

Runs: /home/tntvy112_gmail_com/w15-day5/data/experiment_runs/campaign_2c (prefixes B2-), 150 episodes; window = after the 30.0 s warm-up and up to 1 s after the episode's last decision. Later snapshots (tail) are left out: the post window without decisions up to the episode duration, then the teardown.

## 1. Twin fidelity

Snapshot columns read the stored NetworkSnapshot quality (fresh, complete, consistent; reasons can overlap). Invalid snapshots are split into: during a transaction (0.5 s before the decision to 1 s after the transaction), within 40.0 s after one, other. The Hard Gate (which also needs twinning rate >= 0.95) is read from the decisions: INVALID_SNAPSHOT / all decisions in the window.

| method | episodes | snapshots | valid share | invalid: during tx / after tx / other | episodes with invalid | longest invalid run | stale | incomplete | inconsistent | conflict kinds | min role consistency | role consistency (median of episode means) | decisions | INVALID_SNAPSHOT (share) |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| full | 50 | 8320 | 0.9819 | 151: 151 / 0 / 0 | 40 | 3 | 0 | 0 | 151 | role_mismatch 151 | 0.950 | 0.9990 | 8033 | 0 (0.0000) |
| static | 50 | 8341 | 1.0000 | 0: 0 / 0 / 0 | 0 | 0 | 0 | 0 | 0 | - | 1.000 | 1.0000 | 8191 | 0 (0.0000) |
| threshold | 50 | 8318 | 0.9774 | 188: 188 / 0 / 0 | 33 | 2 | 0 | 0 | 188 | role_mismatch 188 | 0.950 | 0.9994 | 8003 | 0 (0.0000) |
| all | 150 | 24979 | 0.9864 | 339: 339 / 0 / 0 | 73 | 3 | 0 | 0 | 339 | role_mismatch 339 | 0.950 | 1.0000 | 24227 | 0 (0.0000) |

Tail, left out above: post window 6520 snapshots, 0 invalid; after the episode duration 372 snapshots, 184 invalid.

## 2. Forecast horizon from measured latencies (estimate_horizon)

Pooled P95 (nearest rank). Decision time: EXECUTE decisions of method `full`; transaction: every executed migration.

| quantity | n | P95 (ms) |
|---|---|---|
| collection latency recorded with each decision | 24227 | 996.3 |
| data age of the snapshot (max_data_age_ms) | 24979 | 1010.9 |
| decision time | 8033 | 1.55 |
| transaction time | 198 | 2062.2 |

Required lead time (collection + decision + transaction): 3.060 s -> h = 4 steps of 1.0 s. With the data age instead of the collection latency: 3.075 s -> h = 4. Deployed (provisional): 3 steps.

## 3. R95 proxy: controller response_p95_ms against utilization

49958 controller samples; Spearman rho(U, response_p95_ms) = -0.512.

| U from | U to | n | median (ms) | P95 (ms) |
|---|---|---|---|---|
| 0.0 | 0.500 | 659 | 1.027 | 1.176 |
| 0.5 | 0.800 | 36618 | 0.975 | 1.095 |
| 0.8 | 1.000 | 10151 | 0.902 | 1.020 |
| 1.0 | 1.200 | 2403 | 0.851 | 0.955 |
| 1.2 | – | 127 | 0.777 | 0.870 |

Median over episodes of the episode P95 of the busiest controller's response_p95_ms (ms):

| method | burst | gradual | hot_switch | oscillating | stable |
|---|---|---|---|---|---|
| full | 1.065 | 1.012 | 1.051 | 1.075 | 1.043 |
| static | 1.078 | 1.051 | 1.012 | 1.092 | 1.066 |
| threshold | 1.081 | 1.014 | 1.079 | 1.101 | 1.097 |
