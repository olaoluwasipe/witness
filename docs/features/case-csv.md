# Case CSV

## What it does

Upload a CSV or TSV of cases. Each row becomes a What/When/Where prompt you can edit in the form. Comma vs tab is detected from the header (more tabs than commas → TSV). Extra columns are ignored. Optional `severity` (`blocker`, `high`, `medium`) and `category` (free text; suggestions: `escalation`, `scope`, `tenant`, `ui-parity`, `audit`) show on the case form and explorer.

Steps use `|` or newlines. Verbs: `navigate`, `click`, `choose`, `set`, `submit`, `wait`, `assert`. Expects are phrases, `field Name = value`, or `no_js_errors`.

## Who uses it

Anyone bulk-importing cases instead of filling the form one by one.

## How to try it

1. Download the sample from the workbench (**Download sample CSV**) or `GET /api/fixtures/sample-cases`.
2. **Upload CSV** on a product. TSV with a `title` header works the same.
3. Open a case: When shows severity/category; edit them in the form and save.

The form and CSV write the same `CasePrompt`. Prefer comma in committed samples.

## Checks

`pnpm --filter @witnessai/schema typecheck`, `pnpm --filter web exec tsc --noEmit`

## Known gaps

- Fixtures are labels only (you seed the app).
- Stronger expects (`url`, `http_status`, `element_count`) are edited in the form; see `case-expects.md`.
