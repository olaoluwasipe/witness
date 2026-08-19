# Case folders

## What it does

Cases can sit in a **folder** (`RBAC`, `UI responses`, `Files`). The explorer groups by folder (flat, not nested). **All personas**, **All severities**, and **All categories** can narrow the list. Search still matches title, English, and folder name.

Folder is on the case prompt (`when.folder`), same channel as CSV. Category stays triage (`scope`, `audit`); folder is how you group tests.

## Who uses it

Anyone with a product that has more than a handful of cases (RBAC vs UI vs uploads).

## How to try it

1. Open a case. When → **Folder** → type `RBAC` (combobox lists folders already on the product). Save.
2. The left list shows a **RBAC** header. Collapse it, or **Run** that folder. Ungrouped cases sit under **Ungrouped**.
3. Use **All personas**, **All severities**, and **All categories** to show only `owner`, `blocker`, or `tenant`.
4. CSV: add a `folder` column (`suite` / `group` also work). Sample import fills `RBAC`, `UI responses`, and `Files`.

## Checks

`pnpm --filter @witnessai/schema typecheck`, `pnpm --filter web exec tsc --noEmit`

## Known gaps

- Folders are not nested.
- Grouping and persona / severity / category filters are client-side on the loaded case list.
- There is no drag-and-drop; move a case by editing Folder and saving.
