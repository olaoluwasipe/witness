# Slack alerts

## What it does

A product can post its CI suite results to a Slack channel through an incoming webhook. A failed suite posts the failure count, each failing case with its failing step and reason (including any "Did you mean…"), a **watch** link to a read-only share of the run (7 days), and a screenshot of the first failure. Flaky cases (passed on retry) are listed too. By default a passing suite posts only when the previous CI result on that product failed ("all cases pass again"); choose **Every result** to post every pass as well.

Only suite runs started through the API post (`POST /api/targets/:id/suite-runs`, `scripts/witness-suite.sh`). Workbench runs and batches never post, and a stopped suite does not post. Each result posts at most once (`SuiteRun.notifiedAt`); results that finished before this feature never post.

The webhook URL is encrypted at rest with `DATA_ENCRYPTION_KEY` and never returned by the API. Only `https://hooks.slack.com/services/…` is accepted, so a webhook cannot point Witness at an internal address.

## Who uses it

Teams running Witness in CI who want failures in the channel where they already talk about releases.

## How to try it

1. In Slack, create an incoming webhook for a channel (Slack app → Incoming Webhooks).
2. Open a product as an admin, open **Settings → Slack**, paste the URL, pick what to send, and **Save**. **Send test** posts a sample message.
3. Run a suite with a failing case (`scripts/witness-suite.sh cases.csv`). The channel gets the failure with a watch link.
4. Fix it and run again: the channel gets "all cases pass again". The next pass posts nothing (unless **Every result**).

API (admins): `PATCH /api/targets/:id` with `{ "slackWebhook": "https://hooks.slack.com/services/…", "slackNotify": "failures" | "all" }`; `"slackWebhook": null` turns alerts off. `POST /api/targets/:id/slack-test` sends a sample. The product response includes `slack: { configured, notify }` for admins.

For local testing only, `WITNESS_SLACK_ALLOW_LOCAL=1` (ignored in production) also accepts an `http://localhost` webhook.

## Checks

`pnpm test` covers the message (links, screenshot, caps, escaping, wording) and the URL check. Checked against a local receiver: a failing suite posted once with a working watch link and screenshot, the next pass posted "pass again", the pass after that posted nothing, a failing workbench batch posted nothing, and a non-Slack URL was refused.

## Known gaps

- The screenshot and watch links load only if `WEB_URL` is reachable from Slack (and from whoever clicks).
- Anyone in the channel can open the shared runs for 7 days.
- One channel per product; no per-folder routing, mentions, or threads.
