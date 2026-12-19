# Playwright export

## What it does

Download cases as a Playwright test file you can keep in your own repository and run with `npx playwright test`, with no Witness involved. **Export** in the header downloads the open case; **Actions → Export to Playwright** downloads every case in the product as one file (one `test()` per case, ordered by folder then title).

The file:

- Sets `baseURL` to the product's base URL, overridable with `BASE_URL`.
- Finds elements the way Witness does: a kind maps to the matching Playwright locator (`button` → `getByRole("button")`, `h2` → `getByRole("heading", { level: 2 })`, `image` → `getByAltText`), fields fall back from label to placeholder to test id (a link or button with that label isn't a field), and anything else tries test id, button, link, label, placeholder, then text. Element counts use the same query as Witness.
- Picks among several matches the way Witness does, through a `pick()` helper: visible ones only, whole-name matches before partial ones, then the one nearest the element the last step used (on a fresh page, the one in the main content rather than a header, sidebar, or dev-tool overlay). A click that opens another page waits for it before the next step, and text checks accept any visible copy or a dropdown showing the text as its chosen option.
- Turns Yes/No branches and `if` / `unless` guards into `if` blocks, dropdowns into a `choose()` helper that handles native and custom ones, and **Expect** checks into `expect` at the end (URL, text, field value, element count, HTTP status, no JavaScript errors).
- Never writes secret values. A secret step reads an environment variable named after its field (`WITNESS_PASSWORD`), listed at the top of the file.
- Signs in like Witness. Cases that use a saved login are grouped under `test.describe("Signed in as …")`; a username-and-password login signs in once per worker with the same field and button fallbacks as Witness and reuses the session. The login URL and any selectors are written; the username and password come from `WITNESS_<LOGIN>_USERNAME` and `WITNESS_<LOGIN>_PASSWORD`. A stored-session login reads a session file path from `WITNESS_<LOGIN>_STORAGE_STATE` (make one with `npx playwright codegen --save-storage`).
- Uploads files from `./files` (listed at the top), into the labelled file input or through the picker a button opens.
- Runs each case at its viewport: the product's default for the file, and a `test.describe("On iPhone 13")` (combined with any login) for cases set to another. Named devices use Playwright's device settings in Chromium, as Witness does.
- Notes what it can't set up: a case's fixtures, and a saved login or viewport the product doesn't have.

Only the helpers a file uses are included.

## Who uses it

Teams who want their Witness cases in their own CI or editor, or who want to leave with their tests.

## How to try it

1. Open a case and click **Export**, or **Actions → Export to Playwright** for all of them.
2. Put the file in a project with `@playwright/test` installed and run `npx playwright test <file>`. Set `BASE_URL` and the `WITNESS_*` variables it lists first, and copy any test files it lists into `./files`.

API (viewers): `GET /api/cases/:id/playwright` and `GET /api/targets/:id/playwright` (attachment `.spec.ts`).

## Checks

`pnpm test` covers locators per kind, branches, guards, waits, secrets kept out, expects, helpers included only when used, and unique test titles. Run with Playwright's own test runner against a local form: a case with a secret password, a dropdown, and a checkbox, plus a case with a branch, an `unless` guard, a bare submit, a wait, and URL and count checks, both passed, as they do in Witness. With the button renamed, both failed.

Saved logins: a case signed in as "ada" (username and password) and a public case exported together; with the right `WITNESS_ADA_*` values both passed, no credentials were in the file, and with a wrong password the signed-in test failed with "Signing in at …/login didn't leave the login page". Uploads: a case uploading into a labelled input and through an "Attach receipt" button passed.

Matching: five cases on a page with a sidebar "Search menu…" box, a top-bar Search icon, a dev-tool overlay with an "Edit" button, a hidden copy of a name, a link that navigates after a delay, and a "Contacts" link next to a "Contact" field. The previous export failed four (it filled the link, clicked the top bar, clicked the overlay, and waited on the hidden copy); this one passes all five, and the file type-checks under `strict`.

Viewports: cases at the product's 1280×720 default, a custom 600×700, and iPhone 13 checked the page's own width (1280, 600, 390) and whether it saw a mobile browser; all three passed in Witness and in the export.

## Known gaps

- Magic-link and cookie logins export as a stored session you make yourself.
- `parent` / `child` targets export as plain text lookups.
- Export only; changes made to the file don't come back into Witness.
