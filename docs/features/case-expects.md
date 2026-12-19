# Case expects

## What it does

A case can assert more than visible text. Expects are a list you edit in the form (or CSV/English). They run after the steps and **fail the run** if they do not match.

Kinds: **text**, **field**, **url** (contains or equals), **status** (HTTP, optional method + URL substring), **count** (how many visible elements match, optional `as` kind; hidden ones don't count), **no JS**.

The same check kinds (except no JS) work as **if / unless** on a step and as an **If** block check. A failed guard skips; it does not fail the run.

## Who uses it

Anyone asserting a redirect, a 403, a row count, or a field value.

## How to try it

1. Open a case. Under What, **Add expect**.
2. Kind **url**, contains `/dashboard`.
3. **Add expect**, kind **status**, `403`, URL `/api/admin`.
4. On a step, set **if** to status/url/count instead of only visible text. Nested If blocks use the same editor.
5. Save and run. A missed status is a failed assert in the flow; a missed **if** is skip.

CSV: `url /dashboard | status 403 /api/admin | count 0 Contacts`. English: `If url /login`.

## Checks

`pnpm --filter @witnessai/schema typecheck`, `pnpm --filter web exec tsc --noEmit`, `pnpm --filter worker exec tsc --noEmit`

## Known gaps

- HTTP status uses traffic captured so far; an If at the start of the case will take the No arm if nothing has been requested yet.
- Count uses a text/CSS approximation, not a full locator strategy pass.
