# Plan VX (descriptive)

## d8 flapping telemetry (c2 frozen 5 s of every 10 s, 30-90 s)

| method | episodes | executed in window (episodes) | to c2 in window | on invalid | ready after fault (median s) | c2 overload after (median s) | M2 (median s) |
|---|---|---|---|---|---|---|---|
| full | 10 | 0 (0) | 0 | 0 | 44.85 | 18.00 | 127.50 |
| full_rk3 | 10 | 0 (0) | 0 | 0 | 0.40 | 12.00 | 86.50 |

Hard Gate inside the window (34-90 s, after the 4 s grace), all episodes:

| method | decisions | passed the gate (share) | gate changes | executed before the fault took effect | unsafe |
|---|---|---|---|---|---|
| full | 531 | 0 (0.00) | 0 | 9 | 3 |
| full_rk3 | 531 | 246 (0.46) | 110 | 9 | 2 |

## Cooldown: fixed 37 s, state-aware, none (V seeds 9961-9970)

| workload method | episodes | M2 median | migrations | ping-pongs | unsafe |
|---|---|---|---|---|---|
| gradual full | 10 | 14.00 | 30 | 0 | 0 |
| gradual full_cv2 | 10 | 3.00 | 46 | 0 | 0 |
| gradual full_no_cooldown | 10 | 2.50 | 47 | 0 | 0 |
| oscillating full | 10 | 1.00 | 30 | 0 | 0 |
| oscillating full_cv2 | 10 | 1.00 | 35 | 0 | 0 |
| oscillating full_no_cooldown | 10 | 0.50 | 37 | 0 | 0 |
| hot_switch full | 10 | 8.00 | 26 | 0 | 0 |
| hot_switch full_cv2 | 10 | 3.50 | 61 | 0 | 0 |
| hot_switch full_no_cooldown | 10 | 9.00 | 67 | 2 | 0 |
