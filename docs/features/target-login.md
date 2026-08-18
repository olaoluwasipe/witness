# Target login

## What it does

Lets you save UI login credentials on a product. The Playwright worker signs in once, stores `storageState` in MinIO, and reuses that session on later runs. A dead session falls back to credentials and refreshes the snapshot.

Optional username, password, and submit field targets (label, id, or CSS) override the default guesses such as Email / Sign in. Each case has **Use saved login**. Off skips the product session. Empty / anonymous personas still skip unless you check the box. **Clear login** in the Login popover removes credentials and the saved session.

## Who uses it

Anyone running cases against a real web app that requires sign-in.

## How to try it

1. Open a product workbench.
2. Use **Login** in the header: login URL, username, password. Optional field targets (Email, `#email`, Sign in, Login) pin the username, password, and submit controls. Optional success selector.
3. Save. Status should read **Credentials saved**.
4. On the case, check **Use saved login** (or set persona to something other than anonymous).
5. Run the case. After a successful login, status becomes **Session saved**.
6. **Clear login** wipes credentials and the stored session.

APIs never return the raw password.

## Checks

`pnpm --filter @witnessai/schema typecheck`, `pnpm --filter web exec tsc --noEmit`, `pnpm --filter worker exec tsc --noEmit`.

## Known gaps

- One login recipe per product; no multi-persona sessions.
- Blank field targets still try a built-in list (Email, Username, Sign in, Login, …).
- `cookie` and `magicUrl` recipes are typed but not implemented.
- No headed “record login” capture (worker is headless).
- Credentials live in Postgres JSON (local-dev, not a secret store).
