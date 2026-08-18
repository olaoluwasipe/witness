# Case explorer

## What it does

The left **Test cases** list can be filtered by title or pasted English. Runs under a case stay hidden until you expand that case. Starting a run expands it so the new run is visible.

## Who uses it

Anyone with more than a handful of cases or repeated runs on one product.

## How to try it

1. Open a product with several cases.
2. Type in **Search cases**.
3. Use the ▸ / ▾ control on a case to show or hide its runs. Clicking the case title still opens the editor.

The product API still returns at most the latest 8 runs per case.

## Checks

`pnpm --filter web exec tsc --noEmit`

## Known gaps

- Search is client-side on the loaded case list, not a server query.
- Older runs beyond the latest 8 are not listed.
