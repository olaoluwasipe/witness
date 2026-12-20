# Changelog

All notable changes to WitnessAI are documented here.

## [Unreleased]

### Added

- **Deploying Witness** — one `Dockerfile` builds the web, worker (Chromium and its video encoder included), and migration images; `deploy/docker-compose.yml` runs them with Postgres, Redis, and MinIO on one machine. `GET /api/health` answers 200 when the database does (503 when not) for load balancers, and the worker writes a heartbeat file its container health check reads. [docs/deploy.md](docs/deploy.md) lists every setting.
- **Old run files cleaned up** — each product keeps run videos and screenshots for 7, 30 (default), or 90 days, a year, or forever (**Settings → Keep run videos**); the worker removes older ones hourly, never from a case's 5 newest runs. Results, steps, and history stay, and cleaned runs say their video was removed. `WITNESS_FILE_CLEANUP=off` turns it off (migration `20261222090000_run_file_cleanup`). [run-file-cleanup](docs/features/run-file-cleanup.md)
- **Edit guide sentences** — members can rewrite any step's sentence on a guide (**Edit**, with `**bold**`); it's saved on the case and used by later guides, the Markdown, and the HTML download, and **Reset to the original** undoes it (`PATCH /api/cases/:id/guide-text`; migration `20261222100000_case_guide_text`).
- **Download HTML with clips** — a guide downloads as one HTML file with each step's clip as an animated GIF in place of its screenshot.
- **Hover steps** — a new step, `hover Products` (also `hover over`, `point to`), rests the pointer on a menu that opens on hover without clicking it. The recorder's **Hover** mode records one; runs, Playwright exports, and guides ("Point to **Products**.") handle it, and the case editor offers it.
- **iframes** — steps find fields and buttons inside a page's iframes (embedded forms, editors, payment fields) when the page itself has none, in runs and in Playwright exports, and the recorder records clicks and typing inside them.

