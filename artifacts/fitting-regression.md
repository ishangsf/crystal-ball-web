# Distribution Fitting Regression Evidence

Source test: `tests/fitting.test.ts`.

The regression suite exercises the actual `fitDistributions` engine contract:

- Normal samples estimate mean and population standard deviation and rank normal ahead of a poor uniform candidate.
- Lognormal samples estimate the returned arithmetic mean and standard deviation from log-space parameters.
- Uniform samples preserve observed minimum/maximum bounds; triangular samples use the documented `3 * mean - minimum - maximum` mode estimate.
- Results are sorted by ascending K-S statistic and expose finite quality/RMSE metrics.
- Non-finite input values are ignored consistently, while fewer than three finite values produce the Chinese validation error.
- `excludeOutliers` changes the fitted sample and resulting parameters; the IQR filter removes the high-leverage outlier in the fixture.
- Unsupported candidate conditions are explicit: lognormal is omitted when any value is non-positive, constant samples produce no valid positive-variance candidate, and an empty candidate list returns no results.

Verification:

```text
pnpm exec vitest run tests/fitting.test.ts --run
# 1 file, 8 tests passed
pnpm exec eslint tests/fitting.test.ts
# exit 0
```
