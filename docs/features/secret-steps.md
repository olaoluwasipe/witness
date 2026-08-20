# Secret steps and encrypted logins

## What it does

Login passwords (and cookie / magic-url values) are encrypted in Postgres when `DATA_ENCRYPTION_KEY` is set. A **Secret** checkbox on set/choose steps does the same for that value. Members still see and edit secrets in the workbench; viewers get dots. The worker decrypts only while running. English dumps and traces replace secret values with `••••`.

Without the key, values stay plaintext (local default). Existing plaintext rows keep working after you add a key; new saves encrypt.

## Who uses it

Anyone storing real credentials or PII in a product Login or a fill step, especially on a shared VPS.

## How to try it

1. Set `DATA_ENCRYPTION_KEY` to 32-byte hex (`openssl rand -hex 32`) in the env both **web** and **worker** load. Restart both.
2. Save a product Login password. In Postgres the `loginRecipe` password should start with `enc.v1.`.
3. On a case, **set** a field, check **Secret**, save. English should show dots instead of the value. Run log fill actions should too.
4. Run the case. The worker still types the real value.

## Checks

`pnpm --filter @witnessai/schema typecheck`, `pnpm --filter web exec tsc --noEmit`, `pnpm --filter worker exec tsc --noEmit`

## Known gaps

- Pasted English is scrubbed only when the secret also appears as a step value (3+ characters). Videos still show typing.
- Playwright `storageState` in MinIO is not encrypted by this key.
- Losing `DATA_ENCRYPTION_KEY` makes sealed rows unreadable.
