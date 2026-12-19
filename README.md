# WitnessAI

English cases become browser traces, videos, and tours. Cypress is an export, not the engine.

Week-1 scope: a hello run. Paste-a-case, target login, and tour editing wait until this path is green.

## Stack

Next.js control plane, Postgres, Playwright worker, MinIO, Redis/BullMQ. LLM parse/summarize is stubbed (NVIDIA OpenAI-compatible by default, Anthropic as a switch).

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

Open [http://localhost:3201/runs/hello](http://localhost:3201/runs/hello) and click **Run hello**.

That enqueues a BullMQ job. The worker loads `/fixtures/hello.html`, clicks the button, then writes:

- `trace.json` (source of truth)
- a screenshot
- a WebM video

Artifacts land in a private MinIO bucket (console `http://localhost:9032`, user `witness` / `witnesssecret`). The run API hands the browser signed URLs; plain object URLs return 403.

## Environment

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Postgres (`localhost:5436` via Compose; host 5432 is often already taken) |
| `REDIS_URL` | BullMQ |
| `S3_*` | MinIO (API `localhost:9031`, console `localhost:9032`). `S3_PUBLIC_ENDPOINT` overrides the host in signed artifact URLs when the browser reaches MinIO at a different address. |
| `WEB_URL` | Control plane (`http://localhost:3201`); worker loads the hello fixture from here |
| `TARGET_TZ` | `Africa/Lagos` (relative times later) |
| `DEV_AUTH_BYPASS` | `1` skips Clerk and treats the request as owner of the Local workspace |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` / `CLERK_SECRET_KEY` | Clerk sign-up/sign-in (required when bypass is off) |
| `NEXT_PUBLIC_CLERK_SIGN_IN_URL` / `NEXT_PUBLIC_CLERK_SIGN_UP_URL` | Clerk pages (`/sign-in`, `/sign-up`) |
| `MAIL_DRIVER` | `resend` or `smtp` for workspace invites; omit to log the accept URL |
| `RESEND_API_KEY` / `MAIL_FROM` | Resend |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASS` / `MAIL_FROM` | SMTP |
| `DATA_ENCRYPTION_KEY` | Optional 32-byte hex; encrypts Login passwords and secret step values at rest. Web and worker must match. |
| `WITNESS_WORKER_CONCURRENCY` | Playwright jobs per worker process (default `1`). Extra `pnpm --filter worker start` processes share the same Redis queue. |
| `WITNESS_RUN_PACE` | `auto` (default): suite runs go fast, workbench runs are slowed so the video is watchable. `watch` or `fast` forces one pace. |
| `AI_PROVIDER` / `AI_BASE_URL` / `AI_API_KEY` | Unused until CaseSpec parsing |

## Checks

```bash
pnpm typecheck   # schema, web, worker
pnpm test        # schema parser tests (Vitest)
```

CI (`.github/workflows/ci.yml`) runs both on every pull request and push to `main`.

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

## Adding a real target later

A Target is any web app: `baseUrl` + Playwright UI login saved as `storageState`. Wait strategy and selector preference are per target. The demo Laravel CRM is one optional target, not part of this product.

Point the worker at a host app with `http://host.docker.internal:<port>` if the worker is in Docker. Week-1 runs the web app and worker on the host; Compose only runs Postgres, Redis, and MinIO.

## Layout

```
apps/web          Next.js control plane
apps/worker       Playwright + BullMQ
packages/schema   Zod: CaseSpec, Trace, Tour
packages/db       Prisma
packages/prompts  Versioned LLM prompts (not wired)
fixtures/cases    Sample English cases
```
