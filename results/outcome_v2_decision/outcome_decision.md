# Outcome models at the Safety Gate (u_dst_post, post-migration-v2)

Models: {'analytical': 'analytical', 'best_direct': 'direct_rf', 'best_hybrid': 'hybrid_rf'}; H4 beta = 1.0 (validation margins {'0.0': 0.2843255101902358, '0.25': 0.22604422688633152, '0.5': 0.20341380042421497, '0.75': 0.18728508911807085, '1.0': 0.17088113535775817}). accept = y_hat + m <= 1, unsafe = y >= 1.

| split | model | margin | rmse | mae | mean_signed_error | p95_under | max_under | coverage | accepted | unsafe | false_safe | false_unsafe | unsafe_acceptance_rate | safe_rejection_rate |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| validation | analytical | 0.2843 | 0.1473 | 0.1134 | 0.0346 | 0.2740 | 0.3898 | 0.9600 | 36 | 59 | 0 | 55 | 0.0000 | 0.6044 |
| validation | best_direct | 0.1386 | 0.0795 | 0.0661 | -0.0015 | 0.1337 | 0.2118 | 0.9600 | 44 | 59 | 0 | 47 | 0.0000 | 0.5165 |
| validation | best_hybrid | 0.1709 | 0.0781 | 0.0576 | 0.0099 | 0.1698 | 0.2154 | 0.9600 | 42 | 59 | 0 | 49 | 0.0000 | 0.5385 |
| validation | h4_shrinkage | 0.1709 | 0.0781 | 0.0576 | 0.0099 | 0.1698 | 0.2154 | 0.9600 | 42 | 59 | 0 | 49 | 0.0000 | 0.5385 |
| test | analytical | 0.2843 | 0.1485 | 0.1149 | 0.0294 | 0.2859 | 0.3676 | 0.9467 | 35 | 59 | 1 | 57 | 0.0286 | 0.6264 |
| test | best_direct | 0.1386 | 0.0827 | 0.0705 | 0.0027 | 0.1436 | 0.1822 | 0.9467 | 42 | 59 | 1 | 50 | 0.0238 | 0.5495 |
| test | best_hybrid | 0.1709 | 0.0839 | 0.0618 | 0.0086 | 0.1783 | 0.2070 | 0.9333 | 41 | 59 | 2 | 52 | 0.0488 | 0.5714 |
| test | h4_shrinkage | 0.1709 | 0.0839 | 0.0618 | 0.0086 | 0.1783 | 0.2070 | 0.9333 | 41 | 59 | 2 | 52 | 0.0488 | 0.5714 |

Test disagreement of the gate verdicts: {'analytical vs best_direct': 17, 'analytical vs best_hybrid': 14, 'analytical vs h4_shrinkage': 14, 'best_direct vs best_hybrid': 5, 'best_direct vs h4_shrinkage': 5, 'best_hybrid vs h4_shrinkage': 0, 'any': 18}

## Test by group

