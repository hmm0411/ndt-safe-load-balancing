# Scenario F: sampled regret of the ranking (oracle, one shot)

Regret = outcome of rank 1 (Full's choice) - best outcome over the ranks that migrated, same workload and seed; 0 = Full's choice was the best sampled.

| outcome | cells | rank 1 best | median regret | max regret |
|---|---|---|---|---|
| imbalance i after | 6 | 1 | 0.001 | 0.001 |
| U_dst after | 6 | 2 | 0.001 | 0.001 |
| U_src after | 6 | 1 | 0 | 0.001 |
| M2 overload time (s) | 6 | 2 | 4.5 | 13 |

## Per workload and seed (imbalance i after)

| workload | seed | rank 1 | rank 2 | rank 3 | rank 4 | rank 5 | best | regret |
|---|---|---|---|---|---|---|---|---|
| gradual | 9801 | 0.16 | 0.16 | 0.158 | 0.16 | 0.16 | 3 | 0.001 |
| gradual | 9802 | 0.159 | 0.159 | 0.16 | 0.16 | 0.16 | 1 | 0 |
| gradual | 9803 | 0.16 | 0.16 | 0.16 | 0.16 | 0.159 | 5 | 0 |
| hot_switch | 9801 | 0.128 | 0.131 | 0.128 | 0.128 | 0.128 | 5 | 0.001 |
| hot_switch | 9802 | 0.128 | 0.128 | 0.13 | 0.128 | 0.128 | 2 | 0.001 |
| hot_switch | 9803 | 0.128 | 0.128 | 0.128 | 0.128 | 0.128 | 2 | 0.001 |

Statuses of the one shot: full_rank1:COMMITTED 6, full_rank2:COMMITTED 6, full_rank3:COMMITTED 6, full_rank4:COMMITTED 6, full_rank5:COMMITTED 6

Limit: the ranks of one cell are separate runs; part of a difference is run-to-run noise, not the choice.
