# ROI Oracle Axis and IRR Alignment Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Improve ROI Oracle compatibility by binding evidence-backed chart ticks while preserving an honest, auditable blocker for autonomous IRR binary64 parity.

**Architecture:** The Oracle chart contract carries optional, generic axis tick specifications that are validated during `.cbw.json` parsing and consumed by `ChartSvg`; no model-name or forecast-name special cases are allowed. IRR production code changes only if a candidate reproduces all 1,000 public Oracle ROI values with `Object.is`; otherwise the analysis artifact remains the authoritative blocker and the current generic IRR implementation is unchanged.

**Tech Stack:** TypeScript, React, Vitest, Vite, SVG, OpenModel `.cbw.json`, public Oracle Trial Values evidence.

**Spec:** `docs/TARGET_CONSTRAINTS.md`, `docs/ORACLE_COMPATIBILITY.md`, and `artifacts/roi-product-browser-raster-evidence.json`.

## Global Constraints

- Production must not load Oracle DLLs, call Oracle services, read `CB_DATA_`/`CBCR_`, execute VBA, or write Oracle private formats.
- Oracle evidence generation may require a licensed local Oracle installation; replaying committed evidence must not.
- No parity claim is allowed unless the bound evidence and tests prove it.
- UI, diagnostics, logs, and documentation are Chinese by default.
- Every result remains traceable to model version, engine version, seed, run configuration, and evidence identifiers.
- Work in the existing shared worktree; do not reset user changes, commit, or push.

---

### Task 1: Freeze the ROI IRR numeric blocker

**Files:**
- Modify: `scripts/analyze-roi-irr-numeric-parity.ts`
- Modify: `artifacts/roi-irr-numeric-parity-analysis.json`
- Test: `tests/roi-irr-numeric-parity-analysis.test.ts`

**Interfaces:**
- Consumes: `artifacts/roi-public-trial-values-raw-a.json`, standard `Return on Investment.xlsx`, and `recalculateWorkbookCells`.
- Produces: a deterministic analysis artifact containing the current result, every candidate family, best candidate, exact count, mismatch count, max absolute difference, and max ULP distance.

- [ ] **Step 1: Write a failing evidence test** that requires `status='no-candidate-bit-exact'`, current `147/1000`, best candidate `pow-recurrence-fixed-20` with `246/1000`, max absolute difference `4.440892098500626e-16`, and no production/parity upgrade.
- [ ] **Step 2: Run** `pnpm exec vitest run tests/roi-irr-numeric-parity-analysis.test.ts --run --reporter=dot` and confirm the new assertions fail before the artifact/schema update.
- [ ] **Step 3: Make the analyzer deterministic and fail closed**: omit volatile timestamps, bind all input SHA-256 values, record candidate count and best-candidate summary, and throw if any sample/cash flow is non-finite or any trial index is discontinuous.
- [ ] **Step 4: Rebuild twice** with `pnpm exec tsx scripts/analyze-roi-irr-numeric-parity.ts`; require identical output SHA-256.
- [ ] **Step 5: Run the focused test, ESLint, TypeScript, and diff check.** Do not modify `src/model/formulaEngine.ts` because no candidate is bit exact.

### Task 2: Add generic evidence-bound axis tick contracts

**Files:**
- Modify: `src/engine/types.ts`
- Modify: `src/model/openModel.ts`
- Modify: `src/App.tsx`
- Modify: `scripts/build-roi-oracle-replay-model.ts`
- Modify: `artifacts/roi-irr-oracle-external-forecast-sequence.cbw.json`
- Test: `tests/oracle-chart-contract-open-model.test.ts`
- Test: `tests/oracle-chart-contract-ui.test.tsx`
- Test: `tests/roi-oracle-external-forecast-sequence.test.ts`

**Interfaces:**
- Consumes: `SimulationResult.oracleChartContract` version `1.1.0`.
- Produces: optional `xAxisTicks: { minimum: number; maximum: number; step: number }` and `frequencyAxisTicks: { minimum: 0; maximum: number; step: number }`, with finite ordered bounds, positive step, integral bounded tick count, and exact endpoint divisibility.

