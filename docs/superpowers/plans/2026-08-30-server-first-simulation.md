# Server-first Simulation Implementation Plan

> **Approved design:** `docs/superpowers/specs/2026-08-30-server-first-simulation-design.md`

**Goal:** Replace the default browser-main-thread simulation entry point with the existing versioned task API and autonomous worker, while retaining an explicit offline mode and preserving all Oracle evidence isolation contracts.

## Task 1: Strengthen server execution and result contracts

- Extend task metadata validation for every result-affecting run option used by the UI.
- Validate uploaded model documents before persistence/execution.
- Strengthen `/result` lineage checks beyond seed and trial counts.
- Preserve Chinese diagnostics and RBAC behavior.
- Add focused backend tests.

## Task 2: Add an authenticated task API client

- Add a browser client for project/model versions, task create/query/cancel/retry/result, and Fetch SSE reconnect.
- Use same-origin `/api/v1` by default and fail closed on malformed envelopes/events.
- Add a Vite development proxy without embedding production credentials.

## Task 3: Connect App run state

- Add explicit `server | offline` mode with server as the default.
- Submit a result-free `.cbw.json` snapshot before each server task.
- Render queued/running/failed/cancelled/succeeded states and progress.
- Disable unsupported server single-step/pause controls with Chinese explanations.
- Never silently fall back to browser calculation.
- Audit the terminal result before binding it to existing charts/reports/analyses.

## Task 4: Verification

- Add integration tests for success, cancellation, retry, SSE reconnect, service failure, duplicate start, model invalidation, result-lineage rejection, and explicit offline mode.
- Run focused frontend/backend tests, ESLint, TypeScript, production build, then browser smoke acceptance.
- Re-run affected Oracle replay/chart gates to prove isolation and rendering contracts are unchanged.

## Deferred follow-up

- Transactional task/result completion, idempotency keys, orphan cleanup, large-model upload, multi-worker recovery, pause/resume, partial-result streaming, non-simulation analysis task types, and production PostgreSQL/openGauss deployment acceptance.

