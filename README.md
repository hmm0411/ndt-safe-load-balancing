# NDT-SDN Safe Load Balancing

This repository implements a Network Digital Twin-assisted load-balancing
research platform for multi-controller SDN. It includes Ryu controllers,
telemetry and TwinState construction, load forecasting, post-migration outcome
prediction, candidate generation, a Safety Gate and ranking, role migration
with verification/rollback, experiment pipelines, and LIVE/REPLAY dashboards.

The main runtime path is:

`OVS/Mininet + Ryu -> telemetry -> validated snapshot -> TwinState -> forecast/outcome -> decision API -> revalidation -> role migration -> verification/rollback -> feedback`

The orchestrator continuously collects and updates state. A separate closed-loop
runner calls the decision APIs periodically; starting telemetry alone does not
start automatic migrations. Code availability and unit-test results do not prove
that a workflow has been validated on the Linux/Mininet testbed.

## Repository map

- `src/controller/`: Ryu/OpenFlow event handling, reactive forwarding, roles,
  barriers, telemetry and controller REST endpoints.
- `src/orchestrator/`: FastAPI application, telemetry loop, current state,
  ownership and transaction management, forecasts, decisions and API routes.
- `src/telemetry/`, `src/schemas/`: collection, snapshot validation and shared
  data contracts.
- `src/twin/`: capacity, TwinState quality, forecasting, outcome prediction,
  candidate/gate/ranking logic and margin feedback.
- `src/execution/`: migration, verification and rollback.
- `src/experiments/`: capacity, workload, dataset, campaign and final-evaluation
  components.
- `scripts/`: launchers, experiment orchestration, training, analysis and
  dashboard control/proxy tools.
- `configs/`: topology, telemetry, models, decision policies and experiment
  contracts.
- `dashboard/`: legacy `index.html` plus the modular `app.html` for LIVE and
  REPLAY. See `dashboard/README.md` and `dashboard/README_DEPLOY.md`.
- `data/`, `evidence/`, `results/`: versioned artifacts, evidence and generated
  outputs; many are intentionally frozen or ignored by Git.
- `tests/unit/`: `unittest` coverage for logic that can run without Mininet.
- `tests/integration/`: SDN smoke tests for the prepared self-hosted runner.
- `docs/`: benchmark, dataset, artifact, evaluation and operations guides.

The root README and some historical reports may describe earlier milestones.
For runtime behavior, check the current code, YAML configuration and artifact
manifest. For the project’s current research status, update `CLAUDE.md` and the
relevant evidence rather than treating historical reports as current state.

## Branch workflow for two developers

Protected branches:

- `main`: stable thesis milestones/releases only.
- `dev`: integration branch. No direct feature coding here.

Feature branches should use one branch per feature, for example:

- `feat/role-migration-transaction`
- `feat/telemetry-state`
- `feat/capacity-benchmark`

Before starting a new feature, update `dev` first:

```bash
git checkout dev
git fetch origin
git pull --ff-only origin dev
git status
git log --oneline -5
git checkout -b feat/<feature-name>
```

**Tool/source:** Git CLI. `fetch` refreshes remote refs; `pull --ff-only` accepts only a fast-forward update and prevents an accidental merge commit on `dev`; `checkout -b` creates an isolated feature branch.

While a feature branch is in progress, sync the latest integration changes without changing `dev`:

```bash
git fetch origin
git merge origin/dev
```

Resolve conflicts on the feature branch, then run tests before pushing. Do not force-push a branch that the other developer is already using unless both people explicitly agree.

Push and open a PR:

```bash
git push -u origin feat/<feature-name>
```

PR target is `dev`. The other developer reviews it. Merge only after CI is green. After a milestone has passed the real SDN integration test, create a PR from `dev` to `main` and tag the milestone.

Recommended repository rules:

- protect `dev` and `main`;
- require pull requests rather than direct pushes;
- require the hosted CI status check before merge;
- require at least one review;
- do not let a feature PR bypass the shared-schema review when `src/schemas/` changes.

A PR checklist template is included at `.github/pull_request_template.md`.

## First clone on a machine

```bash
git clone <REPOSITORY_URL>
cd ndt-safe-load-balancing
git checkout dev
cp .env.example .env
```

**Tool/source:** Git CLI for clone/checkout; standard shell `cp` for the local environment file. Never commit `.env`.

### Ryu environment

Ryu remains separate from the orchestrator virtualenv:

```bash
source ~/ryu-venv/bin/activate
pip install -r requirements-controller-extra.txt
```

**Tool/source:** Python `venv` activation + pip. `psutil` is required to measure the CPU/RSS of the Ryu process itself.

### Orchestrator environment

```bash
python3 -m venv ~/ndt-venv
source ~/ndt-venv/bin/activate
python -m pip install --upgrade pip
pip install -r requirements-orchestrator.txt
pip install -r requirements-dev.txt
```

**Tool/source:** Python `venv` and pip. The orchestrator environment contains FastAPI/Uvicorn/Requests/PyYAML; dev dependencies provide Ruff and Mypy for CI-equivalent local checks.