- **Clips and GIFs from runs** — under each step of a guide, **Play clip** plays that step's part of the run video and **Save GIF** saves it as an animated GIF; **Save run as GIF** does the whole run. GIFs are made in the browser by a small built-in encoder, and the video comes through `GET /api/runs/:id/video` (Range requests) so storage needs no CORS. Runs record each step's place in the video (`Step.clipStartMs` / `clipEndMs`; migration `20261221090000_step_clip_times`).
- **Run history** — an open case shows its last 30 runs as marks (passed, passed on retry, failed) with the pass rate; clicking one opens that run (`GET /api/cases/:id/runs`).
- **A screenshot of every case in PR comments** — `thumbnails=all` with `share` (`WITNESS_THUMBNAILS=all` in `scripts/witness-suite.sh`) adds a collapsed gallery with a linked screenshot of each case, not only failed and flaky ones.
- **Worker matching tests** — `pnpm test` now drives Chromium against small local pages to check which element Witness picks (whole names, nearest match, main content over overlays), clicks that navigate, URL and text checks, and "wait for"; CI installs Chromium for them.
- **Highlights in guides** — each guide screenshot marks the field or button the step used with an orange box, in the page, the print, and the downloaded HTML. Runs record where each step's target was (`Step.box`; migration `20261220100000_step_target_box`); older runs show no box.
- **Typing in filterable dropdowns** — the recorder records typing into an `<input role="combobox">` (react-select and similar) before the option you click.
- **Token expiry and activity** — new API tokens expire after 30 days, 90 days (default), 1 year, or never; expired tokens get 401. Members shows each token's last use, expiry, and its last 10 write requests (`ApiToken.expiresAt`, `ApiTokenEvent`; migration `20261220090000_api_token_expiry_events`).
- **Viewports in Playwright exports** — exported files run at the product's default viewport, with cases set to another viewport (a size or a device such as iPhone 13) grouped under `test.describe("On …")`.
- **Record file uploads** — a click that opens a file picker in the recorder lists the product's test files; picking one records an upload step, named after the file input or, when the input is hidden, the button that opens it.
- **Signed-in cases in Playwright exports** — cases that use a saved login export inside `test.describe("Signed in as …")`, signing in once per worker the way Witness does, with the username and password read from `WITNESS_<LOGIN>_USERNAME` / `_PASSWORD` (stored sessions from `WITNESS_<LOGIN>_STORAGE_STATE`). Uploads export too, from `./files`.
- **Re-record from a step** — when a case breaks because the page changed, **Re-record from this step** under the failing step in **Errors** (or **Re-record** in the header) replays the steps before it in the recorder, then hands you the browser to record the rest. **Save changes** replaces that step and those after it and rewrites the English; **After the last step** adds to the end. A kept step that fails on replay hands over at that step with the reason.
- **Case guides** — **Guide** on a passed run opens it as a how-to: one plain sentence and the step's screenshot per step, secrets never shown. Print or save as PDF, download one self-contained HTML file, or copy as Markdown (`GET /api/runs/:id/guide?format=md|html`).
- **Playwright export** — **Export** downloads the open case as a `.spec.ts`; **Actions → Export to Playwright** downloads every case in the product as one file. Locators fall back the way Witness's do, branches and guards become `if` blocks, expects become `expect` calls, and secrets are read from `WITNESS_*` environment variables instead of being written into the file (`GET /api/cases/:id/playwright`, `GET /api/targets/:id/playwright`).
- **Record a case by clicking** — **Actions → Record by clicking** streams a worker browser into the workbench; clicks, typing, dropdowns, Enter, and **Check text** become steps named the way a person would (checked against the page), and **Save case** saves them as a normal case. Recordings have their own worker queue (`WITNESS_RECORD_CONCURRENCY`).
- **First-run setup** — a new product shows a setup guide (site, optional login, first case, first run) until a case has run.
- **Scheduled checks** — run a product's cases (or one folder) every 5 minutes to once a day, optionally against another base URL such as production. Results show in **Schedules** in the header; Slack posts when a check starts failing and when it recovers. Migration `20261219210000_schedules`.
- **Slack alerts** — a product can post CI suite results to Slack (admins set an incoming webhook under **Slack**; encrypted at rest; `hooks.slack.com` only). Failures post with the failing step, a 7-day watch link, and a screenshot; a pass posts when it fixes a failure (or always, if chosen). Workbench runs never post. Migration `20261219200000_slack_alerts`.
- **Locator suggestions** — a step that cannot find its target suggests the closest visible controls ("Did you mean "Sign in"?"); in **Errors**, **Use** points the case step at one and **Run again** reruns it. Migration `20261219190000_step_suggestions`.
- **Batches survive a refresh** — workbench batches are server-side suite runs, so reloading the page resumes the progress, the running case, and **Stop**. Migration `20261219180000_suite_run_source`.
- **Server-side case list** — the explorer pages cases from `GET /api/targets/:id/cases` with search and filters on the server, folder counts up front, 100 rows per open folder with **Show more**, and batch case selection on the server. Opening a product no longer downloads every case's prompt and English (MultiCRM: about 84 KB instead of about 190 KB with all folders open; less with folders collapsed). Filter columns on `Case` are kept in step by a database trigger (migration `20261219170000_case_filter_columns`, run `pnpm db:migrate`).
- **Share links** — members can share a finished run with a read-only link (1, 7, or 30 days, revocable, view counts) from **Share** in the workbench or `POST /api/runs/:id/shares`. The `/share/:token` page shows the result, problem, video, and steps with screenshots, without sign-in. Only token hashes are stored; missing, expired, and revoked links all 404. Suite-run PR summaries can add a watch link and a long-lived screenshot per failed or flaky case (`share=7`, `WITNESS_SHARE_DAYS`).
- **Suite retries and flaky cases** — a suite run retries a failed or errored case once by default (`retries` 0–2) as a new linked run with its own video. The suite result uses each case's last attempt; cases that passed only on retry are listed under `flaky`, and each case lists its `attempts`. The explorer shows a case's recent pass rate on its status dot, a **flaky** tag, and "retry n" on retried runs.
- **Pull-request comments** — `GET /api/suite-runs/:id?format=markdown` returns a summary for a PR comment (failures with their step, flaky cases, every case with attempts, link to Witness). `scripts/witness-suite.sh` posts a CSV suite from CI, waits, writes the summary, and exits non-zero on failure; [pr-comments](docs/features/pr-comments.md) has a GitHub Actions job that keeps one updated comment per pull request.
- **Delete a product** — admins and owners can delete a product from **Actions → Delete product…** in the workbench (type its name to confirm) or `DELETE /api/targets/:id`. It removes the cases, runs (cancelling live ones), suite runs, videos and screenshots, saved logins, and uploaded files.
- **Parser tests and CI** — Vitest covers the English, CSV, guard, compile, and secret helpers in `packages/schema` (`pnpm test`). GitHub Actions runs a frozen install, `pnpm typecheck` (schema, web, worker), and `pnpm test` on pushes to `main` and on pull requests.
- **API access check** — `pnpm test` fails when an exported handler under `app/api` calls none of the `require*()` access helpers, unless `apps/web/scripts/check-api-auth.mjs` lists it as public with a reason (today only the invite preview). The middleware leaves `/api` to the handlers, so a forgotten check would otherwise be open to anyone.

