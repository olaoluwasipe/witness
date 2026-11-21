# Run errors drawer

## What it does

Opens a slide-out on the selected run with errors already saved on that run: **Flow** (failed steps), **Console** (page `console.error` / crashes), and **Network** (HTTP 4xx/5xx). Clicking a flow row selects that step in the tree. **Copy** on a row copies that error; **Copy all** in the header copies Flow, Console, and Network as plain text. Failures are not repeated above the browser screenshot.

## Who uses it

Anyone diagnosing a failed or noisy run without leaving the workbench.

## How to try it

1. Open a product, select a run (or run a case).
2. Click **Errors** in the editor tab bar. The badge is the total count.
3. Use **Flow** to jump to the failing step. **Copy** a row or **Copy all**. Escape or the backdrop closes the panel.

Errors are stored when the run finishes (`consoleErrors`, `networkFailures`, `problemNote`, each `Step.error`). Re-open an old run to see them.

## Checks

`pnpm --filter web exec tsc --noEmit`

## Known gaps

- Console and network lists fill in after the run completes, not live while Playwright is still going.
- The drawer is per run, not an aggregate across all runs of a case.
- Live status reconnects on a failed poll (`run-poll.md`); this drawer still reads the run after it is terminal.
