# Old run files cleaned up

## What it does

Run videos and screenshots are most of what Witness stores (about 0.5–1 MB a run). Each product keeps them for a set time, **Settings → Keep run videos**: 7, 30 (the default), or 90 days, 1 year, or Forever. Once an hour the worker removes the videos, screenshots, and Playwright traces of finished runs older than that, but never from a case's 5 newest runs, so every case keeps something to look at however rarely it runs.

What stays: the run, its result, steps, errors, the trace's step list (`trace.json`), run history, and share links. A run whose files were removed says so where its video would be ("Video removed"), on its share page, and on its guide, which keeps its sentences without pictures. Runs with no case (one-off checks) are cleaned up by age alone.

## Who uses it

Anyone hosting Witness: storage stays roughly flat instead of growing with every scheduled and CI run. Admins pick the period per product (a product whose old videos matter, Forever).

## How to try it

1. Open a product as an admin, **Settings → Keep run videos**, pick a period.
2. Runs older than that (by when they finished) lose their files at the next hourly sweep, the first one 5 minutes after the worker starts.

API (admins): `PATCH /api/targets/:id` with `{ "keepRunFilesDays": 7 | 30 | 90 | 365 | null }` (`null` = forever). Runs show `filesRemovedAt` once cleaned (`Target.keepRunFilesDays`, `Run.filesRemovedAt`; migration `20261222090000_run_file_cleanup`).

`WITNESS_FILE_CLEANUP=off` on the worker turns the sweep off everywhere; use it on a development machine whose old runs you want to keep.

## Checks

On a temporary product with one case run 7 times and every run dated 40 days back: the sweep removed the files of the 2 oldest runs (8 files) and left the 5 newest alone; a second sweep removed nothing. The cleaned runs kept their 3 steps and `trace.json`, their screenshots and video were gone from storage, and their screenshot links were cleared. With **Forever** nothing was eligible. The setting accepted 90, Forever, and 30, and refused 12. A cleaned run's guide showed its sentences and the note, with no clip buttons.

## Known gaps

- The period counts from when a run finished, not from when anyone last looked at it.
- A shared link to a cleaned run still works but has no video or screenshots.
- Suite-run PR comments keep their screenshot links; once the run's files are removed those images stop loading.
