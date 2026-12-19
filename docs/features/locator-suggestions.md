# Locator suggestions

## What it does

When a step cannot find its target, the worker looks at the visible buttons, links, fields, labels, and headings on the page and suggests the closest names: "Could not find "Log in". Did you mean "Sign in"?". The top three are saved on the failed step. In **Errors**, each suggestion shows its kind (button, link, textbox…) and members get **Use**, which points that case step at the suggestion. **Run again** then reruns the case.

Ranking blends edit distance and shared words, favors fields for set/choose steps and buttons or links for clicks, leaves out the exact text the step already tried, and drops weak matches. Applying a suggestion changes only the step the run reported (matched by its step id and old target), so a case edited since the run is refused with a message instead of changing the wrong step. Pasted English swaps the old text for the new where it appears; generated English is rebuilt from the steps.

## Who uses it

Anyone whose case broke because the app renamed a button or label.

## How to try it

1. Add a case that clicks text the page doesn't have, but almost has (for example "Log in" on a page with "Sign in").
2. Run it. The step fails with "Did you mean "Sign in"?".
3. Open **Errors**, click **Use** next to the suggestion, then **Run again**.

API: failed steps in `GET /api/runs/:id` carry `suggestions: [{ target, kind, score }]`. `POST /api/cases/:id/retarget` with `{ stepId, from, to }` applies one (members; 409 if the step changed).

## Checks

`pnpm test` covers ranking and the step lookup (including steps inside branches). Checked against a local page: the failed step suggested "Sign in", **Use** updated the case and its English, and **Run again** passed.

## Known gaps

- Suggestions come from names on the page at the moment of failure; an element that appears later, or inside an iframe or closed menu, is not seen.
- A wrong `as` (for example a button marked as a link) is not suggested as a fix.
