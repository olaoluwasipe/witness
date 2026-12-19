# API tokens

## What it does

Owners and admins create workspace tokens on Members. The plaintext `wit_…` value is shown once. CI and git hooks send `Authorization: Bearer <token>`. A token acts as a **member** (run and upsert cases) and is bound to that workspace. Clerk stays for people.

`DEV_AUTH_BYPASS=1` still lets local curl work without a token.

## Who uses it

Admins who need a pipeline or hook to call Witness APIs. Tokens cannot invite, manage members, or create more tokens.

## How to try it

1. Open **Members** (`/settings/members`).
2. Under **API tokens**, name one `CI` and create it. Copy the `wit_…` secret.
3. Call an API with `Authorization: Bearer wit_…`. Revoke from the same list; the prefix is what remains visible.

## Checks

`pnpm --filter web exec tsc --noEmit`

## Known gaps

A token can't delete a product, delete all of a product's cases, rename or change product settings, set Slack, manage schedules, or create tokens; those need a signed-in member, admin, or owner.

Tokens have no expiry or scoped permissions beyond member. Last-used is stored; there is no audit log of which routes a token called.
