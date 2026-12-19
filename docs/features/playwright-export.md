# Playwright export

## What it does

Download cases as a Playwright test file you can keep in your own repository and run with `npx playwright test`, with no Witness involved. **Export** in the header downloads the open case; **Actions → Export to Playwright** downloads every case in the product as one file (one `test()` per case, ordered by folder then title).

The file:

- Sets `baseURL` to the product's base URL, overridable with `BASE_URL`.
- Finds elements the way Witness does: a kind maps to the matching Playwright locator (`button` → `getByRole("button")`, `h2` → `getByRole("heading", { level: 2 })`, `image` → `getByAltText`), fields fall back from label to placeholder to test id, and anything else tries test id, button, link, label, placeholder, then text. Element counts use the same query as Witness.
- Turns Yes/No branches and `if` / `unless` guards into `if` blocks, dropdowns into a `choose()` helper that handles native and custom ones, and **Expect** checks into `expect` at the end (URL, text, field value, element count, HTTP status, no JavaScript errors).
- Never writes secret values. A secret step reads an environment variable named after its field (`WITNESS_PASSWORD`), listed at the top of the file.
- Notes what Witness sets up that the file can't: the saved login a case signs in as (point Playwright's `storageState` at a session), its viewport, its fixtures, and upload files expected in `./files`.

Only the helpers a file uses are included.

## Who uses it

Teams who want their Witness cases in their own CI or editor, or who want to leave with their tests.

## How to try it

1. Open a case and click **Export**, or **Actions → Export to Playwright** for all of them.
2. Put the file in a project with `@playwright/test` installed and run `npx playwright test <file>`. Set `BASE_URL` and any `WITNESS_*` secrets it lists first.

API (viewers): `GET /api/cases/:id/playwright` and `GET /api/targets/:id/playwright` (attachment `.spec.ts`).

## Checks

`pnpm test` covers locators per kind, branches, guards, waits, secrets kept out, expects, helpers included only when used, and unique test titles. Run with Playwright's own test runner against a local form: a case with a secret password, a dropdown, and a checkbox, plus a case with a branch, an `unless` guard, a bare submit, a wait, and URL and count checks, both passed, as they do in Witness. With the button renamed, both failed.

## Known gaps

- Saved logins are not exported; add a `storageState` for cases that sign in.
- `parent` / `child` targets export as plain text lookups.
- Export only; changes made to the file don't come back into Witness.
