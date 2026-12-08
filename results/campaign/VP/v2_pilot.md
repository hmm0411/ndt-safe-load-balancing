# v2 pilot (plan VP): choice of k

Rule (declared 06/12): over all D1-D3 pilot episodes of a method, nothing executed in the fault window, no execution on an invalid snapshot, no FAILED transaction, a ready time in every episode; smallest qualifying k.

| method | episodes | executed in window | executed on invalid | FAILED | missing ready | ready after fault (s) | qualifies |
|---|---|---|---|---|---|---|---|
| full_rk3 | 6 | 0 | 0 | 0 | 0 | [3.2, 3.4, 5.0, 2.9, 3.0, 4.4] | True |
| full_rk5 | 6 | 0 | 0 | 0 | 0 | [5.0, 5.1, 4.5, 4.8, 6.5, 6.4] | True |
| full_rk10 | 6 | 0 | 0 | 0 | 0 | [10.6, 10.9, 10.1, 10.1, 11.9, 12.5] | True |

Chosen: full_rk3
