# Scenario G: sensitivity of m_f to alpha (runtime forecast, OOD gate on)

Deployed: alpha 0.05, |e|, global m_f 0.0958. Rule: [U_hat + m_f >= 1] or [U(t) >= 1]; FA = false alarm rate, MO = missed overload rate.

| alpha | kind | m_f mean | test cov. | test FA | test MO | hot-switch cov. | hot-switch FA | hot-switch MO |
|---|---|---|---|---|---|---|---|---|
| 0.01 | abs | 0.256 | 0.979 | 0.256 | 0.033 | 0.995 | 0.994 | 0.000 |
| 0.01 | one_sided | 0.244 | 0.979 | 0.241 | 0.033 | 0.993 | 0.992 | 0.000 |
| 0.05 | abs | 0.097 | 0.906 | 0.134 | 0.064 | 0.919 | 0.144 | 0.614 |
| 0.05 | one_sided | 0.075 | 0.885 | 0.113 | 0.074 | 0.906 | 0.120 | 0.678 |
| 0.10 | abs | 0.065 | 0.878 | 0.103 | 0.078 | 0.896 | 0.110 | 0.691 |
| 0.10 | one_sided | 0.036 | 0.841 | 0.079 | 0.082 | 0.851 | 0.080 | 0.742 |
| 0.20 | abs | 0.036 | 0.842 | 0.080 | 0.082 | 0.854 | 0.081 | 0.730 |
| 0.20 | one_sided | 0.013 | 0.757 | 0.071 | 0.087 | 0.813 | 0.066 | 0.768 |
