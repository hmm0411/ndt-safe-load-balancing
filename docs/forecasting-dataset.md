# Forecasting Dataset

This document describes the forecast-data path from TwinState collection to
validated datasets and runtime model artifacts. Collection, dataset/split
building, training, evaluation, margin calculation and artifact export are
implemented in the repository. The exact data and model version depends on the
selected topology profile; a successful unit test does not validate a live
Mininet collection run.

## Configuration

The forecast configuration is in `configs/forecasting/forecast.yaml`:

- sampling interval: 1 second;
- history window: 10 seconds;
- horizon method: measured runtime p95;
- raw features include utilization, processed Packet-In rate, Flow-Mod rate,
  process CPU and memory, response p95, managed switch count, and maximum
  switch control load share.

The 2C20S experiment matrix is in
`configs/experiments/forecast_dataset_2c20s.yaml`; the 4C40S collection profile
is defined separately. `NDT_FORECAST_PROFILE` selects the matching version
profile: the default 2C20S profile uses dataset generation v3 and
`forecast-models-v3`; 4C40S uses generation v4 and `forecast-models-v4`.
Do not combine runs, capacity artifacts or model artifacts from different
profiles without the documented transfer evaluation.

## Twin State Input

`ForecastDataRunner._samples_from_twin_state()` consumes the JSON returned by
`GET /api/v1/twin/state`. The key names are derived from
`src/schemas/twin.py`, not from a separate forecast-specific payload.

Top-level keys:

- `snapshot_id`
- `controllers`
- `quality`

Controller keys used by the converter:

- `controller_id`
- `processed_packet_in_rate`
- `safe_capacity_pps`
- `utilization`
- `flow_mod_rate`
- `process_cpu_percent`
- `process_memory_rss_mb`
- `response_p95_ms`
- `managed_switch_count`

Quality keys used by the converter:

- `age_of_twin_ms`
- `twinning_rate`
- `completeness_ratio`
- `synchronization_jitter_ms`
- `valid`

Controllers not listed in `ForecastRunConfig.controller_ids` are ignored.
`collection_latency_ms` is available in the Twin State controller object but is
not currently part of `ForecastRawSample`.

## Run Output

The runner writes one directory per run below its configured output directory:

- `metadata.json`: schema version, run id, workload, duration, sampling
  interval, configured controllers, and migration status;
- `workload.jsonl`: one `WorkloadPoint` record per sampling tick, including
  elapsed time, phase, target utilization, and optional hot-switch fields;
- `forecast_samples.jsonl`: one serialized `ForecastRawSample` per controller
  and observation;
- `validation.json`: validity, sample counts, issue counters, and structured
  validation issues;
- `summary.json`: total samples, samples per controller, and validation status.

The collection logic is exposed as a Python API through
`src/experiments/runners/forecast_data_runner.py`. The official collection
wrapper is `scripts/experiments/collect_forecast_data.sh`; it supports a dry
run, one selected run, or the official plan. The wrapper freezes and checks
the environment fingerprint and validates each completed run rather than
overwriting official data.

The downstream workflow is implemented by:

1. `scripts/experiments/validate_forecast_collection.py` validates individual
   runs or the official collection.
2. `scripts/experiments/build_forecast_dataset.py` builds the processed data;
   `scripts/experiments/build_forecast_splits.py` creates run-level splits.
3. `scripts/experiments/train_forecast_baselines.py` trains and evaluates
   configured baselines/models; `scripts/experiments/compute_forecast_margin.py`
   derives uncertainty margins.
4. `scripts/experiments/export_forecast_artifact.py` writes the runtime
   artifact contract consumed by `src/twin/forecasting/predictor.py`.

For 4C40S, set `NDT_FORECAST_PROFILE=4c40s` consistently for dataset, split,
training, margin and export commands. `src/twin/forecasting/versions.py` is the
version source of truth.

## Validation

`validate_raw_samples()` validates samples per `(controller_id, observed_at)`
stream. It checks:

- non-empty controller and snapshot identifiers;
- finite positive safe capacity;
- finite non-negative utilization;
- valid and monotonic timestamps;
- duplicate timestamps;
- expected sampling intervals and longer sampling gaps.

A sample with `snapshot_valid: false` is not discarded. It remains in the raw
JSONL audit trail, while `invalid_snapshot_count` is incremented and a
`snapshot_invalid` issue is recorded.

## Horizon

`estimate_horizon()` sums collection, decision, and migration p95 runtime
latencies, converts the result to seconds, and rounds up to the configured
sample step:

```text
required_lead_time_seconds = (collection_p95_ms + decision_p95_ms + migration_p95_ms) / 1000
horizon_steps = ceil(required_lead_time_seconds / step_seconds)
effective_horizon_seconds = horizon_steps * step_seconds
```

A measured decision latency is required for a final measured horizon. The
runtime config currently uses a provisional 3-step/3-second horizon; do not
describe it as final until the corresponding latency evidence and config have
been updated.