### Changed

- **Enter picks in dropdowns you type into** — in the recorder, typing to filter, arrowing to an option, and pressing Enter records `choose <option>` (it used to ask for a click), and a pick replaces the typed filter text. Choosing in such a dropdown types the option's text when it isn't listed until you type, in runs and Playwright exports.
- **Sign-in on a production server** — `DEV_AUTH_BYPASS` is ignored under `next start` unless `WITNESS_ALLOW_AUTH_BYPASS=1` is set too, and a production server without Clerk keys refuses requests with "Sign-in isn't set up" instead of letting everyone in as the Local owner. Local development is unchanged.
- **Smaller worker and workbench files** — the run engine is split into run steps, checks, run settings, and view helpers next to `spec-run.ts`, and the workbench's header, filters, and case tree are their own components. No change in behaviour.

- **One header menu open at a time** — opening Login, Schedules, Settings, Share, or Actions closes whichever was open; inside Settings, opening one panel closes the other. Long text in the header's dropdowns wraps instead of running past the box.
- **Saved logins on multi-tenant apps** — an expired session that lands on a tenant's own sign-in page (`acme.example.test/login`) signs in there instead of failing at the first step, and opening a page that the app answers with a tenant's home (`acme.example.test/dashboard`) opens the page asked for on that tenant's host. A sign-in button that's worded differently on a tenant's page falls back to the form's submit button.
- **Removed the unused `tour.v1` prompt** and its `Tour` schema; guides from runs replace them.
- **Count checks count visible elements only** — an element-count expect or guard no longer counts hidden elements, so "0 Delete buttons" passes when the button is only hidden. A case that relied on counting hidden elements now sees fewer.
- **File steps can target a button** — when no labelled file input matches, a file step clicks the element with that name and gives the file to the picker it opens.
- **Settings menu** — Base URL, Slack, Files, Cursor, and Viewport moved from the header into one **Settings** menu; Login and Schedules stay in the bar, so the header no longer overlaps on narrower screens.
- **API tokens can't delete anything** — any `DELETE` with a token answers 403 (products, cases, a single case, files, share links…); deleting needs a signed-in person.
- **CI on Node 24 actions** — `actions/checkout@v7`, `pnpm/action-setup@v6`, and `actions/setup-node@v7` (Node 22 for the build), replacing the Node 20 action versions GitHub is retiring.
- `GET` and `PATCH /api/targets/:id` no longer include the product's cases; use `GET /api/targets/:id/cases` and `GET /api/cases/:id`.
- **Workbench split into modules** — the 3,300-line `components/workbench.tsx` is now `components/workbench/`: explorer, case pane, run view, product settings, helpers, and hooks for product data, filters, and run polling. Behaviour is unchanged.
- **Folder order is shared** — dragging folders in the explorer saves the order on the product (`Target.folderOrder`, `PATCH /api/targets/:id` with `folderOrder`), so everyone on the product sees the same order. An order a browser kept locally moves onto the product the first time someone who can edit opens it, if the product has none yet.
- **Statuses, roles, and artifact kinds are database enums** — `Run.status` and `SuiteRun.status` (`RunStatus`), `Case.status` (`CaseStatus`), `Membership.role` and `Invitation.role` (`Role`), and `Artifact.kind` (`ArtifactKind`) were free text, so a typo such as `"canceled"` was stored silently and the reaper and roll-up never treated it as finished. The migration converts each column in place and aborts without changes if any row holds an unknown value. `apps/web/lib/db-enums.ts` fails `pnpm typecheck` if the app's lists drift from the enums.
- **Language model calls time out** — after `AI_TIMEOUT_MS` (default 30 s). A timeout, network error, 429, or 5xx (including HTML gateway pages) answers 503 "try again" instead of hanging a paste or CI suite run, or failing with a JSON syntax error.
- **Saved-login locks renew** — a run holds its login with a 60 s lock renewed every 20 s, so a crashed worker frees that login within a minute instead of 20.
- **README** — describes the current product (workbench, suite runs, paste a case, `AI_*` settings) instead of the week-1 hello run.
- **Live browser stream** — the workbench streams frames over one Server-Sent Events connection (`/api/runs/:id/frames`) instead of fetching a JPEG every 120 ms, each with its own access check.
- **Explorer refresh** — starting or finishing a run refreshes only that case's runs (`/api/targets/:id/case-runs`, about 0.6 KB) instead of reloading every case (289 KB on a 137-case product). The product load no longer sends each case's compiled spec (289 KB → 190 KB).
- **Busy saved login** — a run whose login is in use by another run stays `queued` and is retried every 1.5 s, instead of holding a worker slot while it waits; other cases run in that slot.

