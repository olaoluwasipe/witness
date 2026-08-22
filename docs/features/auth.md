# Auth

## What it does

Clerk owns sign-up, sign-in, and the session. WitnessAI upserts a local `User` on the first authenticated request (no Clerk webhook in v1). `DEV_AUTH_BYPASS=1` skips Clerk and acts as owner of the existing Local workspace.

## Who uses it

Every tester. Viewers can still open products and runs; they cannot save credentials or start runs.

## How to try it

1. With `DEV_AUTH_BYPASS=1` (default in `.env.example`), open [http://localhost:3201](http://localhost:3201) — no sign-in.
2. To use Clerk, set `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` and `CLERK_SECRET_KEY`, set `DEV_AUTH_BYPASS=0`, and visit `/sign-in` or `/sign-up`.
3. The header User button signs out to `/sign-in`.

Public routes: Clerk pages, `/invite/*`, `/api/*` (each handler still calls `requireAccess`), and `/fixtures/*` (the worker loads the hello page from here). `Authorization: Bearer` binds the request to the token’s workspace.

## Checks

`pnpm --filter web exec tsc --noEmit`

## Known gaps

Clerk Organizations, SSO, and billing are out of scope. Identity is Clerk; tenancy is our Postgres (`Workspace` / `Membership`).
