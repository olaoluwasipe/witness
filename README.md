# WitnessAI

English cases become browser runs with videos, step-by-step guides, and Playwright tests you can take with you.

Write a case in English, a CSV row, or the What / When / Where form; the worker runs it in Chromium and keeps a video, screenshots, and a trace of every step. Run cases from the workbench, or post them from CI as a suite run.

## Stack

Next.js control plane, Postgres, Playwright worker, MinIO, Redis/BullMQ. Structured English and CSV parse offline; free-form English goes to any OpenAI-compatible chat API (`AI_*`). Run summaries (`note.v1`) are not wired yet.

## Prerequisites

- Node 22+
- pnpm 9 (`corepack enable && corepack prepare pnpm@9.15.9 --activate`)
- Docker

## First run

```bash
cp .env.example .env
cp .env.example packages/db/.env
cp .env.example apps/web/.env.local

docker compose up -d
pnpm install
pnpm --filter worker exec playwright install chromium
pnpm db:generate
pnpm db:migrate
pnpm dev
```

Open [http://localhost:3201](http://localhost:3201), open the **Hello fixture** product, and click **Run case** on `hello`.

That enqueues a BullMQ job. The worker loads `/fixtures/hello.html`, clicks the button, and you watch it live on **Browser**. It then writes:

- `trace.json` (source of truth)
- a screenshot per step
- a WebM video (**Video**)

Artifacts land in a private MinIO bucket (console `http://localhost:9032`, user `witness` / `witnesssecret`). The run API hands the browser signed URLs; plain object URLs return 403.

## Environment

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Postgres (`localhost:5436` via Compose; host 5432 is often already taken) |
| `REDIS_URL` | BullMQ |
| `S3_*` | MinIO (API `localhost:9031`, console `localhost:9032`). `S3_PUBLIC_ENDPOINT` overrides the host in signed artifact URLs when the browser reaches MinIO at a different address. |
| `WEB_URL` | Control plane (`http://localhost:3201`); worker loads the hello fixture from here |
| `TARGET_TZ` | `Africa/Lagos` (relative times later) |
| `DEV_AUTH_BYPASS` | `1` skips Clerk and treats the request as owner of the Local workspace. Ignored under `next start` unless `WITNESS_ALLOW_AUTH_BYPASS=1` too |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` / `CLERK_SECRET_KEY` | Clerk sign-up/sign-in (required when bypass is off) |
| `NEXT_PUBLIC_CLERK_SIGN_IN_URL` / `NEXT_PUBLIC_CLERK_SIGN_UP_URL` | Clerk pages (`/sign-in`, `/sign-up`) |
| `MAIL_DRIVER` | `resend` or `smtp` for workspace invites; omit to log the accept URL |
| `RESEND_API_KEY` / `MAIL_FROM` | Resend |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASS` / `MAIL_FROM` | SMTP |
| `DATA_ENCRYPTION_KEY` | Optional 32-byte hex; encrypts Login passwords and secret step values at rest. Web and worker must match. |
| `WITNESS_WORKER_CONCURRENCY` | Playwright jobs per worker process (default `1`). Extra `pnpm --filter worker start` processes share the same Redis queue. |
| `WITNESS_RUN_PACE` | `auto` (default): suite runs go fast, workbench runs are slowed so the video is watchable. `watch` or `fast` forces one pace. |
| `WITNESS_FILE_CLEANUP` | `off` stops the worker deleting old run videos and screenshots (each product's **Keep run videos**, default 30 days; a case's 5 newest runs keep theirs). Set it locally if you want old runs' files kept. |
| `AI_BASE_URL` / `AI_API_KEY` / `AI_MODEL` | OpenAI-compatible chat API for free-form English (Paste a case, suite runs that send `sourceEnglish`). Optional: structured English and CSV need none. `AI_TIMEOUT_MS` caps each call (default 30000). |

To run Witness on a server (Docker images for web and worker, a production Compose file, health checks, every setting), see [docs/deploy.md](docs/deploy.md).

## Checks

```bash
pnpm typecheck   # schema, web, worker
pnpm test        # schema tests (Vitest), API access check, worker matching tests
```

The worker's matching tests drive Chromium against small local pages; install it once with `pnpm --filter worker exec playwright install chromium`. CI (`.github/workflows/ci.yml`) runs both on every pull request and push to `main`.

## Suite runs (CI / local hook)

After Pest/Jest, and once the app under test is reachable, post cases and poll. With `DEV_AUTH_BYPASS=1` you can omit the Bearer token. With Clerk on, create a token on Members.

```bash
curl -sS -X POST "http://localhost:3201/api/targets/PRODUCT_ID/suite-runs?baseUrl=http://localhost:8000" \
  -H "Content-Type: text/csv" \
  -H "Idempotency-Key: $(uuidgen)" \
  -H "Authorization: Bearer wit_…" \
  --data-binary @witness-cases.csv
```

JSON `{ "cases": [{ "externalId": "login-owner" }] }` still works for cases already on the product. See [suite-runs](docs/features/suite-runs.md) and [api-tokens](docs/features/api-tokens.md).

Failed cases retry once by default, and the result lists flaky cases. For a pull-request comment, use `scripts/witness-suite.sh` and the workflow in [pr-comments](docs/features/pr-comments.md). Results can also post to Slack ([slack-alerts](docs/features/slack-alerts.md)), and [schedules](docs/features/schedules.md) run cases on a timer, for example against production.

## Adding a product

A product (`Target` in the schema) is any web app: a base URL plus optional named logins, which the worker signs in with once and reuses as Playwright `storageState`. Add one from the products home; a [setup guide](docs/features/first-run-setup.md) walks you to a first run. Add cases by [recording them by clicking](docs/features/record-a-case.md), pasting English, uploading CSV, or filling the form.

When the app changes, [re-record a case from the step that broke](docs/features/record-a-case.md#re-record-from-a-step). A passing run doubles as a [how-to guide](docs/features/case-guides.md) with screenshots, and any case can be [exported as a Playwright test](docs/features/playwright-export.md).

The web app and worker run on the host; Compose only runs Postgres, Redis, and MinIO. If you run the worker in Docker, point products at the host app with `http://host.docker.internal:<port>`.

## Layout

```
apps/web          Next.js control plane
apps/worker       Playwright + BullMQ
packages/schema   Zod: CaseSpec, Trace, guides, Playwright export
packages/db       Prisma
packages/prompts  Versioned LLM prompts (parse.v1 wired; note.v1 not yet)
fixtures/cases    Sample English cases
deploy            Production Compose file and settings template (docs/deploy.md)
```
