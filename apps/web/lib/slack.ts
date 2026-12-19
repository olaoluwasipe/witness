import { isSlackWebhookUrl } from "@witnessai/schema";
import { openString, sealString } from "@witnessai/schema/at-rest";

/** Development only: lets a local test server stand in for Slack. */
export function slackAllowLocal() {
  return process.env.NODE_ENV !== "production" && process.env.WITNESS_SLACK_ALLOW_LOCAL === "1";
}

export function checkSlackWebhook(url: string) {
  return isSlackWebhookUrl(url, { allowLocal: slackAllowLocal() });
}

export function sealSlackWebhook(url: string) {
  return sealString(url, "slack-webhook");
}

export function openSlackWebhook(stored: string) {
  return openString(stored, "slack-webhook");
}

/** POST a message; resolves with Slack's status, never throws. */
export async function postToSlack(url: string, message: unknown) {
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(message),
      signal: AbortSignal.timeout(10_000),
      redirect: "error",
    });
    const body = await response.text().catch(() => "");
    return { ok: response.ok, status: response.status, body: body.slice(0, 200) };
  } catch (error) {
    return { ok: false, status: 0, body: error instanceof Error ? error.message : "Could not reach Slack" };
  }
}
