# Scheduled checks

## What it does

A schedule runs a product's cases on a timer (every 5 minutes up to once a day in the panel; 5 minutes to 7 days through the API), optionally only one folder and optionally against another origin such as production. Each check is a suite run (`source: "schedule"`) with retries, flaky tracking, videos, and share links, like a CI suite.

With Slack alerts on, a schedule posts when a check **starts** failing and when it **recovers** ("the case passes again"), not on every failing check, so a five-minute schedule doesn't flood the channel during an outage. With **Every result**, every check posts.

The worker looks for due schedules every 15 seconds. A slot is claimed atomically (several workers start it once), and a check whose previous one is still running is skipped rather than piling up. A schedule runs at most the first 100 matching cases.

## Who uses it

Teams who want proof, with video, that the important paths in production still work, between releases as well as at them.

## How to try it

1. Open a product. **Schedules** in the header shows a dot: green when every active schedule's last check passed, red when one failed, blue while waiting for a first result.
2. As an admin, **+ Add schedule**: name, interval, folder (or all cases), and a base URL (empty uses the product's).
3. The first check starts within about 15 seconds. **Run now** starts another; **Pause** and **Resume** stop and restart it; **Remove** deletes the schedule (past results stay).
4. Each schedule shows its last ten results as bars, newest on the right.

API: `GET /api/targets/:id/schedules` (members), `POST /api/targets/:id/schedules` with `{ name, intervalMinutes, folder?, baseUrl?, retries? }` (admins), `PATCH /api/schedules/:id` with any of those plus `enabled` or `runNow: true`, and `DELETE /api/schedules/:id` (admins). Deleting a product deletes its schedules.

## Checks

Checked against local pages: an empty product was skipped; a folder schedule ran only that folder against the override URL; with the "production" page stopped, three failing checks posted one Slack alert and recovery posted one "passes again"; passing checks posted nothing; pause and add worked in the panel; deleting the product removed its schedules.

## Known gaps

- Intervals, not cron times ("every day", not "every day at 09:00"); the clock starts when the schedule is created or resumed.
- Checks run as the schedule's creator for saved logins; a login that needs a fresh one-time code will fail.
- No per-schedule Slack channel; alerts use the product's webhook.
