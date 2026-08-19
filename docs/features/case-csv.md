# Case CSV

## What it does

Upload a CSV or TSV of cases. Each row becomes a What/When/Where prompt you can edit in the form. Comma vs tab is detected from the header (more tabs than commas → TSV). Extra columns are ignored. Optional `severity` (`blocker`, `high`, `medium`), `category` (free text; suggestions: `escalation`, `scope`, `tenant`, `ui-parity`, `audit`), and `folder` (`RBAC`, `UI responses`; aliases `suite`, `group`) show on the case form and explorer.

The form and CSV write the same `CasePrompt`. Anything you import can be added, edited, or removed in the case form without going back to the spreadsheet.

Steps use `|` or newlines. Verbs: `navigate`, `click`, `choose`, `set`, `submit`, `wait`, `assert`. If blocks: `If … | Yes: … | No: …`. File upload: `set Invoice as file = invoice.pdf`. Expects: phrases, `field Name = value`, `url /path`, `status 403 /api/admin`, `count 0 Contacts`, `no_js_errors`.

Fixtures are labels you seed yourself. They show on the run as `Assumed: …`.

## Who uses it

Anyone bulk-importing cases instead of filling the form one by one.

## How to try it

**Form:** Add case → fill Where / When (persona, folder, severity, category, fixtures) / What (steps, If, expects) → Save.

**CSV:** Download the sample from the workbench (**Download sample CSV** or `GET /api/fixtures/sample-cases`). **Upload CSV** on a product. Open a case and edit the same fields in the form.

Prefer comma in committed samples. TSV with a `title` header works the same.

## Checks

`pnpm --filter @witnessai/schema typecheck`, `pnpm --filter web exec tsc --noEmit`

## Known gaps

- Fixtures are labels only (you seed the app). WitnessAI does not POST seed hooks.
