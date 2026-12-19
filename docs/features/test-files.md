# Test files

## What it does

A product can store files used by cases (invoices, CSVs, photos). A **set** step with kind **file** uploads that file into an `<input type="file">` instead of typing the name. The target is the file input's label; when the input is hidden behind a button (an "Attach receipt" button that opens the file picker), the target can be the button's name, and the run clicks it and gives the picker the file.

Missing files fail the run (`No test file "invoice.pdf" on this product`). One file per step.

## Who uses it

Anyone whose flow includes attaching a document.

## How to try it

1. Open a product. **Settings → Files** → **Upload**. Pick `invoice.pdf` (or any small file).
2. On a case, add a step: intent **set**, kind **file**, target the file input label, value the file name (combobox). Nested **Yes** / **No** steps use the same combobox.
3. Save and run. The worker downloads the file from the product library and uses Playwright `setInputFiles`.
4. Delete the file in **Files** and run again. The run fails with a missing-file error.

CSV: `set Invoice as file = invoice.pdf` (upload `invoice.pdf` in **Files** first). Nested Yes/No steps use the same file name combobox in the form.

## Checks

`pnpm --filter web exec tsc --noEmit`, `pnpm --filter worker exec tsc --noEmit`

## Known gaps

- v1 is one file per step (no multi-select).
- Names are sanitized (`invoice 1.pdf` → `invoice-1.pdf`). Prefer simple names.
