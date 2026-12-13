# Dashboard

The repository has a legacy page and a newer modular application. Neither is the
decision engine: the orchestrator owns the Twin, Safety Gate, transaction and
migration state.

| Page | Purpose | Data |
|---|---|---|
| `index.html` | Legacy LIVE/DEMO dashboard | Orchestrator API in LIVE; simulated data in DEMO |
| `app.html` | Modular LIVE and REPLAY application | LIVE APIs, or exported campaign episodes in Replay |

`app.html` supports monitoring, forecast/what-if, safety/decision inspection,
execution, feedback, experiment control, results, model views, health and
settings. The details available depend on the data source. In LIVE, the API does
not expose every automatic decision record or its full post-migration feedback;
some pages therefore show only partial information or explicitly mark fields
as not recorded. REPLAY can show richer campaign records when those records
were exported.

## REPLAY on a laptop

Export episodes on the machine that has campaign data:

```bash
python3 scripts/analysis/export_episodes.py \
  --runs data/experiment_runs/campaign_4c \
  --prefix B- C- D- DA- F- \
  --out /tmp/replay_4c --tar /tmp/replay_4c.tar.gz
```

Download and extract the archive into `data/replay/` (this directory is
git-ignored), then serve the repository root:

```bash
python -m http.server 8080
```

Open `http://localhost:8080/dashboard/app.html`. Do not open the page using
`file://`; the browser blocks its JavaScript modules and `fetch` requests.
Choose the episode dataset in Settings or pass a replay index with
`?data=../data/replay/replay_4c/index.json`.

## LIVE

For read-only monitoring, the orchestrator serves static dashboard files at
`/dashboard/` and the API on the same origin. On a remote VM, access it through
an SSH tunnel; see `README_DEPLOY.md`.

The modular app polls `/api/v1/twin/state`, `/api/v1/twin/forecast`,
`/api/v1/state` and `/health`. For LIVE experiment and operation controls,
`scripts/dashboard/serve_live.py` provides a local static server/API proxy and
`scripts/dashboard/ctl.py` implements the `/ctl` actions. The control service
requires the VM token and confirmation. Do not expose the orchestrator or
control service directly to the public internet.

The manual migration control has a `safe` mode that asks the backend Safety
Gate to evaluate the candidate before migration. An `override` is not protected
by that gate and should only be used deliberately on an isolated testbed.
Controller freeze/resume/kill actions affect real controller processes.

## Code layout

- `app.html`: application shell and shared controls.
- `assets/js/main.js`: navigation, source/mode selection, episode picker and
  timeline.
- `assets/js/store.js`: loaded episode/live state, replay clock and settings.
- `assets/js/live.js`: polls LIVE APIs and maps snapshots into the display model.
- `assets/js/liveops.js`: manual LIVE operations.
- `assets/js/pages/`: page modules; `controlv2.js` presents control and
  preflight status.
- `assets/js/topology.js`, `chart.js`, `util.js`: shared visualization and data
  helpers.

The Replay schema `ndt-episode-replay-v1` is implemented in
`src/experiments/final_evaluation/replay.py`. Exported episode values come from
the recorded run; the browser derives display-oriented forecast/calibration
metrics from those values.
