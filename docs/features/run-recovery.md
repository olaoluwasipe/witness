# Run recovery

## What it does

A run never stays `running` or `queued` forever. If a worker crashes or is killed mid-run, or a queued job disappears from Redis, the run becomes `error` with a note to run it again, and its suite run settles.

- Each worker sweeps once a minute. A `running` run older than 2 minutes whose BullMQ job is no longer active, or a `queued` run older than 2 minutes with no waiting job, is marked `error`.
- If BullMQ redelivers a job whose run is already `running` (its first worker stopped renewing the lock), the worker closes the run out rather than replaying steps against the target.
- Steps, artifacts, and the final status save in one transaction.
- A run renews its saved-login lock every 20 s with a 60 s expiry, so a crashed run's login frees itself within a minute.

## Who uses it

Anyone watching the workbench or polling a suite run from CI.

## How to try it

Start a long case, kill the worker process mid-run, start it again. Within about a minute the run shows **Worker stopped mid-run. Run it again.**

## Checks

Package typecheck (`schema`, `web`, `worker`).

## Known gaps

- Runs are not retried automatically.
