# Data Layout

## experiment_runs/

Raw, immutable experiment outputs.

Each run contains:

- metadata.json
- workload.jsonl
- controllers.jsonl
- switches.jsonl
- snapshots.jsonl
- qos.jsonl
- summary.json
- validation.json
- logs/

Forecast-data runs use the same immutable-run principle. Their current files
are:

- `metadata.json`
- `workload.jsonl`
- `forecast_samples.jsonl`
- `summary.json`
- `validation.json`

`_archive/` contains previous smoke/debug runs and must not be used
automatically as official training data.

## raw/

Legacy Week 4 telemetry output.

Do not use directly for ML training.

## snapshots/

Legacy Week 4 network snapshots.

Do not use directly for ML training.

## benchmarks/

Derived controller-capacity artifacts:

- capacity_runs.csv
- capacity_breakpoints.json
- controller_capacity.json

## forecasting/

Datasets for the Future Load Predictor.

- raw/: aligned raw time series
- processed/: feature-engineered dataset
- splits/: train/validation/test
- reports/: dataset quality/statistics

The raw forecast sample schema is defined by `ForecastRawSample`. Invalid
Twin State quality does not remove a raw sample; it is retained in
`forecast_samples.jsonl` and counted in `validation.json` as
`invalid_snapshot_count`.

## outcome/

Datasets for the Post-Migration Outcome Model.

## models/

Versioned runtime artifacts for forecasting and post-migration outcome
prediction. The model card and training manifest identify the supported
topology, dataset, capacity version and limitations. Use the runtime config
matching the testbed; do not copy a model artifact across topologies without
the documented transfer evaluation.

## replay/

Downloaded/exported campaign episodes for the dashboard. This directory is
git-ignored because exports can be large. Create it from
`scripts/analysis/export_episodes.py` output; it is not populated by the
dashboard itself.

## decision_runs/

Per-decision JSON records written by the closed-loop decision service. This
runtime output is git-ignored; preserve or export selected runs when they are
needed as experiment evidence.

## Git and immutability

Raw experiment runs, snapshots, replay exports, local MLflow state and most
intermediate datasets are ignored or generated locally. Frozen benchmark/model
artifacts and committed evidence are versioned deliberately. Do not delete or
edit research outputs solely because they are not imported by Python code.
