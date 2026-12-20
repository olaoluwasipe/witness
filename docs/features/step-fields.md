# Step fields

## What it does

The What step row only shows fields that intent actually runs:

| Intent | Fields |
| --- | --- |
| navigate | route |
| click, hover, submit | kind (`as`) + target. `hover` rests the pointer on the target (menus that open on hover); write it as `hover Products`, `hover over Products`, or `point to Products` |
| set, choose | kind + target + value (file picker when kind is file) |
| wait | timeout (ms) **or** until visible (kind + target) |
| assert | **text on page**, **field equals**, or **element exists** |

Target placeholders follow the kind (`placeholder text`, `button name`, …). Unused boxes are cleared when you change intent, so a leftover `as` cannot silently do nothing.

**Assert → element exists** with kind `placeholder` waits until `getByPlaceholder` finds that hint. **Text on page** still uses visible text and ignores kind.

## Who uses it

Anyone authoring steps in the form, especially matching a field by placeholder or waiting for an element instead of a timeout.

## How to try it

1. Open a case. Add a step, set intent to **assert**.
2. Choose **element exists**, kind **placeholder**, target a unique substring of the hint (`Message Ask CRM` — skip a trailing `…` if the DOM uses `...`).
3. Run. The step should pass when that field is visible.
4. Switch intent to **navigate**: only **route** remains.

English: `assert Message Ask CRM as placeholder`.

## Checks

`pnpm --filter @witnessai/schema typecheck`, `pnpm --filter web exec tsc --noEmit`, `pnpm --filter worker exec tsc --noEmit`

## Known gaps

- **Text on page** still ignores kind; pick **element exists** to locate by placeholder, role, or CSS.
- Placeholder matching is a substring of the `placeholder` attribute. `…` (U+2026) is not `...`.