## Configuration

`configs/telemetry.yaml`:

```yaml
poll_interval_seconds: 1.0
request_timeout_seconds: 1.0
snapshot_interval_seconds: 1.0
freshness_max_age_ms: 2500
twin_quality:
  twinning_window_seconds: 60
  min_twinning_rate: 0.95
  min_completeness_ratio: 1.0
raw_data_dir: "data/raw"
snapshot_data_dir: "data/snapshots"
```

`configs/migration.yaml` contains only migration/verification timeouts. Keep telemetry values out of this file.

## Run order — local development

On a dedicated test host, clean stale Mininet state before a run. On a shared
VM, first check whether another user has an active SDN run; cleanup can stop it:

```bash
./scripts/cleanup.sh
```

**Tool/source:** project shell script; internally uses Mininet `mn -c` to remove stale namespaces/OVS state.

Open separate terminals from the repository root.

Terminal 1 — C1:

```bash
./scripts/start_c1.sh
```

Terminal 2 — C2:

```bash
./scripts/start_c2.sh
```

Terminal 3 — Central Orchestrator:

```bash
RUN_ID=dev ./scripts/start_orchestrator.sh
```

Terminal 4 — Mininet 2C-4S smoke topology:

```bash
sudo python3 src/experiments/topologies/smoke_2c4s.py
```
Do not generate traffic before roles are initialized.

Initialize roles from another terminal:

```bash
curl -fsS -X POST http://127.0.0.1:9000/api/v1/init-roles | python3 -m json.tool
```

**Tool/source:** curl HTTP CLI + Python stdlib `json.tool`. Expected initial ownership is `s1,s2 -> c1` and `s3,s4 -> c2`, with the owner MASTER and the peer SLAVE.

## Verify controller telemetry before the orchestrator pipeline

```bash
curl -fsS http://127.0.0.1:8081/api/v1/telemetry | python3 -m json.tool
curl -fsS http://127.0.0.1:8082/api/v1/telemetry | python3 -m json.tool
```

With no traffic, rates may be zero, but CPU/RAM and timestamps must exist. The controller payload must include both received and processed counters/rates:

- `packet_in_total`, `packet_in_rate`
- `processed_packet_in_total`, `processed_packet_in_rate`
- `flow_mod_total`, `flow_mod_rate`
- `process_cpu_percent`, `process_memory_rss_mb`
- `response_mean_ms`, `response_p95_ms`

Per-switch telemetry must also contain `processed_packet_in_rate` and `control_load_share`.

## Generate a new Packet-In

Inside Mininet:

```text
mininet> pingall
```

A second ping may hit learned flows and therefore produce no new Packet-In. To force a table miss on `s1` while keeping the priority-0 table-miss rule:

```text
mininet> sh ovs-ofctl -O OpenFlow13 del-flows s1 "priority=10"
mininet> h1 ping -c 1 h4
```

**Tool/source:** Open vSwitch `ovs-ofctl`. `-O OpenFlow13` selects OpenFlow 1.3; deleting only priority-10 rules removes learned reactive flows rather than the table-miss rule.

## Verify raw storage and snapshot

Wait for several snapshot intervals, then:

```bash
curl -fsS http://127.0.0.1:9000/api/v1/state | python3 -m json.tool
tail -n 3 data/raw/dev/controllers.jsonl
tail -n 3 data/raw/dev/switches.jsonl
tail -n 2 data/snapshots/dev.jsonl
```

Expected snapshot quality:

```json
{"fresh": true, "complete": true, "consistent": true, "valid": true}
```

`consistent=true` is based on the controller-observed role/connectivity matrix, not merely on the ownership dictionary.

## Migration test: s1 from C1 to C2

Migration verification waits for a **new processed Packet-In** on the target. Use two terminals: one starts the request, the other immediately forces a new table miss/ping in Mininet.

Terminal A:

```bash
curl -fsS -X POST http://127.0.0.1:9000/api/v1/migrations \
  -H 'Content-Type: application/json' \
  -d '{"switch_id":"s1","target_controller":"c2","simulate_failure":"none"}' \
  | python3 -m json.tool
```

Mininet while the request is in `VERIFYING`:

```text
mininet> sh ovs-ofctl -O OpenFlow13 del-flows s1 "priority=10"
mininet> h1 ping -c 1 h4
```

Expected result: `COMMITTED`. Within the next snapshot interval, `ownership.s1` and the snapshot ownership must be `c2`; C2 must process the new Packet-In from `s1`.

## Reverse migration and rollback/fault-injection test

First return `s1` from C2 to C1 successfully. This proves both migration directions before fault injection:

```bash
curl -fsS -X POST http://127.0.0.1:9000/api/v1/migrations \
  -H 'Content-Type: application/json' \
  -d '{"switch_id":"s1","target_controller":"c1","simulate_failure":"none"}' \
  | python3 -m json.tool
```

As with the first migration, force a fresh Packet-In in Mininet during `VERIFYING`. Expected result: `COMMITTED` and the next snapshot has `s1 -> c1`.

