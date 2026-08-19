# Named logins

## What it does

A product can store several named logins (owner, sales, tenant). Each has credentials and its own Playwright session. The case **Persona** field picks which session to use. **Use saved login** off skips the catalog so the case can sign in with its own steps.

Unknown persona names fail the run (`No login named "tenant" on this product`). Anonymous still skips unless you force Use saved login (then `default` or the only saved login is used).

Existing single-recipe products load as persona `default`.

## Who uses it

Anyone running the same case as more than one role (RBAC).

## How to try it

1. Open a product. **Login** → **Add**. Name the persona `owner`, fill credentials, save.
2. Add `sales` the same way.
3. On a case, set Persona to `owner` (combobox). Run. Header should show a session.
4. Duplicate or edit the case, set Persona to `sales`, run. A different session is used.
5. Set Persona to `tenant` with no matching login. The run fails with a clear error.

CSV: set the `persona` column to `owner` or `sales`. In the form, **Use saved login** off skips the catalog so the case can sign in with its own `set`/`submit` steps.

## Checks

`pnpm --filter @witnessai/schema typecheck`, `pnpm --filter web exec tsc --noEmit`, `pnpm --filter worker exec tsc --noEmit`

## Known gaps

- Blank field targets still try a built-in list (Email, Sign in, …).
- `cookie` and `magicUrl` recipes are typed but not implemented.
