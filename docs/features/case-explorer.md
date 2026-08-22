# Case explorer

## What it does

The left **Test cases** list can be filtered by title, pasted English, or folder name. Persona, severity, and category sit behind **Filters**. Severity is color-coded on each row (blocker red, high orange, medium amber). Cases with a folder group under collapsible headers; drag a case onto a folder to move it, or drag a folder header to reorder. **Run all**, **Run visible**, and **Run untested** queue those cases; **Run** on a folder header queues that group. Runs under a case stay hidden until you expand that case. Starting a run expands it so the new run is visible. A copy icon on each row duplicates that case as `(copy)` (then `(copy 2)`, …) without copying runs. **Actions** holds Add case, Upload CSV, Sample, and Delete all. **Sample** only adds fixtures whose titles are not already on the product. **Delete all** removes every case on the product plus runs and videos.

## Who uses it

Anyone with more than a handful of cases or repeated runs on one product.

## How to try it

1. Open a product with several cases.
2. Type in **Search cases**. Open **Filters** for persona, severity, and category.
3. Use the ▸ / ▾ control on a case to show or hide its runs. Clicking the case title still opens the editor. Folder headers collapse the group. Drag a case onto another folder (or Ungrouped). Drag a folder header to change group order.
4. Click the copy icon on a row to duplicate that case and edit the copy.
5. Open **Actions** → **Sample** twice: the second click should not add another `hello` / `Sign in as owner` / `Create a contact`.
6. Open **Actions** → **Delete all** and confirm: the list is empty; Login and Files are unchanged.

The product API still returns at most the latest 8 runs per case.

## Checks

`pnpm --filter web exec tsc --noEmit`

## Known gaps

- Search is client-side on the loaded case list, not a server query.
- Older runs beyond the latest 8 are not listed.
