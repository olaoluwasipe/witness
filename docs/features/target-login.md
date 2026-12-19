# Target login

## What it does

Lets you save UI login credentials on a product. Prefer **named logins** (see `named-logins.md`): each persona has credentials and a Playwright `storageState`. A dead session falls back to credentials and refreshes the snapshot.

**Apps with a sign-in page per tenant.** When a saved session has expired and the app sends you to a tenant's own sign-in page (`acme.example.test/login` for a login URL of `example.test/login`), Witness signs in there. When opening a page sends you to a tenant's home instead (`example.test/crm/deals` → `acme.example.test/dashboard`), Witness opens the page you asked for on that tenant's host (`acme.example.test/crm/deals`). If the named sign-in button isn't on the page (tenants can word it their own way), the form's submit button is used.

Optional username, password, and submit field targets override guesses such as Email / Sign in. Each case has **Use saved login**. Off skips the product session. Empty / anonymous personas still skip unless you check the box. **Clear all** removes every persona and session.

## Who uses it

Anyone running cases against a real web app that requires sign-in.

## How to try it

1. Open a product workbench.
2. Use **Login**: add a persona, login URL, username, password. Optional field targets. Save.
3. On the case, set Persona to that name (or check **Use saved login**).
4. Run. Status becomes **Session saved** after a successful sign-in.

APIs never return the raw password. See `named-logins.md` for multiple roles.

## Checks

`pnpm --filter @witnessai/schema typecheck`, `pnpm --filter web exec tsc --noEmit`, `pnpm --filter worker exec tsc --noEmit`.

## Known gaps

- Blank field targets still try a built-in list (Email, Username, Sign in, Login, …).
- `cookie` and `magicUrl` recipes are typed but not implemented.
- No headed “record login” capture (worker is headless).
- Credentials live in Postgres JSON. Set `DATA_ENCRYPTION_KEY` to encrypt passwords at rest (see `secret-steps.md`).
