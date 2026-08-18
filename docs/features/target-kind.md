# Target kind

## What it does

Each step can say **what kind of element** the target is (`any`, `textbox`, `button`, `link`, `checkbox`, `select`, `text`) so a label like Email does not steal the match from `id="email"`. `set` defaults to textbox, `choose` to select, `submit` to button. Locators then use label, placeholder, role, id, and name — not visible text — unless you pick `text`.

## Who uses it

Anyone whose page has a label and a field that share similar words (Email / `#email`).

## How to try it

1. Open a case with a `set` on an email field.
2. Leave **as** on `any` (set still treats it as a textbox) or choose **textbox**.
3. Target `Email` or `email`. Run. The input should fill, not the label.
4. To click a label on purpose, set **as** to `text`.

English: `set Email as textbox user@example.com`. `#email` in the target box still works as a CSS selector.

## Checks

`pnpm --filter @witnessai/schema typecheck`, `pnpm --filter web exec tsc --noEmit`, `pnpm --filter worker exec tsc --noEmit`

## Known gaps

- English does not yet infer kind from “the Email field”; use `as textbox` or the form.
- `any` + `click` still tries visible text last, so an unscoped click on Email can hit the label.
