# Dashboard

Two pages live here:

| File | Mode | Data |
|---|---|---|
| `index.html` | LIVE: reads the orchestrator every second (see `README_DEPLOY.md`) | `/api/v1/twin/*` on the VM |
| `app.html` | REPLAY: plays recorded campaign episodes, no VM needed | `data/replay/**/index.json`, `results/`, `data/models/` |

## Run the replay on a laptop

```bash
# 1. on the VM: export the episodes (one JSON per episode + index.json)
python3 scripts/analysis/export_episodes.py --runs data/experiment_runs/campaign_4c \
  --prefix B- C- D- DA- F- --out /tmp/replay_4c --tar /tmp/replay_4c.tar.gz
# 2. download /tmp/replay_4c.tar.gz, then in the repo root on the laptop
mkdir -p data/replay && tar -xzf replay_4c.tar.gz -C data/replay   # data/replay/ is gitignored
# 3. serve the repo root (the page reads ../data and ../results) and open the page
python3 -m http.server 8080        # Windows: python -m http.server 8080
#    http://localhost:8080/dashboard/app.html
```

Opening `app.html` as a file (`file://`) does not work: browsers block module scripts and
`fetch` there. Another data set (the 2C campaign) is chosen in Settings, or with
`app.html?data=../data/replay/replay_2c/index.json`. A link can open one moment of one
episode: `app.html?ep=D-full-d1-s9801&t=40#overview`.

## Layout

```
app.html                 shell: side menu, header, episode picker, time line
assets/app.css           same look as index.html (its rules copied), plus the replay parts
assets/js/main.js        routing, episode picker, time line, keyboard
assets/js/store.js       loaded data, replay clock, settings (localStorage)
assets/js/topology.js    controllers and the switches they own (N controllers)
assets/js/chart.js       line / bar / scatter charts with hover
assets/js/util.js        fetch, CSV, Markdown, formatting
assets/js/pages/*.js     one module per page
```

The replay format (`ndt-episode-replay-v1`) is documented in
`src/experiments/final_evaluation/replay.py`. Every value shown comes from the episode
files or from `results/` and `data/models/`; the page only computes the per-episode forecast
score (Forecast page) and the prediction errors (Calibration page) from those values.
