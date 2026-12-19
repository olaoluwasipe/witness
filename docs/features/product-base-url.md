# Product base URL

## What it does

Owners and admins can change the product origin from the workbench (**Settings → Base URL** in the header). Cases keep their routes (`/login`, `/crm/…`); the worker opens `baseUrl + route`. The header shows the current URL for everyone. Saved login sessions are not rewritten.

## Who uses it

Admins moving a suite from staging to production (or the other way). Members can see the URL but cannot edit it.

## How to try it

1. Open a product as owner or admin.
2. Click **Base URL**, set `https://…`, Save.
3. Reload: the header and home list show the new origin.
4. Run a case. If Login used a full URL on the old host, clear or edit Login.

`PATCH /api/targets/:id` with `{ "baseUrl": "https://…" }` does the same (admin/owner).

## Checks

`pnpm --filter web exec tsc --noEmit`

## Known gaps

- No per-run override in the UI (CI still has suite-run `?baseUrl=`).
- Changing origin does not clear `storageState`; do that in Login if sessions break.
