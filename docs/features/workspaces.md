# Workspaces and invites

## What it does

Products, cases, and runs belong to a workspace. Membership roles are `viewer`, `member`, `admin`, and `owner`. The first real signup that finds the Local workspace with no members claims it; later signups get `{name}'s workspace`. Switch with the products-home dropdown, cookie `witnessai.workspaceId`, or `/?workspace=<id>`.

Owners and admins invite by email (`admin` / `member` / `viewer`). The accept link is `{WEB_URL}/invite/[token]` (7 days). Mail uses `MAIL_DRIVER=resend` or `smtp`; otherwise the API returns the URL so it can be copied.

## Who uses it

- **viewer** — read products, cases, runs, and video. No Login secret (`loginRecipe` is omitted). No Files write, Run, Save, or CSV.
- **member** — run/stop/batch, edit cases, CSV, files, named logins.
- **admin** — plus create products, invite, API tokens, change roles (cannot grant owner).
- **owner** — plus delete workspace, transfer/demote. The last owner cannot leave or be demoted.

## How to try it

1. Open [http://localhost:3201](http://localhost:3201). Create a workspace from Start, or switch the Workspace select.
2. Open **Members** (`/settings/members`). Invite an email. If mail is not configured, copy the accept URL from the green notice.
3. Sign in as that email and open the invite link.

## Checks

`pnpm --filter web exec tsc --noEmit`

## Known gaps

Product-level ACLs, nested workspaces, and Clerk Organizations are out of scope. The worker is unchanged; enqueue is gated at the API.
