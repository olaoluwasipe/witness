# Record a case by clicking

## What it does

**Actions → Record by clicking** opens the product in a browser that the worker drives, streamed into the workbench. Click and type in the page as you would; each action becomes a case step:

| You do | Step recorded |
|---|---|
| Click a button, link, tab, checkbox | `click <name>` with its kind (`as: button`, `link`, `checkbox`…) |
| Click a field, then type | `set <label> to <value>`; more typing into the same field updates that one step. Password fields are marked secret (stored encrypted, shown as ••••). |
| Click a dropdown | Witness lists its options; picking one records `choose <option> in <label>` |
| Enter in a field | `submit` |
| **Check text**, then click text | `assert` that the text is shown |
| **Go to /path** | `open /path` |

Steps are named the way a person would (label, accessible name, text, placeholder), and each name is checked against the page: the recorder confirms the name finds the element you clicked, falls back to its `data-testid`, and marks the step "Another element matches this name first" when neither is certain. Scrolling and Tab move around without adding steps. Remove a step with ✕, give the case a title (and folder), and **Save case**; it opens in the editor like any other case.

Recording can start signed in with a saved login (same rules as a run of the case). The browser closes when you save or close the dialog, after 10 minutes without an action, or after 30 minutes.

## Who uses it

Anyone writing a first case, or a case for a flow that's quicker to show than to describe.

## How to try it

1. Open a product, then **Actions → Record by clicking** (or **Record by clicking** in the setup guide on a new product).
2. Pick the start page and who to sign in as, then **Start recording**.
3. Click into a field and type, pick from a dropdown, click a button. Use **Check text** for what should be shown after.
4. Title it and **Save case**, then **Run case**.

API (members; a recording belongs to whoever started it): `POST /api/targets/:id/recordings` with `{ route, persona? }` returns `{ id }`; `POST /api/recordings/:id` sends `{ type: "click" | "check", x, y }` (fractions of the page), `{ type: "type", text }`, `{ type: "press", key }`, `{ type: "choose", value }`, `{ type: "goto", route }`, or `{ type: "scroll", dy }`; `GET /api/recordings/:id?after=n` returns new events; `GET /api/recordings/:id/frames` streams the page; `DELETE /api/recordings/:id` closes it.

Recordings use their own worker queue (`WITNESS_RECORD_CONCURRENCY`, default 2), so they never wait behind runs or hold up a suite.

## Checks

`pnpm test` covers the step mapping (kinds, which clicks record, secret passwords, merged typing, command validation). Checked against a local form: two fields, a password, a dropdown, a checkbox, two text checks, and a submit button that shares its name with a nav link recorded as nine clean steps; the saved case ran and passed, and the password was not stored in plain text.

## Known gaps

- Hover-only menus, drag and drop, file uploads, and right-clicks aren't recorded.
- Custom (non-native) dropdowns record as clicks on the menu and its option, which works but reads less clearly than `choose`.
- Clicks inside iframes are not recorded.
- Shortcuts with Ctrl/Cmd/Alt are not sent to the page.
