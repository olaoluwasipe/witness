# API tokens

## What it does

Owners and admins create workspace tokens on Members. The plaintext `wit_…` value is shown once. CI and git hooks send `Authorization: Bearer <token>`. A token acts as a **member** (run and upsert cases) and is bound to that workspace. Clerk stays for people.

- **Expiry** — a new token expires after 30 days, 90 days (the default), 1 year, or never. An expired token gets 401 "API token expired". Tokens made before expiry existed never expire.
- **No deletes** — a token can't call any `DELETE`: not a product, its cases, a single case, files, share links, or anything else. Deleting needs a signed-in person. It also can't rename or change product settings, set Slack, manage schedules, invite, manage members, or create tokens.
- **Activity** — Members shows when each token was last used, when it expires, and under **Recent changes** its last 10 write requests (method and path). Reads aren't logged, since CI polls; writes are kept for 90 days.

`DEV_AUTH_BYPASS=1` still lets local curl work without a token.

## Who uses it

Admins who need a pipeline or hook to call Witness APIs.

## How to try it

1. Open **Members** (`/settings/members`).
2. Under **API tokens**, name one `CI`, pick when it expires, and create it. Copy the `wit_…` secret.
3. Call an API with `Authorization: Bearer wit_…`, for example `POST /api/targets/:id/cases`. It shows under **Recent changes**. A `DELETE` answers 403.
4. Revoke from the same list; the prefix is what remains visible.

API: `POST /api/workspace/tokens` with `{ name, expiresInDays: 30 | 90 | 365 | null }`.

## Checks

With a token: reading a product and adding a case worked and the add was logged; deleting a case or a file answered 403, also when the request claimed to be a GET in a header, and the case was still there; a token past its expiry answered 401. Signed in, deleting the case still worked.

## Known gaps

- A token's permissions are fixed at member minus deletes; there are no per-token scopes.
- Refused requests (a delete, an expired token) aren't in the activity list.