- [ ] **Step 1: Add failing parser and UI tests** for ROI `xAxisTicks={minimum:0.32,maximum:0.68,step:0.04}` and `frequencyAxisTicks={minimum:0,maximum:52,step:4}`; require unknown, non-finite, reversed, zero-step, non-divisible, and excessive tick-count contracts to fail closed.
- [ ] **Step 2: Run** `pnpm exec vitest run tests/oracle-chart-contract-open-model.test.ts tests/oracle-chart-contract-ui.test.tsx tests/roi-oracle-external-forecast-sequence.test.ts --run --reporter=dot` and confirm failure.
- [ ] **Step 3: Extend and validate the shared contract** without hardcoding ROI, model IDs, forecast IDs, or display labels.
- [ ] **Step 4: Render contract ticks in `ChartSvg`** for Oracle-compatible distribution charts; expose exact values via `data-x-axis-minimum`, `data-x-axis-maximum`, `data-x-axis-tick-step`, `data-count-axis-minimum`, `data-count-axis-maximum`, and `data-count-axis-tick-step`. Product-native charts without the fields retain existing automatic ticks.
- [ ] **Step 5: Rebuild the ROI replay twice** and require a stable artifact SHA-256.
- [ ] **Step 6: Run focused tests, ESLint, TypeScript, build, and diff check.**

### Task 3: Re-capture and compare the five ROI browser charts

**Files:**
- Modify: `scripts/build-roi-product-browser-raster-evidence.ts`
- Modify: `artifacts/roi-product-browser-raster-evidence.json`
- Modify: `artifacts/roi-product-browser-charts/run-a/*.png`
- Modify: `artifacts/roi-product-browser-charts/run-b/*.png`
- Modify: `artifacts/roi-product-browser-charts/difference/*.png`
- Test: `tests/roi-browser-oracle-pixel-evidence.test.ts`

**Interfaces:**
- Consumes: the rebuilt ROI replay and the existing A/B-repeatable Oracle 708×483 golden images cropped to 708×385.
- Produces: A/B-repeatable product PNGs and strict RGBA metrics for column, area, outline, cumulative, and reverse cumulative views.

- [ ] **Step 1: Add failing tests** binding the new replay SHA, axis tick metadata, five product PNG SHA values, five exact pixel ratios, and `strict-pixel-parity-different` unless every differing-pixel count is zero.
- [ ] **Step 2: Import the replay in the in-app browser** and capture each view twice through the production `ChartSvg -> DevelopmentAcceptanceRaster canvas.toDataURL` chain; do not substitute SSR or a desktop screenshot.
- [ ] **Step 3: Rebuild raster evidence twice** and require byte-stable JSON/PNG outputs.
- [ ] **Step 4: Compare metrics with the previous evidence** and record whether tick alignment improved or regressed each view; do not upgrade to pixel parity unless all five are exact.
- [ ] **Step 5: Run focused tests, ESLint, TypeScript, build, and diff check.**

### Task 4: Documentation and final acceptance

**Files:**
- Modify: `docs/ORACLE_COMPATIBILITY.md`
- Modify: `docs/TARGET_CONSTRAINTS.md`
- Modify: `docs/USER_MANUAL_CN.md`

**Interfaces:**
- Consumes: final IRR and raster evidence SHA-256 values and measured metrics.
- Produces: user-facing statements that distinguish autonomous calculation, public-sequence replay, Oracle evidence regeneration, and pixel parity.

- [ ] **Step 1: Update documentation** with exact counts, hashes, axes, metrics, runtime dependency, and blocker recovery conditions.
- [ ] **Step 2: Search for stale hashes, stale ratios, contradictory parity claims, and Oracle runtime dependency claims; remove or correct them.**
- [ ] **Step 3: Run the ROI-focused suite, full Vitest suite, ESLint, `pnpm exec tsc -b --pretty false`, `pnpm run build`, and `git diff --check`.**
- [ ] **Step 4: Record acceptance as `ACCEPTED_WITH_RISKS` until autonomous IRR and all five cross-renderer PNGs are exact.**
