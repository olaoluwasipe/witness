# Share links

## What it does

A member can share a finished run with someone who has no Witness account. The link opens a read-only page with the case title, result, what went wrong, the video, and every step with its screenshot. Console and network problems show as counts only. Links last 1, 7, or 30 days and can be revoked at any time.

Witness stores only a hash of each link's token, like API tokens, so the full link is shown once. Missing, expired, and revoked links all return the same 404 page, so a link reveals nothing after it stops working. The page sets `noindex` and `no-referrer`. Video and screenshot URLs are signed for 2 hours, and the page signs fresh ones on every load.

Suite runs can add links to their pull-request comment: `GET /api/suite-runs/{id}?format=markdown&share=7` creates a link for each failed and flaky run, adds a "watch" link, and embeds a screenshot through `/api/share/{token}/thumbnail`. That route redirects to a freshly signed URL, so the image keeps loading in old pull requests until the link expires. In CI, set `WITNESS_SHARE_DAYS` for `scripts/witness-suite.sh`. Add `&thumbnails=all` (`WITNESS_THUMBNAILS=all`) for a link and screenshot of every case, shown in a collapsed "Screens from every case" gallery, three to a row, up to 60. That makes one share link per case, so it's for private repositories.

## Who uses it

QA and engineers sending a failure to a developer, PM, support agent, or client; teams who want videos inside pull-request comments.

## How to try it

1. Run a case in the workbench and wait for it to finish.
2. Click **Share** in the run's tab bar, pick an expiry, and click **Create link**. The link is copied.
3. Open it in a private window. **Share** lists active links with view counts and a **Revoke** button.

API: `POST /api/runs/{id}/shares` `{ "days": 1 | 7 | 30 }` returns `{ url, expiresAt }`; `GET` lists active links; `DELETE /api/runs/{id}/shares/{shareId}` revokes. Members only. A run that has not finished returns `409`.

## Checks

`pnpm typecheck`, `pnpm test`. The API access check lists `/api/share/[token]/thumbnail` as public on purpose. Checked against a local Witness: page and thumbnail load with no session (also with Clerk on), and return 404 once revoked or expired; the workbench and run APIs still refuse without a session.

## Known gaps

- Videos show whatever was on screen, including typed values the trace masks. Share runs that typed real secrets with care.
- On a public repository, anyone who can read the pull request can open its shared runs until they expire; leave `WITNESS_SHARE_DAYS` unset there.
- No workspace-wide list of links; revoke from each run's **Share** menu. Deleting a run, case, or product removes its links.
