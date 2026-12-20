# Deploying Witness

Witness is two processes and three services:

| Part | What it is | Image / version |
| --- | --- | --- |
| **web** | Next.js app and API, port 3201 | `docker build --target web` |
| **worker** | Runs cases in Chromium (Playwright), records video, runs schedules and cleanup | `docker build --target worker` |
| **migrate** | Applies database migrations, then exits | `docker build --target migrate` |
| Postgres | Cases, runs, steps, workspaces | 16 |
| Redis | Run queue (BullMQ), live browser frames, per-login locks | 7, with persistence |
| S3 storage | Videos, screenshots, traces, saved sessions, test files | MinIO, AWS S3, or any S3-compatible store |

## One machine with Docker Compose

```bash
cp deploy/.env.production.example deploy/.env.production   # fill it in
docker compose -f deploy/docker-compose.yml --env-file deploy/.env.production up -d --build
```

That starts Postgres, Redis, MinIO (with the `witness` bucket), runs migrations, then starts web and the worker. Web listens on `127.0.0.1:3201` and MinIO on `127.0.0.1:9000`; put a TLS proxy in front of both:

- `WEB_URL` (say `https://witness.example.com`) → `127.0.0.1:3201`
- `S3_PUBLIC_ENDPOINT` (say `https://files.witness.example.com`) → `127.0.0.1:9000`. Browsers load screenshots and videos from signed URLs on this address, so it has to be reachable from where people use Witness. It serves nothing without a valid signature.

To upgrade, pull and run the same `up -d --build`: migrations run before the new web and worker start.

**More workers:** `docker compose … up -d --scale worker=3`, or raise `WITNESS_WORKER_CONCURRENCY` (browsers per worker). Each browser wants about 1 CPU and 1 GB of memory. Two runs signed in as the same login on the same product never run at once, whatever the count.

## Elsewhere (Kubernetes, ECS, Fly, Render, …)

Build the three targets and run:

1. `migrate` once per release, before the rest.
2. `web` behind HTTPS. Health check: `GET /api/health` (200 when the database answers, 503 when not).
3. `worker`, as many as you like. It has no port; its container health check reads a heartbeat file it writes every 30 seconds (`WITNESS_HEARTBEAT_FILE`). Give it at least 1 GB of shared memory (`/dev/shm`) for Chromium.

Pass `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` as a build argument to `web`: `NEXT_PUBLIC_*` values are built into the browser code.

The worker has to reach the sites it tests. A site on a private network or a `.test` domain needs the worker on that network or DNS.

## Settings

Web and worker read the same variables; set them on both unless noted.

| Variable | Required | What it does |
| --- | --- | --- |
| `DATABASE_URL` | yes | Postgres connection URL |
| `REDIS_URL` | yes | Redis URL |
| `S3_ENDPOINT` | yes | Storage API the servers use (`http://minio:9000`; leave out for AWS S3 with `S3_FORCE_PATH_STYLE=false`) |
| `S3_PUBLIC_ENDPOINT` | when browsers can't reach `S3_ENDPOINT` | Host put in signed URLs for screenshots and videos |
| `S3_BUCKET` / `S3_REGION` / `S3_ACCESS_KEY` / `S3_SECRET_KEY` | yes | Bucket and credentials |
| `S3_FORCE_PATH_STYLE` | | `true` (default) for MinIO; `false` for AWS S3 |
| `WEB_URL` | yes | Witness's public address, used in links (share links, invites, Slack, PR comments) |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` / `CLERK_SECRET_KEY` | yes | Clerk sign-in. The publishable key is also a web build argument. Without them a production server refuses every request ("Sign-in isn't set up"), except `/api/health`; locally, without them, everyone is the owner of a Local workspace |
| `NEXT_PUBLIC_CLERK_SIGN_IN_URL` / `NEXT_PUBLIC_CLERK_SIGN_UP_URL` | | Defaults `/sign-in`, `/sign-up` |
| `DATA_ENCRYPTION_KEY` | strongly advised | 32-byte hex (`openssl rand -hex 32`); encrypts saved login passwords, secret steps, and Slack webhooks. Web and worker must share it, and changing it makes stored secrets unreadable |
| `TARGET_TZ` | | Default time zone for runs (`Africa/Lagos` if unset; each product can set its own) |
| `MAIL_DRIVER` | | `resend` or `smtp` for invites; unset logs the invite link instead |
| `RESEND_API_KEY` / `MAIL_FROM` | with Resend | |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASS` / `MAIL_FROM` | with SMTP | |
| `AI_BASE_URL` / `AI_API_KEY` / `AI_MODEL` / `AI_TIMEOUT_MS` | | OpenAI-compatible API for free-form English (web). Structured English and CSV need none |
| `WITNESS_WORKER_CONCURRENCY` | | Browsers per worker for runs (default 1) |
| `WITNESS_RECORD_CONCURRENCY` | | Browsers per worker for **Record by clicking** sessions |
| `WITNESS_RUN_PACE` | | `auto` (default), `watch`, or `fast` |
| `WITNESS_FILE_CLEANUP` | | `off` stops deleting old run videos and screenshots (each product's **Keep run videos** setting; default 30 days) |
| `WITNESS_HEARTBEAT_FILE` | | Where the worker writes its heartbeat (worker; the image sets it) |
| `PLAYWRIGHT_CHROME_CHANNEL` | | Use an installed Chrome channel instead of the bundled Chromium (worker) |
| `DEV_AUTH_BYPASS` | never in production | Local development only: everyone is the owner of a Local workspace. Ignored under `next start` unless `WITNESS_ALLOW_AUTH_BYPASS=1` is set too (for a private test server, never a shared one) |
| `WITNESS_SLACK_ALLOW_LOCAL` | never in production | Accept an `http://localhost` Slack webhook (development; ignored in production) |

## Storage and backups

- Back up Postgres (`pg_dump`) and the bucket. Redis holds only the queue and live state; losing it stops runs in progress (the worker marks them as stopped) but loses no results.
- Videos and screenshots are the bulk of storage, about 0.5–1 MB a run. Each product's **Settings → Keep run videos** (7, 30, 90, 365 days, or forever; default 30) deletes older runs' files hourly, while each case's 5 newest runs keep theirs. Results, steps, and history stay.

## Checks

The three images were built and run together with this compose file: migrations applied to an empty database; `/api/health` answered 200, and 503 with the database stopped; without Clerk keys the API refused requests; and a case queued through the web container was run by the worker container in Chromium, its screenshots served from signed MinIO URLs, its video played through the web app, and the bucket refused unsigned requests.
