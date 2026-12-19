/**
 * Markdown for a suite run, for a pull-request comment or a CI job summary.
 * Takes the suite-run API's JSON so a script can format it the same way the server does.
 */

export type SuiteSummaryInput = {
  id: string;
  status: string;
  webUrl: string;
  baseUrl?: string | null;
  cases: Array<{
    runId?: string;
    externalId: string | null;
    title: string;
    status: string;
    attempt?: number;
    flaky?: boolean;
  }>;
  failures: Array<{
    runId?: string;
    externalId: string | null;
    title: string;
    status: string;
    problemNote: string | null;
    failingStepIndex: number | null;
    failingStepError: string | null;
    consoleErrorCount: number;
    networkFailureCount: number;
  }>;
  flaky?: Array<{ runId?: string; externalId: string | null; title: string; attempts: number }>;
};

/** Share links by run id: a page to watch the run and a screenshot that stays loadable. */
export type SuiteSummaryLinks = Record<string, { url: string; thumbnailUrl?: string }>;

function watchLink(links: SuiteSummaryLinks | undefined, runId: string | undefined) {
  const link = runId ? links?.[runId] : undefined;
  return link ? ` · [▶ watch](${link.url})` : "";
}

function thumbnail(links: SuiteSummaryLinks | undefined, runId: string | undefined, alt: string) {
  const link = runId ? links?.[runId] : undefined;
  if (!link?.thumbnailUrl) {
    return null;
  }
  return `  <a href="${link.url}"><img src="${link.thumbnailUrl}" width="360" alt="${alt.replace(/"/g, "&quot;")}"></a>`;
}

/** The most screenshots the "every case" gallery shows, to keep the comment readable. */
const MAX_GALLERY = 60;

/** Hidden marker so a CI step can find and update its own comment instead of adding one per push. */
export function suiteSummaryMarker(productId: string) {
  return `<!-- witness-suite:${productId} -->`;
}

const RESULT: Record<string, string> = {
  passed: "✅ passed",
  failed: "❌ failed",
  error: "⚠️ error",
  cancelled: "⏹️ stopped",
  queued: "⏳ queued",
  running: "⏳ running",
};

function cell(value: string) {
  return value.replace(/\|/g, "\\|").replace(/\r?\n/g, " ").trim();
}

function clip(value: string, max: number) {
  const flat = value.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

function caseName(item: { externalId: string | null; title: string }) {
  return item.externalId ? `${cell(item.title)} \`${cell(item.externalId)}\`` : cell(item.title);
}

export function suiteSummaryMarkdown(
  suite: SuiteSummaryInput,
  options: { productId?: string; links?: SuiteSummaryLinks } = {},
) {
  const total = suite.cases.length;
  const passed = suite.cases.filter((item) => item.status === "passed").length;
  const flaky = suite.flaky ?? [];
  const failed = suite.failures.length;
  const headline =
    suite.status === "passed"
      ? `✅ **Witness: ${passed} of ${total} cases passed**`
      : suite.status === "failed"
        ? `❌ **Witness: ${failed} of ${total} cases failed**`
        : `${RESULT[suite.status] ?? suite.status} **Witness suite ${suite.status}** (${passed} of ${total} passed so far)`;

  const lines: string[] = [];
  if (options.productId) {
    lines.push(suiteSummaryMarker(options.productId));
  }
  lines.push(headline, "");
  const details = [
    flaky.length > 0 ? `${flaky.length} passed only on retry (flaky)` : null,
    suite.baseUrl ? `against ${suite.baseUrl}` : null,
  ].filter(Boolean);
  if (details.length > 0) {
    lines.push(details.join(" · "), "");
  }

  if (suite.failures.length > 0) {
    lines.push("**Failures**", "");
    for (const failure of suite.failures) {
      const where =
        failure.failingStepIndex != null ? `step ${failure.failingStepIndex + 1}` : failure.status;
      const reason = failure.failingStepError ?? failure.problemNote ?? "No details";
      const extras = [
        failure.consoleErrorCount > 0 ? `${failure.consoleErrorCount} console errors` : null,
        failure.networkFailureCount > 0 ? `${failure.networkFailureCount} network failures` : null,
      ].filter(Boolean);
      lines.push(
        `- ${caseName(failure)}: ${where}, ${cell(clip(reason, 200))}${extras.length ? ` (${extras.join(", ")})` : ""}${watchLink(options.links, failure.runId)}`,
      );
      const image = thumbnail(options.links, failure.runId, `${failure.title}, ${where}`);
      if (image) {
        lines.push("", image, "");
      }
    }
    lines.push("");
  }

  if (flaky.length > 0) {
    lines.push("**Flaky** (failed, then passed on retry)", "");
    for (const item of flaky) {
      lines.push(`- ${caseName(item)}: passed on attempt ${item.attempts}${watchLink(options.links, item.runId)}`);
    }
    lines.push("");
  }

  const gallery = suite.cases.filter((item) => item.runId && options.links?.[item.runId]?.thumbnailUrl);
  if (gallery.length > 0) {
    // Three to a row; GitHub keeps the HTML table and links each screenshot to its run.
    const cells = gallery.slice(0, MAX_GALLERY).map((item) => {
      const link = options.links![item.runId!]!;
      const html = (value: string) =>
        value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
      const alt = html(`${item.title}, ${item.status}`);
      const name = html(item.title);
      return `<td><a href="${link.url}"><img src="${link.thumbnailUrl}" width="240" alt="${alt}"></a><br><sub>${RESULT[item.status]?.split(" ")[0] ?? ""} ${name}</sub></td>`;
    });
    const rows: string[] = [];
    for (let i = 0; i < cells.length; i += 3) rows.push(`<tr>${cells.slice(i, i + 3).join("")}</tr>`);
    lines.push(
      `<details><summary>Screens from every case (${gallery.length})</summary>`,
      "",
      `<table>${rows.join("")}</table>`,
      ...(gallery.length > MAX_GALLERY ? ["", `${gallery.length - MAX_GALLERY} more in Witness.`] : []),
      "",
      "</details>",
      "",
    );
  }

  lines.push(
    "<details><summary>All cases</summary>",
    "",
    "| Case | Result | Attempts |",
    "| --- | --- | --- |",
    ...suite.cases.map(
      (item) =>
        `| ${caseName(item)} | ${RESULT[item.status] ?? item.status}${item.flaky ? " (flaky)" : ""} | ${item.attempt ?? 1} |`,
    ),
    "",
    "</details>",
    "",
    `[Open in Witness](${suite.webUrl}) for videos, screenshots, and step traces · suite \`${suite.id}\``,
  );
  return `${lines.join("\n")}\n`;
}