- **Fast CI runs** — suite runs skip the slow motion, per-step hold, smooth scroll, and painted cursor that make workbench videos watchable; `WITNESS_RUN_PACE=watch|fast` forces one pace. Ten 5-step Hello cases went from 99.5 s to 5.9 s.
- **Reused Chromium** — the worker keeps Chromium open between runs (one fresh browser context per run, recycled every 100 runs). A warm workbench Hello run went from 7.4 s to 6.4 s.
- **Bulk enqueue** — Run all and suite runs create their runs in one insert and enqueue them in one Redis call on a shared connection, instead of a new connection per case.
- **Run storage** — new runs keep `trace.json` only in S3, not also in `Run.trace`; indexes on runs by case, product, and status, and cases by workspace.

- **Step fields** — each What step only shows the inputs that intent uses. Assert is **text on page**, **field equals**, or **element exists** (so `placeholder` locates with `getByPlaceholder`). Wait is **timeout** or **until visible**.

- **Test cases header** — Add case, Upload CSV, Sample, and Delete all sit in an **Actions** menu instead of a row of links.

- **Local ports** — the control plane is `3201`; MinIO is `9031` (API) and `9032` (console) so they clash less with other local software.
- **Target kind** — **as** is a searchable combobox (inputs, headings, landmarks, parent/child relatives), not a short dropdown.
- **Run errors** — failures live only in the Errors drawer, not above the browser frame.
- **Run log** — If checks show as `if` with yes/no; skipped navigates use the route you set; sidebar verbs match the form (`navigate`, `set`, `choose`).

### Removed

- `Run.trace` column. Runs keep `trace.json` in S3 only; every older inline copy (204 locally) was checked identical to its S3 object before the drop.
- `POST /api/runs/hello` (made a run with no case, which the worker could not run; nothing called it), `GET /api/runs/:id/frame` (replaced by the frame stream), and the worker's unused `hello-run.ts`. `/runs/hello` still redirects.

### Fixed