Now test rollback from the exact initial ownership direction required by the telemetry milestone. The current fault mode is the string `flow_mod` (not JSON boolean `true`):

```bash
curl -fsS -X POST http://127.0.0.1:9000/api/v1/migrations \
  -H 'Content-Type: application/json' \
  -d '{"switch_id":"s1","target_controller":"c2","simulate_failure":"flow_mod"}' \
  | python3 -m json.tool
```

Again generate a fresh Packet-In while the request is verifying. Expected transaction path is `FAILED -> ROLLING_BACK -> RESTORED`; ownership remains/restores to source controller C1, C1 is MASTER, C2 is SLAVE, `ownership_version` advances according to the transaction contract, and the following snapshot is valid and role-consistent.

## Local test commands before every push

```bash
source ~/ndt-venv/bin/activate
make ci    # compile + ruff (src scripts tests) + mypy (src tests/unit) + unittest
```

**Tool/source:** Python stdlib `compileall`/`unittest`, Ruff CLI, and Mypy CLI. These commands mirror the hosted CI job.

## CI/CD model

Convenient local equivalents are also available:

```bash
make ci       # compile + Ruff + Mypy + unit tests
make smoke    # real SDN smoke test; use only on the prepared SDN host
make clean-sdn
```

**Tool/source:** GNU Make wraps the same project commands used by GitHub Actions; it does not replace the underlying Python/Mininet tools.

### CI — every PR to `dev`/`main`

`.github/workflows/ci.yml` runs on a GitHub-hosted runner:

1. `unit` job: `make compile`, `make lint`, `make typecheck`, `make test`
   (the same targets as `make ci` on the VM);
2. `repo-guards` job: no `.env`/MLflow/raw-run files tracked, no file over 25 MB,
   frozen capacity/model artifacts parse and match `src/twin/forecasting/versions.py`,
   and `collect_forecast_data.sh --dry-run` validates the 25-run plan.

This job intentionally does not run Mininet because it needs kernel/OVS privileges and the thesis-specific Ryu environment.

### Integration — every push to `dev`

`.github/workflows/integration.yml` targets a self-hosted GCP runner with labels `self-hosted`, `linux`, `x64`, `sdn`. That runner must already have Open vSwitch, Mininet, `~/ryu-venv`, `~/ndt-venv`, passwordless sudo for the required Mininet cleanup/test commands, and no other process occupying ports 6653/6654/8081/8082/9000.

One-time runner setup is done from the GitHub repository UI: `Settings -> Actions -> Runners -> New self-hosted runner`. Select Linux/x64, execute the registration commands GitHub generates for that repository, and add the custom label `sdn`. Do not paste a registration token into the repository or README. Keep the runner service online before pushing to `dev`.

The workflow runs the real 2C-4S smoke test: roles -> traffic -> telemetry -> valid snapshot -> C1->C2 committed migration -> C2->C1 committed migration -> injected C1->C2 failure -> restored rollback snapshot.

### CD — manual only during the MVP

`.github/workflows/deploy.yml` is `workflow_dispatch` only. It runs unit tests and the same real SDN smoke test on the GCP runner. At this phase the "deployment" target is the reproducible thesis testbed, not a production service. Do not auto-deploy every feature branch.

## Capacity benchmark status

The capacity benchmark implementation is present and includes:

- controller, switch, workload, QoS, snapshot, and collector-error JSONL
  streams;
- measurement-window aggregation with means, maxima, and p95 metrics;
- 80% workload/controller sample-coverage validation;
- switch-sample and collector-error validation;
- controller readiness polling before role initialization;
- safe cleanup of experiment cookies `0x10`, `0x20`, and `0x30` while retaining
  the table-miss flow;
- benchmark-flow expiry verification after cooldown;
- unit tests for the aggregator, validator, and QoS probe.

Run the focused case before the full matrix on a prepared SDN host. The complete
manual procedure and output contract are in
`docs/capacity-benchmark.md`. The benchmark is not executed by the
GitHub-hosted unit-test job; it requires the self-hosted Linux/Mininet/OVS
environment.

## Forecasting dataset status

The forecasting pipeline now includes collection, validation, dataset/split
building, model training/evaluation, margin calculation and artifact export:

- `ForecastRawSample` as the shared raw-sample schema;
- workload profiles for stable, gradual, burst, oscillating, and hot-switch
  patterns;
- raw benchmark validation for timestamp order, duplicates, sampling gaps,
  safe capacity, utilization, and snapshot identity;
- measured runtime horizon estimation using collection, decision, and
  migration p95 latency;
- a Twin State converter and JSONL/metadata/final validation output in
  `src/experiments/runners/forecast_data_runner.py`.

The collection wrapper is `scripts/experiments/collect_forecast_data.sh`; the
Python converter is in `src/experiments/runners/forecast_data_runner.py`.
Forecast profiles/artifacts are topology-specific (2C20S and 4C40S), and the
configured horizon remains provisional. See `docs/forecasting-dataset.md`,
`docs/forecast_artifact_contract.md` and `src/twin/forecasting/versions.py`.
