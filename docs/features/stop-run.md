# Stop a run

## What it does

While a case is queued or running, **Stop** in the header cancels it. Queued jobs are removed from the run queue. A running browser is closed; the run status becomes `cancelled`. During a batch, Stop also cancels every remaining queued run in that batch.

## Who uses it

Anyone who started a case and does not want it to finish.

## How to try it

1. Run a case.
2. Click **Stop** while the header shows the run in progress.
3. Status should become `cancelled`. **Run case** is available again. During a batch, remaining queued cases cancel too.

## Checks

`pnpm --filter @witnessai/schema typecheck`, `pnpm --filter web exec tsc --noEmit`, `pnpm --filter worker exec tsc --noEmit`

## Known gaps

- Stop is checked between steps and by closing the page; a long in-flight click may take a moment to abort.
- Partial video is not always saved for a cancelled run.