- **Confirm boxes** — a click that opens a browser confirm box ("Move 1 selected deals to the recycle bin?") now answers it OK, as the person clicking would; Playwright cancelled it, so Delete quietly did nothing. Applies to runs, the recorder, and Playwright exports.
- **Count checks on text starting with a dot** — `count 0 .000000Z` is text again, not an invalid CSS selector (a class or id can't start with a digit), in runs and exports.
- **Recorder steps shown twice** — when the server was slow to answer, the recorder could list the same step two or three times; each event is now applied once.
- **Playwright exports pick elements like Witness** — a `pick()` helper takes visible matches, whole names first, then the one nearest the last element used (main content on a fresh page); clicks wait for the page they open; fields skip links with the same label; text checks accept any visible copy. Five cases that failed in the old export pass.
- **Matching after a click opens a new page** — Witness forgot the element it last used when the page changed, instead of failing to score matches and taking the first (an overlay's "Edit" button over the page's own).
- **Text checks see dropdown values** — "Individual" counts as shown when a visible dropdown has it chosen, in runs and exports.
- **Recorder picture after picking an option** — the live stream sends the page's last frame even when it comes right after another, so the recorder no longer shows the open dropdown after the pick.

- **Clicks that navigate wait for the new page** — when a click starts a navigation (a page load or an in-app route change), the run waits for it before the next step, so "click Elizabeth Oriade" then "click Edit" no longer finds an Edit button on the list it's leaving.
- **URL checks wait for navigation** — "url contains /x" read the address once, so a click that navigates a moment later failed the check; it now waits up to 5 seconds (guards keep their short timeout).
- **Text checks find any visible copy** — "Sees X" waited on the first element with that text, so a hidden copy earlier in the page (a mobile layout, a template) failed it even when X was on screen.
- **"wait for X" waits for X** — the English parser kept "for" in the target ("wait for Saved" looked for "for Saved"). Parsing drops it now, and runs drop it from cases saved before the fix.
- **Whole-name matches win, then the nearest one** — a step's target is matched on its whole name before any partial match, so "Search" clicks a button named Search rather than a "Search menu…" box. When several elements match equally, Witness picks the one nearest the element the previous step used, so "click Search" after filling a search field clicks that form's button, not the one in the top bar. On a page where nothing has been used yet, matches in the page's main content (`<main>`) come before headers, sidebars, and overlays such as a dev-tool widget's "Edit" button. Guide highlights showed the wrong element being clicked. Playwright exports pick the same way.
- **Filling a field no longer picks a link with a similar label** — a label also matches `aria-label`, so `set Contact …` could resolve to a sidebar link labelled "Contacts" and fail with "Element is not an <input>". When filling, a label only matches fields.
- The recorder treated dropdowns drawn by the page (`role="combobox"` and similar) like a native select: it showed an empty option list and never opened the menu. They now open in the page, and the option clicked records a `choose` step.
- The workbench header no longer wraps or overlaps on narrower windows: product settings sit in one **Settings** menu, and the breadcrumb shortens first.
- The setup guide on a new product counted a case as "not run" until a run passed, so a product whose first run failed stayed on the guide instead of opening the case. It now steps aside once any case has run.
- The closed **Errors** drawer could show at the edge of the run pane without taking clicks; the run pane now clips it.
- **English round trip** — English generated from a case writes When as labeled lines (Persona, Timing, Fixture, Severity, Category, Folder, Viewport, Saved login) and the parser reads them, so **Turn into steps** on generated English no longer turns severity, category, and folder into fixtures or drops Use saved login. `pnpm --filter worker rewrite-english --apply` rewrites generated English on existing cases (backup first; pasted English untouched).
- **Otherwise steps** — a step after an inline `Otherwise …` no longer fails the case with "uses Otherwise but no previous If step" (pasted English and CSV).
- **Quoted expects** — `Reads "Saved" and "Done"` expects both phrases instead of the text ` and `.
- **Private artifacts** — run screenshots, videos, and traces are no longer publicly readable. The MinIO bucket is private and the run API returns signed URLs that stay the same for an hour (so the video does not reload on each poll) and are valid for at least an hour.
- **Auth cost per request** — requests no longer call Clerk's user API or rewrite the user row each time; the stored profile refreshes once a day. API tokens record `lastUsedAt` at most every 5 minutes.
- **Stuck runs** — a run left `running` by a crashed worker, or `queued` with its job gone from Redis, becomes `error` with a note to run it again (worker sweep every minute, after a 2-minute grace). A redelivered job closes out its run instead of leaving it running. Run results (steps, artifacts, status) save in one transaction.

- **Run poll** — a failed live-run GET retries and shows **Reconnecting to run…** instead of treating one blip as **Could not load run**; the payload omits `trace` / `specSnapshot`.

- **API tokens** — creating a token no longer 404s (`POST` and `DELETE` share `/api/workspace/tokens`; Clerk no longer `protect()`s `/api`).
- **Invite route** — `hashInviteToken` is no longer a Route export, so `next build` succeeds.
- **Run status** — the workbench picks up passed/failed/cancelled without a refresh.
- **Sample cases** — Sample skips titles already on the product instead of cloning the whole list.
- **Conditional steps** — If/Otherwise can wrap across lines and include spaces; the guard field accepts returns (collapsed to a single phrase when matching).

### Added

- **Product base URL** — owners and admins can change a product origin from the workbench; cases keep their routes.

- **Viewport devices** — a product Viewport list (iPhone, iPad, Z Fold 6, custom sizes) sets the Chrome size for runs; a case can pick a saved slug or use the product default.
- **Explorer run dots** — each case in the test list shows last-run status without expanding: hollow grey never run, blue queued, pulsing blue running, green passed, red failed, grey cancelled.
- **Placeholder kind** — steps can set **as** to `placeholder` to match a field by its placeholder text.
- **Delete cases** — Delete (one case) and Delete all remove cases, their runs, and videos; Login and Files stay.
- **Suite-run CSV** — `POST /api/targets/:id/suite-runs` accepts a CSV (file, `text/csv`, or JSON `{ csv }`); rows upsert by `externalId` and always enqueue new runs.
- **Suite runs** — `POST /api/targets/:id/suite-runs` upserts cases by `externalId` and always enqueues new runs; poll `GET /api/suite-runs/:id` for compact pass/fail and error details.
- **API tokens** — owners and admins create `wit_…` tokens on Members for CI and git hooks; a token acts as a member.
- **Worker concurrency** — `WITNESS_WORKER_CONCURRENCY` (and extra worker processes) run jobs in parallel; the same persona on one product still serializes.
- **Encrypted secrets** — Login passwords and secret set/choose values use AES-GCM when `DATA_ENCRYPTION_KEY` is set; the run log and English hide those values.
- **Auth** — Clerk sign-up/sign-in with `DEV_AUTH_BYPASS` for local; APIs require a workspace membership.
- **Workspaces** — switch or create a workspace on the products home; first signup claims Local.
- **Invites** — owners and admins email (or copy) an accept link; roles are viewer, member, admin, and owner.
- **Folder drag-and-drop** — drag a case onto a folder or Ungrouped; drag a folder header to reorder groups.
- **Explorer filters** — persona, severity, and category sit behind Filters next to search; severity is color-coded on each row and on the case form.
- **Batch runs** — Run all, Run visible, Run untested, or Run on a folder; progress in the header; Stop clears the rest of the queue.
- **Case folders** — group cases under folder headers (`RBAC`, `UI responses`) and filter the explorer by persona.
- **Copy run errors** — Copy all in the Errors drawer, or Copy on a single flow, console, or network row.
- **Assumed fixtures** — fixture labels on When show on the run as `Assumed: …` so a failure is diagnosable.
- **Test files** — product Files library; a set step with kind file uploads that file into the page input.
- **Case expects** — url, HTTP status, and element count asserts (and the same checks on if/unless/If); the form lists expects instead of a text-only box.

- **Login field targets** — optional username, password, and submit selectors on product Login so Sign in vs Login vs `#email` hit the right controls.
- **Stop a run** — Stop in the header cancels a queued or running case.
- **Clear login** — the Login popover can wipe saved credentials and the stored session.
- **Use saved login** — a per-case checkbox skips the product session without clearing credentials.
- **Target kind** — each step can target a textbox, button, link, checkbox, select, or text so a label like Email does not steal `id="email"`.
- **Show cursor** — optional product toggle next to Login paints a pointer in the live browser and the run video.
- **Duplicate case** — a copy icon on each explorer row creates a `(copy)` you can edit; runs are not copied.
- **Case explorer** — search cases by title or English; runs stay collapsed until you expand a case.
- **Run errors** — a slide-out on the selected run lists flow failures, page console errors, and HTTP 4xx/5xx.
- **If / Yes / No blocks** — a flowchart section runs one arm of nested steps when text is on the page; per-step `if` / `unless` guards stay.
- **Conditional steps** — `if` / `unless` guards skip a step when text is missing (or present). Otherwise is the opposite guard on the next step.
- **Target login** — save credentials on a product; the worker reuses Playwright `storageState` on later runs.
- **Paste a case** — English becomes a reviewed What/When/Where prompt; structured fixture prose parses offline, free-form uses `parse.v1`.
- **Ship-as-you-go** — Cursor rule and skill commit each tested slice, update this changelog, and write `docs/features` notes. Checks are package typecheck (`schema`, `web`, `worker`), not PHP/Pest.
