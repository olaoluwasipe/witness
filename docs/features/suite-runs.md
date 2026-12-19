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
3. `GET /api/suite-runs/{id}` until `status` is `passed`, `failed`, or `cancelled`. Failed cases are in `failures`, cases that passed on retry in `flaky`.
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

**Retries.** A case that fails or errors runs once more by default, as a new run with its own video (`attempt` 2, linked to the first). The suite result uses each case's last attempt, so a case that fails and then passes counts as passed and is listed under `flaky`; every case lists its `attempts`. Set `retries` from 0 to 2 as a JSON field, form field, `?retries=`, or `X-Witness-Retries`. The retry runs the same spec as the first attempt, even if the case was edited in between. A stopped suite starts no new attempts. Workbench runs never retry. The explorer shows each case's recent pass rate on its status dot and a **flaky** tag when a recent run passed only on retry.

**Pull-request comments.** `GET /api/suite-runs/{id}?format=markdown` returns a summary for a PR comment; see [pr-comments](pr-comments.md) and `scripts/witness-suite.sh`.

Suite runs use the **fast** pace: no slow motion, no hold after each step, no smooth scrolling, and no painted cursor (Playwright still waits for each element). Runs started from the workbench keep the slower **watch** pace so the video is easy to follow. `WITNESS_RUN_PACE=watch` or `fast` on the worker forces one pace for every run. On the Hello fixture a 5-step case went from about 9.8 s to 0.5 s.

Local extra workers: `WITNESS_WORKER_CONCURRENCY=2` or another `pnpm --filter worker start`. Same persona on the same product still runs one at a time (Redis lock). A run waiting for that login stays `queued` and goes back on the queue every 1.5 s, so the worker slot runs other cases meanwhile.

GitHub-hosted runners cannot hit `localhost`. Deploy a preview (or use a self-hosted runner) so the worker can reach the app.

## Checks

`pnpm typecheck`, `pnpm test` (`packages/schema/src/run.test.ts` covers the retry roll-up)

## Known gaps

No webhook, Slack alert, or JUnit export. Workbench batch run still uses `POST /api/targets/:id/runs` and is not a `SuiteRun`. Tokens cannot manage workspaces.
