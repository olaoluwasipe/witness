/**
 * Slack incoming-webhook messages for CI suite results, and the webhook URL check.
 * Pure: the worker loads the suite and sends; this decides what it says.
 */

export type SlackSuiteInput = {
  status: string;
  productName: string;
  productUrl: string;
  total: number;
  passed: number;
  /** "fixed": passed after the previous CI result failed. */
  fixed?: boolean;
  failures: Array<{ title: string; externalId: string | null; step: string | null; reason: string; shareUrl?: string }>;
  flaky: Array<{ title: string; externalId: string | null; attempts: number; shareUrl?: string }>;
  /** A screenshot of the first failure that stays loadable (share thumbnail). */
  imageUrl?: string;
};

const MAX_LISTED = 5;

/** Slack mrkdwn needs &, <, > escaped; other text is literal. */
export function slackEscape(text: string) {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function clip(text: string, max: number) {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

function caseLabel(item: { title: string; externalId: string | null }) {
  return `*${slackEscape(clip(item.title, 80))}*${item.externalId ? ` \`${slackEscape(item.externalId)}\`` : ""}`;
}

/** Drop the locator attempts list from "Could not find" errors; keep any "Did you mean…". */
export function slackReason(reason: string) {
  return reason.replace(/\s*Tried [^]*?\.(?=\s*Did you mean|\s*$)/, "").trim();
}

function watch(url?: string) {
  return url ? ` · <${url}|watch>` : "";
}

export function slackSuiteMessage(input: SlackSuiteInput) {
  const failed = input.failures.length;
  const product = slackEscape(input.productName);
  const all = input.total === 1 ? "the case" : `all ${input.total} cases`;
  const headline =
    input.status === "passed"
      ? input.fixed
        ? `✅ ${product}: ${all} ${input.total === 1 ? "passes" : "pass"} again`
        : `✅ ${product}: ${all} passed`
      : `❌ ${product}: ${failed} of ${input.total} ${input.total === 1 ? "case" : "cases"} failed`;

  const blocks: Array<Record<string, unknown>> = [
    { type: "section", text: { type: "mrkdwn", text: `${headline} · <${input.productUrl}|Open in Witness>` } },
  ];

  if (failed > 0) {
    const lines = input.failures.slice(0, MAX_LISTED).map((item) => {
      const where = item.step ? `${slackEscape(item.step)}: ` : "";
      return `• ${caseLabel(item)}: ${where}${slackEscape(clip(slackReason(item.reason), 160))}${watch(item.shareUrl)}`;
    });
    if (failed > MAX_LISTED) {
      lines.push(`…and ${failed - MAX_LISTED} more`);
    }
    const section: Record<string, unknown> = { type: "section", text: { type: "mrkdwn", text: lines.join("\n") } };
    if (input.imageUrl) {
      section.accessory = { type: "image", image_url: input.imageUrl, alt_text: "Screenshot of the first failure" };
    }
    blocks.push(section);
  }

  if (input.flaky.length > 0) {
    const lines = input.flaky
      .slice(0, MAX_LISTED)
      .map((item) => `• ${caseLabel(item)}: passed on attempt ${item.attempts}${watch(item.shareUrl)}`);
    if (input.flaky.length > MAX_LISTED) {
      lines.push(`…and ${input.flaky.length - MAX_LISTED} more`);
    }
    blocks.push({ type: "section", text: { type: "mrkdwn", text: `Flaky (passed on retry)\n${lines.join("\n")}` } });
  }

  blocks.push({
    type: "context",
    elements: [{ type: "mrkdwn", text: `${input.passed} of ${input.total} passed · Witness` }],
  });

  // `text` is the notification preview and the fallback for clients without blocks.
  return { text: headline.replace(/[*`]/g, ""), blocks };
}

/**
 * Only Slack's incoming-webhook host, over https, so a webhook can't point Witness at an internal
 * address. `allowLocal` (development only) also accepts http://localhost for testing.
 */
export function isSlackWebhookUrl(value: string, options: { allowLocal?: boolean } = {}) {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (options.allowLocal && url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname)) {
    return true;
  }
  return url.protocol === "https:" && url.hostname === "hooks.slack.com" && url.pathname.startsWith("/services/");
}
