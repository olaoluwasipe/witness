# Suite runs (CI)

## What it does

A pipeline (or a local hook) posts cases to a product, Witness upserts them by `externalId` (or existing case `id`), and **always enqueues a new run** for each. Poll the suite until it is terminal. Failures include the problem note, failing step, and console/network counts — not the full workbench payload.

Send JSON `cases`, a CSV file (`Content-Type: text/csv`, multipart field `csv` / `file` / `cases`, or JSON `{ "csv": "..." }`). The same CSV works against any Witness host. Optional `baseUrl` is a JSON field, form field, `?baseUrl=`, or `X-Witness-Base-Url`. It applies to this suite only.

`Idempotency-Key` only protects HTTP retries of the **same** POST (same parsed body). A new commit or hook invocation should send a new key so cases run again. Reusing a key with a different body returns `409`.

## Who uses it

Anyone gating a deploy or a pre-push with Witness after Pest/Jest. Keep a `witness-cases.csv` in the app repo and post it to local or hosted Witness.

## How to try it

1. Create an API token on Members (or use `DEV_AUTH_BYPASS=1` locally).
2. `POST /api/targets/{productId}/suite-runs` with JSON `cases` (each needs `id` or `externalId`) **or** a CSV. Optional `baseUrl`. Send `Idempotency-Key` for retries.
3. `GET /api/suite-runs/{id}` until `status` is `passed`, `failed`, or `cancelled`. Failed cases are in `failures`.
4. `POST /api/suite-runs/{id}/cancel` stops queued and running children.

CSV: same columns as workbench upload, plus `externalId` (`slug`, `key`, and `id` also work). Missing ids slug from `title`. Duplicate ids fail the request. Prefer `prompt` JSON or CSV so CI does not need `AI_API_KEY`.

```bash
curl -sS -X POST "http://localhost:3201/api/targets/PRODUCT_ID/suite-runs?baseUrl=http://localhost:8000" \
  -H "Content-Type: text/csv" \
  -H "Idempotency-Key: $(uuidgen)" \
  -H "Authorization: Bearer wit_…" \
  --data-binary @witness-cases.csv
```

Multipart: `-F csv=@witness-cases.csv -F baseUrl=http://localhost:8000`. JSON: `{ "csv": "...", "baseUrl": "..." }` or `{ "cases": [{ "externalId": "login-owner" }] }`.

Suite runs use the **fast** pace: no slow motion, no hold after each step, no smooth scrolling, and no painted cursor (Playwright still waits for each element). Runs started from the workbench keep the slower **watch** pace so the video is easy to follow. `WITNESS_RUN_PACE=watch` or `fast` on the worker forces one pace for every run. On the Hello fixture a 5-step case went from about 9.8 s to 0.5 s.

Local extra workers: `WITNESS_WORKER_CONCURRENCY=2` or another `pnpm --filter worker start`. Same persona on the same product still runs one at a time (Redis lock). A run waiting for that login stays `queued` and goes back on the queue every 1.5 s, so the worker slot runs other cases meanwhile.

GitHub-hosted runners cannot hit `localhost`. Deploy a preview (or use a self-hosted runner) so the worker can reach the app.

## Checks

`pnpm --filter @witnessai/schema typecheck`, `pnpm --filter web exec tsc --noEmit`, `pnpm --filter worker exec tsc --noEmit`

## Known gaps

No webhook or JUnit export. Workbench batch run still uses `POST /api/targets/:id/runs` and is not a `SuiteRun`. Tokens cannot manage workspaces.
