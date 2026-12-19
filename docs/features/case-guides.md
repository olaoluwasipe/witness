# Case guides

## What it does

A passing run can be read as a how-to guide. Each screenshot has an orange box around the field or button the step used (not on "Open" steps, and not when the step left the page, such as a click that navigates). **Guide** on a passed run (next to Share) opens `/runs/:id/guide`: the case title, then one plain sentence per step with the screenshot taken at that step ("Enter **Ada Lovelace** in **Full name**.", "Click **Request demo**.", "You should see **Thanks, we'll be in touch**."). Waits and branch checks are left out; the branch arm the run took is shown. Secret steps read "Enter your **Password**." and never show the value.

From the guide page:

- **Print or save as PDF** — print styles drop the buttons and keep each step on one page.
- **Download HTML** — one self-contained file with the screenshots inside, for a help centre, wiki, or email.
- **Copy as Markdown** — the steps as a numbered list (no screenshots).

The guide uses the steps the run actually ran (its saved spec), so editing the case later doesn't change an old run's guide. A guide of a run that didn't pass stops before the failing step and says so.

## Who uses it

Support and product people who want an up-to-date how-to without taking screenshots by hand: run the case after a release, and the guide matches the product as it is.

## How to try it

1. Run a case until it passes.
2. Click **Guide** above the run, then **Download HTML** or **Print or save as PDF**.

API (viewers): `GET /api/runs/:id/guide?format=md` (Markdown) or `?format=html` (the self-contained file).

## Checks

`pnpm test` covers the wording (each step kind, secrets, kinds of click), following a run through a branch with a step retried, stopping at a failure, the Markdown, and HTML escaping. Checked on a seven-step form case with a secret password: seven sentences, seven screenshots embedded in a 220 KB HTML file, and the password nowhere in the page, the HTML, or the Markdown.

## Known gaps

- The wording is fixed English; there is no editing of a sentence before export.
- Uses the run's screenshots as they are, including any test data shown on screen.
