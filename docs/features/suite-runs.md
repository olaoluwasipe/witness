# Suite runs (CI)

## What it does

A pipeline (or a local hook) posts cases to a product, Witness upserts them by `externalId` (or existing case `id`), and **always enqueues a new run** for each. Poll the suite until it is terminal. Failures include the problem note, failing step, and console/network counts — not the full workbench payload.

`Idempotency-Key` only protects HTTP retries of the **same** POST (same body). A new commit or hook invocation should send a new key so cases run again. Reusing a key with a different body returns `409`.

Optional `baseUrl` applies to this suite only (preview or localhost). It does not change the product URL.

## Who uses it

Anyone gating a deploy or a pre-push with Witness after Pest/Jest. Author cases in the workbench or send What/When/Where JSON / structured English in the payload.

## How to try it

1. Create an API token on Members (or use `DEV_AUTH_BYPASS=1` locally).
2. `POST /api/targets/{productId}/suite-runs` with `cases` (each needs `id` or `externalId`) and optional `baseUrl`. Send `Idempotency-Key` for retries.
3. `GET /api/suite-runs/{id}` until `status` is `passed`, `failed`, or `cancelled`. Failed cases are in `failures`.
4. `POST /api/suite-runs/{id}/cancel` stops queued and running children.

Prefer `prompt` JSON or structured English so CI does not need `AI_API_KEY`. Free-form English is parsed the same way as paste-a-case; unchanged `sourceEnglish` is not re-parsed.

Local extra workers: `WITNESS_WORKER_CONCURRENCY=2` or another `pnpm --filter worker start`. Same persona on the same product still runs one at a time (Redis lock).

GitHub-hosted runners cannot hit `localhost`. Deploy a preview (or use a self-hosted runner) so the worker can reach the app.

## Checks

`pnpm --filter @witnessai/schema typecheck`, `pnpm --filter web exec tsc --noEmit`, `pnpm --filter worker exec tsc --noEmit`

## Known gaps

No webhook or JUnit export. Workbench batch run still uses `POST /api/targets/:id/runs` and is not a `SuiteRun`. Tokens cannot manage workspaces.