| group | value | model | n | rmse | mean signed | coverage | false-safe | false-unsafe |
|---|---|---|---|---|---|---|---|---|
| workload | burst | analytical | 30 | 0.1594 | 0.0675 | 0.9333 | 1 | 14 |
| workload | burst | best_direct | 30 | 0.1076 | 0.0183 | 0.7667 | 1 | 12 |
| workload | burst | best_hybrid | 30 | 0.0979 | 0.0476 | 0.8333 | 1 | 12 |
| workload | burst | h4_shrinkage | 30 | 0.0979 | 0.0476 | 0.8333 | 1 | 12 |
| workload | gradual | analytical | 30 | 0.1657 | -0.0086 | 0.9667 | 0 | 11 |
| workload | gradual | best_direct | 30 | 0.0611 | -0.0119 | 1.0000 | 0 | 11 |
| workload | gradual | best_hybrid | 30 | 0.0586 | -0.0154 | 1.0000 | 0 | 11 |
| workload | gradual | h4_shrinkage | 30 | 0.0586 | -0.0154 | 1.0000 | 0 | 11 |
| workload | hot_switch | analytical | 30 | 0.0927 | -0.0309 | 1.0000 | 0 | 10 |
| workload | hot_switch | best_direct | 30 | 0.0897 | -0.0165 | 1.0000 | 0 | 9 |
| workload | hot_switch | best_hybrid | 30 | 0.0822 | -0.0391 | 1.0000 | 0 | 10 |
| workload | hot_switch | h4_shrinkage | 30 | 0.0822 | -0.0391 | 1.0000 | 0 | 10 |
| workload | oscillating | analytical | 30 | 0.1734 | 0.0303 | 0.9333 | 0 | 10 |
| workload | oscillating | best_direct | 30 | 0.0839 | 0.0338 | 0.9667 | 0 | 7 |
| workload | oscillating | best_hybrid | 30 | 0.0997 | 0.0348 | 0.9000 | 1 | 8 |
| workload | oscillating | h4_shrinkage | 30 | 0.0997 | 0.0348 | 0.9000 | 1 | 8 |
| workload | stable | analytical | 30 | 0.1369 | 0.0889 | 0.9000 | 0 | 12 |
| workload | stable | best_direct | 30 | 0.0613 | -0.0101 | 1.0000 | 0 | 11 |
| workload | stable | best_hybrid | 30 | 0.0741 | 0.0149 | 0.9333 | 0 | 11 |
| workload | stable | h4_shrinkage | 30 | 0.0741 | 0.0149 | 0.9333 | 0 | 11 |
| destination_load_level | 0.45 | analytical | 30 | 0.1283 | 0.0153 | 1.0000 | 0 | 3 |
| destination_load_level | 0.45 | best_direct | 30 | 0.0802 | -0.0035 | 0.9333 | 0 | 1 |
| destination_load_level | 0.45 | best_hybrid | 30 | 0.0875 | 0.0023 | 1.0000 | 0 | 2 |
| destination_load_level | 0.45 | h4_shrinkage | 30 | 0.0875 | 0.0023 | 1.0000 | 0 | 2 |
| destination_load_level | 0.75 | analytical | 30 | 0.1604 | 0.0268 | 0.9000 | 1 | 23 |
| destination_load_level | 0.75 | best_direct | 30 | 0.0929 | -0.0005 | 0.8667 | 1 | 14 |
| destination_load_level | 0.75 | best_hybrid | 30 | 0.1046 | 0.0160 | 0.8667 | 1 | 15 |
| destination_load_level | 0.75 | h4_shrinkage | 30 | 0.1046 | 0.0160 | 0.8667 | 1 | 15 |
| destination_load_level | 0.85 | analytical | 30 | 0.1478 | 0.0161 | 0.9667 | 0 | 14 |
| destination_load_level | 0.85 | best_direct | 30 | 0.0809 | 0.0133 | 1.0000 | 0 | 16 |
| destination_load_level | 0.85 | best_hybrid | 30 | 0.0765 | -0.0002 | 0.9667 | 1 | 16 |
| destination_load_level | 0.85 | h4_shrinkage | 30 | 0.0765 | -0.0002 | 0.9667 | 1 | 16 |
| destination_load_level | 0.92 | analytical | 30 | 0.1429 | 0.0437 | 0.9333 | 0 | 11 |
| destination_load_level | 0.92 | best_direct | 30 | 0.0762 | -0.0077 | 1.0000 | 0 | 13 |
| destination_load_level | 0.92 | best_hybrid | 30 | 0.0614 | 0.0086 | 0.9333 | 0 | 13 |
| destination_load_level | 0.92 | h4_shrinkage | 30 | 0.0614 | 0.0086 | 0.9333 | 0 | 13 |
| destination_load_level | 0.98 | analytical | 30 | 0.1607 | 0.0452 | 0.9333 | 0 | 6 |
| destination_load_level | 0.98 | best_direct | 30 | 0.0823 | 0.0120 | 0.9333 | 0 | 6 |
| destination_load_level | 0.98 | best_hybrid | 30 | 0.0836 | 0.0161 | 0.9000 | 0 | 6 |
| destination_load_level | 0.98 | h4_shrinkage | 30 | 0.0836 | 0.0161 | 0.9000 | 0 | 6 |
| direction | c1->c2 | analytical | 75 | 0.1503 | 0.0243 | 0.9333 | 1 | 27 |
| direction | c1->c2 | best_direct | 75 | 0.0827 | -0.0011 | 0.9467 | 0 | 23 |
| direction | c1->c2 | best_hybrid | 75 | 0.0870 | 0.0063 | 0.9333 | 1 | 25 |
| direction | c1->c2 | h4_shrinkage | 75 | 0.0870 | 0.0063 | 0.9333 | 1 | 25 |
| direction | c2->c1 | analytical | 75 | 0.1467 | 0.0346 | 0.9600 | 0 | 30 |
| direction | c2->c1 | best_direct | 75 | 0.0827 | 0.0065 | 0.9467 | 1 | 27 |
| direction | c2->c1 | best_hybrid | 75 | 0.0807 | 0.0109 | 0.9333 | 1 | 27 |
| direction | c2->c1 | h4_shrinkage | 75 | 0.0807 | 0.0109 | 0.9333 | 1 | 27 |
| switch_share_group | high | analytical | 8 | 0.1232 | -0.0858 | 1.0000 | 0 | 2 |
| switch_share_group | high | best_direct | 8 | 0.0763 | -0.0343 | 1.0000 | 0 | 1 |
| switch_share_group | high | best_hybrid | 8 | 0.1112 | -0.0897 | 1.0000 | 0 | 2 |
| switch_share_group | high | h4_shrinkage | 8 | 0.1112 | -0.0897 | 1.0000 | 0 | 2 |
| switch_share_group | low | analytical | 79 | 0.1533 | 0.0537 | 0.9620 | 0 | 36 |
| switch_share_group | low | best_direct | 79 | 0.0826 | 0.0004 | 0.9494 | 0 | 35 |
| switch_share_group | low | best_hybrid | 79 | 0.0758 | 0.0104 | 0.9494 | 0 | 35 |
| switch_share_group | low | h4_shrinkage | 79 | 0.0758 | 0.0104 | 0.9494 | 0 | 35 |
| switch_share_group | medium | analytical | 63 | 0.1454 | 0.0136 | 0.9206 | 1 | 19 |
| switch_share_group | medium | best_direct | 63 | 0.0835 | 0.0103 | 0.9365 | 1 | 14 |
| switch_share_group | medium | best_hybrid | 63 | 0.0894 | 0.0187 | 0.9048 | 2 | 15 |
| switch_share_group | medium | h4_shrinkage | 63 | 0.0894 | 0.0187 | 0.9048 | 2 | 15 |
| u_dst_bin | >= 0.9 | analytical | 83 | 0.1591 | 0.0295 | 0.9398 | 1 | 27 |
| u_dst_bin | >= 0.9 | best_direct | 83 | 0.0852 | 0.0027 | 0.9759 | 0 | 30 |
| u_dst_bin | >= 0.9 | best_hybrid | 83 | 0.0808 | 0.0046 | 0.9277 | 1 | 30 |
| u_dst_bin | >= 0.9 | h4_shrinkage | 83 | 0.0808 | 0.0046 | 0.9277 | 1 | 30 |
| u_dst_bin | [0.0, 0.5) | analytical | 14 | 0.0985 | 0.0339 | 1.0000 | 0 | 1 |
| u_dst_bin | [0.0, 0.5) | best_direct | 14 | 0.0605 | 0.0038 | 1.0000 | 0 | 0 |
| u_dst_bin | [0.0, 0.5) | best_hybrid | 14 | 0.0790 | 0.0207 | 1.0000 | 0 | 0 |
| u_dst_bin | [0.0, 0.5) | h4_shrinkage | 14 | 0.0790 | 0.0207 | 1.0000 | 0 | 0 |
| u_dst_bin | [0.5, 0.7) | analytical | 7 | 0.1697 | 0.0117 | 1.0000 | 0 | 0 |
| u_dst_bin | [0.5, 0.7) | best_direct | 7 | 0.0920 | 0.0162 | 0.8571 | 0 | 0 |
| u_dst_bin | [0.5, 0.7) | best_hybrid | 7 | 0.0864 | 0.0026 | 1.0000 | 0 | 0 |
| u_dst_bin | [0.5, 0.7) | h4_shrinkage | 7 | 0.0864 | 0.0026 | 1.0000 | 0 | 0 |
| u_dst_bin | [0.7, 0.9) | analytical | 46 | 0.1376 | 0.0307 | 0.9348 | 0 | 29 |
| u_dst_bin | [0.7, 0.9) | best_direct | 46 | 0.0824 | 0.0004 | 0.8913 | 1 | 20 |
| u_dst_bin | [0.7, 0.9) | best_hybrid | 46 | 0.0903 | 0.0129 | 0.9130 | 1 | 22 |
| u_dst_bin | [0.7, 0.9) | h4_shrinkage | 46 | 0.0903 | 0.0129 | 0.9130 | 1 | 22 |

## Learning curve (Direct RF, u_dst_post, validation)

| train repeats | rows | RMSE | margin | P95 under |
|---|---|---|---|---|
| r01 | 150 | 0.0885 | 0.1492 | 0.1470 |
| r01+r02 | 300 | 0.0848 | 0.1451 | 0.1421 |
| r01+r02+r03 | 450 | 0.0795 | 0.1386 | 0.1337 |
