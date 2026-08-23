# Target kind

## What it does

Each step can say **what kind of element** the target is so a label like Email does not steal the match from `id="email"`. The **as** field is a searchable combobox grouped into Common, Form, Text, Structure, and Relative.

`set` still defaults to textbox, `choose` to select, `submit` to button. Locators then use label, placeholder, role, id, and name — not visible text — unless you pick `text` or `placeholder`. **placeholder** matches `getByPlaceholder` only (fields whose hint text is Search, Email, …).

Relative kinds:

- **parent** — find the named target, then use its parent node
- **child** (alias `children`) — find the named target, then use its first element child

## Who uses it

Anyone whose page has a label and a field that share similar words (Email / `#email`), or who needs a heading, input, select, or a parent/child of a known node.

## How to try it

1. Open a case with a `set` on an email field.
2. Leave **as** on `any` (set still treats it as a textbox) or type `input` / `textbox` in the combobox.
3. Target `Email` or `email`. Run. The input should fill, not the label.
4. To click a label on purpose, set **as** to `text` or `label`.
5. Type `h1` to click a heading, or `parent` / `child` after targeting a known node.
6. To fill a field by its hint text, set **as** to `placeholder` and put that text in **target**.
7. To check that field is on the page, use **assert** → **element exists**, same kind and target (not **text on page**).

English: `set Email as input user@example.com`, `set Search as placeholder q`, `assert Search as placeholder`, `click Welcome as h1`, `click Card as parent`. `#email` in the target box still works as a CSS selector.

## Checks

`pnpm --filter @witnessai/schema typecheck`, `pnpm --filter web exec tsc --noEmit`, `pnpm --filter worker exec tsc --noEmit`

## Known gaps

- English does not yet infer kind from “the Email field”; use `as input` or the form.
- `any` + `click` still tries visible text last, so an unscoped click on Email can hit the label.
- Relative kinds are not combined with another kind in one step (`as input` plus parent); pick parent/child after matching the name, or use a CSS selector.
- Assert **text on page** does not use `as`; use **element exists** for placeholder/role locators.
