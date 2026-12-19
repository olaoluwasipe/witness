# Case explorer

## What it does

The left **Test cases** list can be filtered by title, pasted English, or folder name. Persona, severity, and category sit behind **Filters**. Severity is color-coded on each row (blocker red, high orange, medium amber). A small dot before the title shows the latest run: hollow grey if never run, blue if queued, pulsing blue if running, green if passed, red if failed, grey if cancelled. An open case shows **Run history** above its English: one mark per run for its last 30 (green passed, amber passed only on retry, red failed), oldest on the left, with "7 of 9 passed (78%)"; clicking a mark opens that run (`GET /api/cases/:id/runs`). Cases with a folder group under collapsible headers; drag a case onto a folder to move it, or drag a folder header to reorder. **Run all**, **Run visible**, and **Run untested** queue those cases; **Run** on a folder header queues that group. Runs under a case stay hidden until you expand that case. Starting a run expands it so the new run is visible. A copy icon on each row duplicates that case as `(copy)` (then `(copy 2)`, …) without copying runs. **Actions** holds Add case, Upload CSV, Sample, and Delete all. **Sample** only adds fixtures whose titles are not already on the product. **Delete all** removes every case on the product plus runs and videos.

Search, filters, and paging run on the server. Folder headers show each folder's count for the current search and filters; an open folder loads its first 100 rows, and **Show more** loads the next 100. Collapsed folders load nothing until opened. Rows carry title, folder, persona, severity, category, and the latest 8 runs; a case's prompt and English load when you open it. The open case always has a row, even when it is past the loaded pages (a new or duplicated case is added last). Batches ask the server for the matching ids, so **Run all**, **Run visible**, **Run untested**, and folder **Run** cover every match, not only the loaded rows.

Search matches title, pasted English, folder, severity, and category, case-insensitively and literally (`50%` means those characters), 250 ms after typing stops. The filter columns live on `Case` (`folder`, `persona`, `severity`, `category`, `searchText`) and a database trigger (`case_index_columns`) keeps them in step with the prompt on every insert and update, from any writer.

API: `GET /api/targets/:id/cases` (`q`, `persona`, `severity`, `category`, `folder` or `ungrouped`, `untested=1`, `ids`, `limit` up to 200, `cursor`), with `view=facets` for counts and filter options, `view=ids` for batch ids (first 500 plus the total), and `view=titles` for naming a duplicate. `GET /api/cases/:id` returns one case's prompt and English. `GET /api/targets/:id` no longer includes cases.

## Who uses it

Anyone with more than a handful of cases or repeated runs on one product.

## How to try it

1. Open a product with several cases. Rows with no runs show a hollow grey dot; after a run, the dot matches that outcome without expanding the case.
2. Type in **Search cases**. Open **Filters** for persona, severity, and category.
3. Use the ▸ / ▾ control on a case to show or hide its runs. Clicking the case title still opens the editor. Folder headers collapse the group. Drag a case onto another folder (or Ungrouped). Drag a folder header to change group order.
4. Click **Run all** (or Run on a folder). Queued cases turn solid blue; the live case pulses blue; passed turns green and failed turns red.
5. Click the copy icon on a row to duplicate that case and edit the copy.
6. Open **Actions** → **Sample** twice: the second click should not add another `hello` / `Sign in as owner` / `Create a contact`.
7. Open **Actions** → **Delete all** and confirm: the list is empty; Login and Files are unchanged.

8. Search for text in one case's English: only folders with matches stay, with their counts. With more than 100 cases in a folder, **Show more** appears at its foot.

## Checks

`pnpm typecheck`, `pnpm test`. Checked against a local Witness with 137 (MultiCRM) and 250 cases: paging without gaps or repeats, search and filters matching the old in-browser results, folder moves, duplicate, delete, save, batches capped at 100 with the match count, and 20–80 ms per list request.

## Known gaps

- Search is a substring scan per product (fast at thousands of cases); there is no full-text ranking or trigram index yet.
- After a save or move, open folders reload at most 200 rows each; scroll position is kept, but rows past 200 need **Show more** again.
- Older runs beyond the latest 8 are not listed.
