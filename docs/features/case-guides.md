# Case guides

## What it does

A passing run can be read as a how-to guide. Each screenshot has an orange box around the field or button the step used (not on "Open" steps, and not when the step left the page, such as a click that navigates). **Guide** on a passed run (next to Share) opens `/runs/:id/guide`: the case title, then one plain sentence per step with the screenshot taken at that step ("Enter **Ada Lovelace** in **Full name**.", "Click **Request demo**.", "You should see **Thanks, we'll be in touch**."). Waits and branch checks are left out; the branch arm the run took is shown. Secret steps read "Enter your **Password**." and never show the value.

From the guide page:

- **Print or save as PDF** — print styles drop the buttons and keep each step on one page.
- **Edit** next to a sentence (members) — rewrite it, with `**double stars**` for bold. The wording is saved on the case by step, so later runs' guides use it too, and **Reset to the original** goes back. Every format below uses it.
- **Download HTML** — one self-contained file with the screenshots inside, for a help centre, wiki, or email.
- **Download HTML with clips** — the same file with each step's clip as an animated GIF in place of its screenshot, made in your browser (larger: about 2 MB for four steps).
- **Copy as Markdown** — the steps as a numbered list (no screenshots).
- **Play clip** under a step — plays that step's part of the run video in place of the screenshot, looping, from just before the step until a moment after it.
- **Save GIF** under a step, or **Save run as GIF** at the top — makes an animated GIF of the clip (10 frames a second, up to 960 px wide) or of the whole run (5 a second, 720 px, the first minute of a longer run), for a help article, a changelog, or a pull request. GIFs are made in your browser; nothing is stored.

The guide uses the steps the run actually ran (its saved spec), so editing the case later doesn't change an old run's guide. A guide of a run that didn't pass stops before the failing step and says so.

## Who uses it

Support and product people who want an up-to-date how-to without taking screenshots by hand: run the case after a release, and the guide matches the product as it is.

## How to try it

1. Run a case until it passes.
2. Click **Guide** above the run, then **Download HTML** or **Print or save as PDF**.

API (viewers): `GET /api/runs/:id/guide?format=md` (Markdown) or `?format=html` (the self-contained file). `GET /api/runs/:id/video` streams the run's video from Witness's own address (with Range requests), which the clips and GIFs use; storage needs no CORS setup.

API for rewritten sentences (members): `PATCH /api/cases/:id/guide-text` with `{ stepId, text }`, or `text: null` to reset (`Case.guideText`; migration `20261222100000_case_guide_text`). A sentence is one line, at most 500 characters. A step removed from the case drops its rewritten sentence from guides.

Runs record where each step is in the video (`Step.clipStartMs`, `Step.clipEndMs`; migration `20261221090000_step_clip_times`). Older runs show no clip buttons.

## Checks

`pnpm test` covers the wording (each step kind, secrets, kinds of click), following a run through a branch with a step retried, stopping at a failure, the Markdown, and HTML escaping. Checked on a seven-step form case with a secret password: seven sentences, seven screenshots embedded in a 220 KB HTML file, and the password nowhere in the page, the HTML, or the Markdown.

Clips: on a MultiCRM run (open Companies, search, open Farmkart Foods Limited), the "Click Search" clip looped between 3.6 s and 5.2 s of the video; its GIF was 15 frames at 960×600 (591 KB), the whole run 20 frames at 720×450 (480 KB), and Chromium decoded both. `pnpm test` round-trips the GIF encoder through a decoder (exact colours on flat screens, still frames merged, a full LZW table).

Editing: on a MultiCRM guide, step 2 rewritten as "Search for **Farmkart** in the companies list." showed in the page and the Markdown, an empty sentence was refused, and **Reset to the original** brought back the generated one. **Download HTML with clips** made a 2.1 MB file with all four steps as GIFs (19 frames in the first) and the rewritten sentence.

## Known gaps

- Rewritten sentences are per case, not per run: an old run's guide shows today's wording for its steps.
- Uses the run's screenshots as they are, including any test data shown on screen.
- GIFs use one 256-colour palette for the whole clip: app screens look right, photos and gradients band. There is no MP4 or WebM clip download; the full run video is on the run.
- **Download HTML with clips** needs the run's video, so it isn't offered once the product's **Keep run videos** period has removed it.
