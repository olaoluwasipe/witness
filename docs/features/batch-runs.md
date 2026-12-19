# Batch runs

## What it does

Queue many cases on a product and watch them run one at a time. **Run all**, **Run visible** (search + persona), **Run untested** (latest run is not passed), and **Run** on a folder header all enqueue the matching cases. The server picks them with the explorer's search and filters, so a batch covers matches in folders that are collapsed or not yet paged in. The header shows progress (`4/12 · 3 passed · 1 failed`). **Stop** cancels the current run and the rest of the queue. A batch is a server-side suite run (marked as from the workbench, no retries, no Slack alert), so refreshing the page or coming back later picks it up again: the header shows its progress, the running case opens, and **Stop** still stops it all.

The worker still runs one job at a time, so named logins keep a single Playwright session.

## Who uses it

Anyone with a folder of cases (RBAC, UI) who does not want to click **Run case** on each row.

## How to try it

1. Open a product with several cases. Optionally search or pick a persona.
2. Click **Run visible**, **Run all**, **Run untested**, or **Run** on a folder. More than eight cases asks to confirm. At most 100 cases per batch; past that, Witness says how many match so you can narrow the search.
3. The Browser tab follows the live run. Header counts tick as each case finishes.
4. Click **Stop**. Remaining queued runs become `cancelled`.

## Checks

`pnpm --filter web exec tsc --noEmit`

## Known gaps

- A refresh loses the in-page progress bar; jobs already on the queue still run until you stop each one.
- Batches are not persisted. There is no pause, retry-failed, or parallel workers.
