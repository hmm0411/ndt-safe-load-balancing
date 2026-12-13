# Dashboard LIVE deployment and access

The orchestrator binds to `127.0.0.1:9000` (`scripts/start_orchestrator.sh`)
and serves the dashboard under `/dashboard/`. Keep these services on loopback;
the orchestrator's state-changing HTTP endpoints do not provide authentication.
Do not expose port 9000 or the control proxy to the public internet.

## Read-only monitoring

Start the controller(s), orchestrator and testbed using the project run
procedure. From the laptop, create an SSH tunnel to the orchestrator:

```bash
gcloud compute ssh <vm-name> --zone <zone> -- -N \
  -L 9000:127.0.0.1:9000
```

Open `http://localhost:9000/dashboard/app.html` and set Data/Mode to LIVE if
needed. The page and API share an origin through the tunnel, so the browser
does not need CORS. This mode is for monitoring; LIVE does not expose all
automatic decision records and post-migration feedback that are available in
exported Replay episodes.

## LIVE control service

The modular dashboard's control page uses `scripts/dashboard/serve_live.py`.
Run it on the prepared Linux test VM from the repository root:

```bash
python3 scripts/dashboard/serve_live.py 8080
```

By default, the control service operates on `~/ndt-live`, writes episode output
to `~/ndt-live-out`, and uses `~/ndt-venv/bin/python3`. These can be overridden
with `NDT_LIVE_REPO`, `NDT_LIVE_OUT` and `NDT_LIVE_PY`. The selected repo must
contain the campaign runner and matching configs. The service performs
preflight checks for its interpreter, sudo, required ports, output location
and episode ID; a passing preflight is not a substitute for checking the
testbed and model/capacity versions.

Tunnel the proxy port from the laptop:

```bash
gcloud compute ssh <vm-name> --zone <zone> -- -N \
  -L 8080:127.0.0.1:8080
```

Open `http://localhost:8080/dashboard/app.html`, choose LIVE, and enter the
control token obtained securely on the VM:

```bash
cat ~/.ndt-live-token
```

The token is required for `/ctl`; state-changing control requests also require
confirmation. Do not put the token in source control, a URL, a screenshot or a
public dashboard. The service can start/stop one campaign episode, request a
manual migration, pause/resume decision control, and freeze/resume/kill a
controller process. These are real operations on the testbed.

Manual migration `safe` mode asks the orchestrator's decision evaluator to
check the candidate and checks again before issuing the migration. `override`
intentionally bypasses that Safety Gate. Use it only when explicitly required
for an isolated experiment. The direct orchestrator migration endpoint is not
authenticated, which is why the orchestrator must remain loopback-only.

The control service's Start action launches
`scripts/experiments/run_campaign_episode.py` in the configured live repo. It
refuses an already-running episode, busy ports, or an episode ID that would
overwrite existing output. Check that the VM is not in use by another run
before starting or stopping anything.

## REPLAY without the testbed

Export campaign episodes with `scripts/analysis/export_episodes.py`, put the
export under the git-ignored `data/replay/` directory, then serve the
repository root:

```bash
python -m http.server 8080
```

Open `http://localhost:8080/dashboard/app.html` and select the replay dataset.
Do not use `file://`; the browser blocks module scripts and `fetch`.

## Security notes

- Do not configure a public IP or reverse proxy directly to port 9000.
- Do not expose `serve_live.py` publicly. Its token protects `/ctl`, but it is
  not a replacement for network isolation or authentication on the
  orchestrator's mutation endpoints.
- Use an SSH tunnel for remote access. Do not add credentials or machine-
  specific addresses to dashboard source files.
