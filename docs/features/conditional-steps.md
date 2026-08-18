# Conditional steps

## What it does

Two ways to fork a case:

1. **Guarded step** — one action runs only when something is on the page (`if`) or only when it is not (`unless`). A skipped step is success, not failure. “Do this instead” is two steps with opposite guards.
2. **If block** — a section with **Yes** and **No** nested steps. The check runs once; only one arm runs. The unused arm is skip.

## Who uses it

Anyone whose app has optional UI (cookie banners, empty states) or a flowchart (“if the user already exists, open contacts; otherwise check activities”).

## How to try it

**Guarded step:** in the case form, set a step to **if visible** or **unless visible** and the text to look for.

**If block:** **Add If** under any step (or on an empty list), fill the check, and add steps under **Yes** and **No**. Nested **Add If** is allowed. Each row inserts the next step or If immediately after it.

Or paste English:

```
If Accept cookies is visible
click Accept cookies
Otherwise
click Continue
```

```
If user already exists
Yes:
  Open /contacts
  Click Jane
  Click New deal
No:
  Open /activities
  Assert logged
```

Then **Turn into steps**, save, and run. The sidebar shows `if` with **yes** / **no**, and unused-arm steps as `skip` using the action you authored (for example `navigate /crm/contacts`, not the page you were already on).

CSV suffix still works for a single guarded action: `click Accept cookies if Accept cookies`.

## Checks

`pnpm --filter @witnessai/schema typecheck`, `pnpm --filter web exec tsc --noEmit`, `pnpm --filter worker exec tsc --noEmit`.

## Known gaps

- Guards use a short timeout (~800ms). Slow-appearing UI may skip when it should run.
- After a No arm, a following step in pasted English is collected into No unless it is another `If` / `Yes:` / `No:` header.
- `no_js_errors` is not a valid step guard.
