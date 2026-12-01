# Scenario G: forecast horizon h (offline, runtime forecast with the OOD gate)

RMSE ratio = model / persistence (< 1 = better than persistence). Rule: [U_hat + m_f >= 1] or [U(t) >= 1]; FA false alarm rate, MO missed overload rate.

| h (s) | m_f | test RMSE ratio | test cov. | test FA | test MO | hot-switch RMSE ratio | hot-switch cov. | hot-switch MO |
|---|---|---|---|---|---|---|---|---|
| 1 | 0.079 | 0.715 | 0.945 | 0.111 | 0.028 | 1.003 | 0.933 | 0.515 |
| 3 | 0.100 | 0.676 | 0.907 | 0.136 | 0.065 | 1.015 | 0.920 | 0.605 |
| 5 | 0.125 | 0.687 | 0.896 | 0.166 | 0.091 | 1.052 | 0.920 | 0.618 |
