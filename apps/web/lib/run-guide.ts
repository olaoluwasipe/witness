import { prisma } from "@witnessai/db";
import { caseSpecSchema, guideFromRun, type GuideStep } from "@witnessai/schema";
import { getObjectBytes, presignGet } from "@/lib/s3";

export type RunGuide = {
  runId: string;
  /** The case, for saving rewritten sentences; null if it was deleted. */
  caseId: string | null;
  title: string;
  product: string | null;
  status: string;
  finishedAt: Date | null;
  /** The run stopped before the end: the guide covers the steps before the failure. */
  partial: boolean;
  /** The run has a video, so steps with clip times can be played and saved as GIFs. */
  hasVideo: boolean;
  /** The video and screenshots were deleted under the product's keep-files setting. */
  filesRemoved: boolean;
  steps: Array<GuideStep & { screenshotKey: string | null }>;
};

/**
 * A run as a how-to guide. Uses the spec the run actually ran (specSnapshot), so editing the case
 * later doesn't change an old run's guide. Secret values stay sealed and are never shown.
 */
export async function loadRunGuide(runId: string): Promise<RunGuide | null> {
  const run = await prisma.run.findUnique({
    where: { id: runId },
    select: {
      id: true,
      status: true,
      finishedAt: true,
      filesRemovedAt: true,
      specSnapshot: true,
      caseId: true,
      case: { select: { title: true, spec: true, guideText: true, target: { select: { name: true } } } },
      target: { select: { name: true } },
      steps: { orderBy: { index: "asc" }, select: { index: true, intent: true, ok: true, screenshotArtifactId: true, box: true, clipStartMs: true, clipEndMs: true } },
      artifacts: { where: { kind: { in: ["screenshot", "video"] } }, select: { id: true, s3Key: true, kind: true } },
    },
  });
  const rawSpec = run?.specSnapshot ?? run?.case?.spec;
  const parsed = rawSpec ? caseSpecSchema.safeParse(rawSpec) : null;
  if (!run || !parsed?.success) {
    return null;
  }
  const keys = new Map(run.artifacts.map((artifact) => [artifact.id, artifact.s3Key]));
  const steps = guideFromRun(
    parsed.data,
    run.steps.map((step) => ({
      index: step.index,
      stepId: step.intent,
      ok: step.ok,
      screenshot: step.screenshotArtifactId,
      box: step.box,
      clipStartMs: step.clipStartMs,
      clipEndMs: step.clipEndMs,
    })),
    run.case?.guideText,
  );
  return {
    runId: run.id,
    caseId: run.case ? run.caseId : null,
    title: run.case?.title ?? "Run",
    product: run.case?.target?.name ?? run.target?.name ?? null,
    status: run.status,
    finishedAt: run.finishedAt,
    partial: run.status !== "passed",
    hasVideo: run.artifacts.some((artifact) => artifact.kind === "video"),
    filesRemoved: Boolean(run.filesRemovedAt),
    steps: steps.map((step) => ({ ...step, screenshotKey: step.screenshot ? (keys.get(step.screenshot) ?? null) : null })),
  };
}

/** Signed screenshot URLs for showing the guide in the browser. */
export async function guideImageUrls(guide: RunGuide) {
  const urls = new Map<number, string>();
  for (const step of guide.steps) {
    if (step.screenshotKey) {
      urls.set(step.number, await presignGet(step.screenshotKey));
    }
  }
  return urls;
}

/** Screenshots as data URLs, so a downloaded guide is one file that works offline. */
export async function guideImageDataUrls(guide: RunGuide) {
  const urls = new Map<number, string>();
  for (const step of guide.steps) {
    if (step.screenshotKey) {
      const { bytes, contentType } = await getObjectBytes(step.screenshotKey).catch(() => ({ bytes: Buffer.alloc(0), contentType: "" }));
      if (bytes.length > 0) {
        urls.set(step.number, `data:${contentType};base64,${bytes.toString("base64")}`);
      }
    }
  }
  return urls;
}

function escapeHtml(value: string) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** One self-contained HTML file: readable, printable, no external requests. */
export function guideHtmlDocument(guide: RunGuide, images: Map<number, string>, sentenceHtml: (text: string) => string) {
  const steps = guide.steps
    .map((step) => {
      const image = images.get(step.number);
      const mark = step.highlight
        ? `<span class="mark" style="left:${step.highlight.left}%;top:${step.highlight.top}%;width:${step.highlight.width}%;height:${step.highlight.height}%"></span>`
        : "";
      return `<li data-step="${step.number}"><p>${sentenceHtml(step.text)}</p>${
        image ? `<div class="shot"><img src="${image}" alt="Step ${step.number}" loading="lazy">${mark}</div>` : ""
      }</li>`;
    })
    .join("\n");
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(guide.title)}</title>
<style>
  body { font: 16px/1.55 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color: #18181b; max-width: 760px; margin: 48px auto; padding: 0 24px; }
  h1 { font-size: 28px; line-height: 1.2; margin: 0 0 4px; }
  .product { color: #71717a; margin: 0 0 32px; }
  ol { padding-left: 1.4em; }
  li { margin: 0 0 32px; }
  li::marker { font-weight: 600; color: #71717a; }
  li p { margin: 0 0 12px; }
  .shot { position: relative; }
  img { display: block; width: 100%; border: 1px solid #e4e4e7; border-radius: 8px; }
  .mark { position: absolute; border: 3px solid #f97316; border-radius: 6px; box-shadow: 0 0 0 4px rgba(249, 115, 22, 0.25); pointer-events: none; }
  footer { color: #a1a1aa; font-size: 13px; border-top: 1px solid #e4e4e7; padding-top: 16px; }
  @media print { body { margin: 0; } li { break-inside: avoid; } }
</style>
</head>
<body>
<h1>${escapeHtml(guide.title)}</h1>
${guide.product ? `<p class="product">${escapeHtml(guide.product)}</p>` : ""}
<ol>
${steps}
</ol>
<footer>Recorded by Witness${guide.finishedAt ? ` on ${guide.finishedAt.toISOString().slice(0, 10)}` : ""}.</footer>
</body>
</html>
`;
}
