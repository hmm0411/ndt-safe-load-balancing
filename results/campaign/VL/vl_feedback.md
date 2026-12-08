# Plan VL: feedback over 1200 s (descriptive)

m_f: largest controller margin (median over episodes) at each phase end; coverage = 1 - misses / updates of the one-sided forecast error, every controller. m_U coverage: committed, unconfounded migrations with U_dst <= predicted + the margin the decision used.

| method workload | episodes | last snapshot (min, s) | M2 by phase (30-300 / 300-600 / 600-900 / 900-end) | m_f initial | m_f by phase | m_f coverage | m_U updates | m_U final | m_U coverage (n) |
|---|---|---|---|---|---|---|---|---|---|
| full hot_switch | 10 | 1204 | 7.5 / 0.0 / 0.0 / 0.0 | 0.100 | 0.095 / 0.058 / 0.018 / 0.023 | 0.964 | 43 | 0.135 | 1.000 (43) |
| full oscillating | 10 | 1204 | 1.5 / 0.0 / 0.0 / 0.0 | 0.100 | 0.156 / 0.149 / 0.149 / 0.148 | 0.956 | 42 | 0.135 | 1.000 (42) |
| ndt_no_feedback hot_switch | 10 | 1205 | 7.5 / 0.5 / 0.0 / 0.5 | 0.100 | 0.100 / 0.100 / 0.100 / 0.100 | 0.983 | 0 | - | 1.000 (68) |
| ndt_no_feedback oscillating | 10 | 1204 | 1.0 / 0.0 / 0.0 / 0.0 | 0.100 | 0.100 / 0.100 / 0.100 / 0.100 | 0.920 | 0 | - | 1.000 (41) |
