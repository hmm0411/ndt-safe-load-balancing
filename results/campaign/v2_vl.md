# Plan VL: adaptive vs fixed margins, 1200 s episodes

| metric | pairs | won/tied/lost | median improvement [95% CI] | rank-biserial | p exact |
|---|---|---|---|---|---|
| M2 | 20 | 9/2/9 | 0.00 [-1.00, 2.00] | 0.12 | 0.6773 |

Per workload:

- oscillating: won 3/10, tied 1, fixed 1.00 s, adaptive 2.00 s
- hot_switch: won 6/10, tied 1, fixed 10.00 s, adaptive 8.00 s

Secondary (sum / median):

- ndt_no_feedback: migrations 109.00 / 5.00, committed 109.00 / 5.00, unsafe_migrations 0.00 / 0.00, ping_pongs 1.00 / 0.00, overload_exposure_normalized 0.00 / 0.00, confounded_windows 0.00 / 0.00
- full: migrations 85.00 / 4.00, committed 85.00 / 4.00, unsafe_migrations 0.00 / 0.00, ping_pongs 0.00 / 0.00, overload_exposure_normalized 0.00 / 0.00, confounded_windows 0.00 / 0.00
