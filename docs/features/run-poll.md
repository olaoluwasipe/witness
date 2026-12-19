# Live run poll

## What it does

While a run is queued or running, the workbench fetches `GET /api/runs/:id` about once a second. That payload is status, steps, artifacts, and error fields — not `trace` or `specSnapshot`. A blip (503, network) keeps the last run in view and shows **Reconnecting to run…**. After three failures it shows the API error. The next successful poll clears that banner. Auth and missing-run errors (401/403/404) show immediately. The live browser is not polled: it streams frames from `GET /api/runs/:id/frames` (Server-Sent Events, one connection per viewer, `end` when the browser closes). When a run starts or finishes, the explorer refreshes only that case's run list from `GET /api/targets/:id/case-runs?ids=…` instead of reloading the case list.

## Who uses it

Anyone watching a case run in the workbench.

## How to try it

1. Run a case and stay on **Browser**.
2. Status should update without a refresh.
3. A single failed `/api/runs/:id` should say **Reconnecting to run…**, not **Could not load run**.

## Checks

`pnpm --filter web exec tsc --noEmit`

## Known gaps

- Run status is still a one-second poll; only the live browser frames stream.
- The explorer still loads every case on open (no paging), since search, filters, and folders run in the browser.
- Console/network lists still fill in when the run finishes (see `run-errors.md`).
