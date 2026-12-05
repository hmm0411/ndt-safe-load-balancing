# Forecast models: stability across random_state

Model version forecast-models-v4, dataset forecast-dataset-v4-h3-provisional, seeds 42, 1, 2, 3, 4 (42 = deployed). Only random_state changes; RMSE ratio = model / persistence.

Reproduction of the frozen test RMSE with seed 42: random_forest yes (0.07872 vs 0.07872), xgboost yes (0.07971 vs 0.07971)

| model | seed | validation ratio | test ratio | hot-switch (unseen) ratio | test RMSE |
|---|---|---|---|---|---|
| random_forest | 42 | 0.4177 | 0.5656 | 1.4353 | 0.07872 |
| random_forest | 1 | 0.4207 | 0.5681 | 1.3535 | 0.07908 |
| random_forest | 2 | 0.4191 | 0.5684 | 1.3735 | 0.07912 |
| random_forest | 3 | 0.4205 | 0.5735 | 1.3894 | 0.07982 |
| random_forest | 4 | 0.4218 | 0.5681 | 1.3936 | 0.07908 |
| xgboost | 42 | 0.4131 | 0.5727 | 1.5529 | 0.07971 |
| xgboost | 1 | 0.4131 | 0.5727 | 1.5529 | 0.07971 |
| xgboost | 2 | 0.4131 | 0.5727 | 1.5529 | 0.07971 |
| xgboost | 3 | 0.4131 | 0.5727 | 1.5529 | 0.07971 |
| xgboost | 4 | 0.4131 | 0.5727 | 1.5529 | 0.07971 |

Spread across seeds of the test ratio per workload (min - max, range):

| model | workload | min | max | range |
|---|---|---|---|---|
| random_forest | validation (all) | 0.4177 | 0.4218 | 0.0042 |
| random_forest | test (all) | 0.5656 | 0.5735 | 0.0079 |
| random_forest | unseen (all) | 1.3535 | 1.4353 | 0.0818 |
| random_forest | test burst | 0.5633 | 0.5648 | 0.0016 |
| random_forest | test gradual | 0.6496 | 0.6537 | 0.0042 |
| random_forest | test oscillating | 0.5342 | 0.5589 | 0.0248 |
| random_forest | test stable | 0.5749 | 0.5815 | 0.0066 |
| xgboost | validation (all) | 0.4131 | 0.4131 | 0.0000 |
| xgboost | test (all) | 0.5727 | 0.5727 | 0.0000 |
| xgboost | unseen (all) | 1.5529 | 1.5529 | 0.0000 |
| xgboost | test burst | 0.5394 | 0.5394 | 0.0000 |
| xgboost | test gradual | 0.6491 | 0.6491 | 0.0000 |
| xgboost | test oscillating | 0.5961 | 0.5961 | 0.0000 |
| xgboost | test stable | 0.5653 | 0.5653 | 0.0000 |

Random Forest has the lower test RMSE in 4/5 seeds.
