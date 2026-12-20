# Record a case by clicking

## What it does

**Actions → Record by clicking** opens the product in a browser that the worker drives, streamed into the workbench. Click and type in the page as you would; each action becomes a case step:

| You do | Step recorded |
|---|---|
| Click a button, link, tab, checkbox | `click <name>` with its kind (`as: button`, `link`, `checkbox`…) |
| Click a field, then type | `set <label> to <value>`; more typing into the same field updates that one step. Password fields are marked secret (stored encrypted, shown as ••••). |
| Click a dropdown | A native `<select>`: Witness lists its options; picking one records `choose <option> in <label>`. A dropdown drawn by the page (`role="combobox"`, `role="listbox"`, or a button with `aria-haspopup="listbox"`): it opens in the page, and clicking an option records the same `choose` step. Clicking something else instead records the click that opened it. A dropdown you type into to filter (an `<input role="combobox">`, as in react-select): type, then click an option or arrow to it and press Enter; either records `choose France in Country`, which replaces the typing (the run types the text when the option only shows after typing). |
| Enter in a field | `submit` |
| **Check text**, then click text | `assert` that the text is shown |
| **Hover**, then click a menu | `hover <name>`: the pointer rests on it so a menu that opens on hover shows, without clicking it (a menu label that is also a link stays on the page). Then click the item in the menu. |
| Click or type inside an iframe | The same steps as on the page (an embedded sign-up form, editor, or payment field). Runs and Playwright exports look in the page first, then in its iframes. |
| Click something that opens a file picker | Witness lists the product's test files (**Settings → Files**); picking one records `set <field> as file = <name>`, named after the file input's label, or after the button you clicked when the input is hidden |
| **Go to /path** | `open /path` |

Steps are named the way a person would (label, accessible name, text, placeholder), and each name is checked against the page: the recorder confirms the name finds the element you clicked, falls back to its `data-testid`, and marks the step "Another element matches this name first" when neither is certain. Scrolling and Tab move around without adding steps. Remove a step with ✕, give the case a title (and folder), and **Save case**; it opens in the editor like any other case.

Recording can start signed in with a saved login (same rules as a run of the case). The browser closes when you save or close the dialog, after 10 minutes without an action, or after 30 minutes.

### Re-record from a step

When a case breaks because the page changed, record it again from where it broke instead of starting over. **Re-record from this step** under a failing step in **Errors** (or **Re-record** in the header, then pick the step under **Record from**) opens the recorder on that case. Witness replays the steps before it, greyed out as **kept**, then hands you the browser; record the rest and **Save changes**. The chosen step and everything after it are replaced, the title, persona, and folder are kept, and the English is rewritten from the new steps. **After the last step** keeps every step and adds to the end.

If a kept step fails on replay (the page changed earlier than the error showed), recording starts from that step instead, with a note saying so. Steps inside a Yes/No branch can't be a starting point, so a case with a branch can be re-recorded from the branch or before it.

## Who uses it

Anyone writing a first case, or a case for a flow that's quicker to show than to describe.

## How to try it

1. Open a product, then **Actions → Record by clicking** (or **Record by clicking** in the setup guide on a new product).
2. Pick the start page and who to sign in as, then **Start recording**.
3. Click into a field and type, pick from a dropdown, click a button. Use **Check text** for what should be shown after.
4. Title it and **Save case**, then **Run case**.
5. Rename a button in the app so the case fails. Open the run's **Errors**, click **Re-record from this step**, **Start recording**, click the renamed button, and **Save changes**. Run it again.

API (members; a recording belongs to whoever started it): `POST /api/targets/:id/recordings` with `{ route, persona? }` (or `{ caseId, fromStepId }` to replay a saved case up to that step; `fromStepId: null` replays all of it) returns `{ id }`; `POST /api/recordings/:id` sends `{ type: "click" | "check" | "hover", x, y }` (fractions of the page), `{ type: "type", text }`, `{ type: "press", key }`, `{ type: "choose", value }`, `{ type: "upload", name }` (after a `files` event), `{ type: "goto", route }`, or `{ type: "scroll", dy }`; `GET /api/recordings/:id?after=n` returns new events; `GET /api/recordings/:id/frames` streams the page; `DELETE /api/recordings/:id` closes it.

Recordings use their own worker queue (`WITNESS_RECORD_CONCURRENCY`, default 2), so they never wait behind runs or hold up a suite.

## Checks

`pnpm test` covers the step mapping (kinds, which clicks record, secret passwords, merged typing, command validation). Checked against a local form: two fields, a password, a dropdown, a checkbox, two text checks, and a submit button that shares its name with a nav link recorded as nine clean steps; the saved case ran and passed, and the password was not stored in plain text.

Re-record: a five-step form case whose button was renamed failed at step 4; **Re-record from this step** replayed steps 1–3 (shown as kept), the new button click and text check were recorded, **Save changes** rewrote the case and its English, and the case passed. A replay that broke on a kept step handed over at that step with the reason; a `caseId` from another product is refused (404).

Uploads: on a page with a labelled file input and a hidden one behind an "Attach receipt" button, both clicks opened the file list, each recorded an upload step (named "Invoice" and "Attach receipt"), the page showed both files arrived, and the saved case ran and passed.

Dropdowns: on a page with a button that opens a list and a `role="combobox"`, picking an option in each recorded `choose 11-50 in Team size` and `choose Asia in Region`; the case passed in Witness and as a Playwright export. Opening a list and then clicking elsewhere kept the click that opened it. Typing into a filterable `<input role="combobox">`: clicking it, typing "fi", and clicking Finland recorded `set Country to fi` and `choose Finland in Country`; the case passed in Witness and as a Playwright export.

Hover, Enter, and iframes: on a page with a hover-only menu whose label is a link, a combobox that lists matches only after typing, and an email form inside an iframe, the recorder recorded `hover Products`, `click Pricing as link`, `choose Company Farmhouse Co` (typing "farm", two arrow presses, and Enter; it replaced the typed text), `set Email ada`, and `click Join as button`. The saved case passed in Witness (the iframe steps found "in a frame") and as a Playwright export, and its guide reads "Point to **Products**."

## Known gaps

- Drag and drop and right-clicks aren't recorded.
- An upload records one file from the product's test files; files from your computer have to be added under **Settings → Files** first.
- Enter in a dropdown records the option the list marks as highlighted (`aria-activedescendant`, `aria-selected`, or the usual "highlighted" or "focused" markers); a list that marks it some other way asks you to click instead.
- An element named the same on the page and in an iframe resolves to the page's one first (the recorder warns when its name finds something else first). Text checks under **Expect** look only at the page, not inside iframes; use a **Check text** step for text in an iframe.
- Shortcuts with Ctrl/Cmd/Alt are not sent to the page.
