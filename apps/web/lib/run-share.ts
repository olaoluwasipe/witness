import { createHash, randomBytes } from "crypto";
import { prisma } from "@witnessai/db";
import { presignGet } from "@/lib/s3";

export const SHARE_TOKEN_PREFIX = "wsh_";
export const SHARE_DAYS = [1, 7, 30] as const;
export type ShareDays = (typeof SHARE_DAYS)[number];
const FINISHED = new Set(["passed", "failed", "error", "cancelled"]);

export function hashShareToken(raw: string) {
  return createHash("sha256").update(raw).digest("hex");
}

export function shareUrl(token: string) {
  const origin = (process.env.WEB_URL ?? "http://localhost:3201").replace(/\/$/, "");
  return `${origin}/share/${token}`;
}

export function isShareDays(value: unknown): value is ShareDays {
  return SHARE_DAYS.includes(value as ShareDays);
}

export class ShareError extends Error {
  constructor(
    readonly status: 400 | 409,
    message: string,
  ) {
    super(message);
    this.name = "ShareError";
  }
}

/** Mint a link for a finished run. The raw token is returned once and only its hash is kept. */
export async function createRunShare(input: { runId: string; runStatus: string; userId: string; days: ShareDays }) {
  if (!FINISHED.has(input.runStatus)) {
    throw new ShareError(409, "Share a run once it has finished");
  }
  const token = `${SHARE_TOKEN_PREFIX}${randomBytes(24).toString("base64url")}`;
  const share = await prisma.runShare.create({
    data: {
      runId: input.runId,
      tokenHash: hashShareToken(token),
      createdById: input.userId,
      expiresAt: new Date(Date.now() + input.days * 24 * 60 * 60 * 1000),
    },
    select: { id: true, expiresAt: true, createdAt: true },
  });
  return { ...share, url: shareUrl(token), token };
}

export async function listRunShares(runId: string) {
  const shares = await prisma.runShare.findMany({
    where: { runId, revokedAt: null, expiresAt: { gt: new Date() } },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      createdAt: true,
      expiresAt: true,
      viewCount: true,
      lastViewedAt: true,
      createdBy: { select: { name: true, email: true } },
    },
  });
  return shares.map(({ createdBy, ...share }) => ({
    ...share,
    createdBy: createdBy?.name ?? createdBy?.email ?? null,
  }));
}

/** Resolve a live link to its run id; null when missing, expired, or revoked (callers don't say which). */
async function activeShare(token: string) {
  if (!token.startsWith(SHARE_TOKEN_PREFIX) || token.length > 100) {
    return null;
  }
  const share = await prisma.runShare.findUnique({
    where: { tokenHash: hashShareToken(token) },
    select: { id: true, runId: true, expiresAt: true, revokedAt: true },
  });
  if (!share || share.revokedAt || share.expiresAt <= new Date()) {
    return null;
  }
  return share;
}

/**
 * What a shared link shows: the case, result, problem, video, and steps with screenshots.
 * Not the spec, trace, typed values, or console/network text (counts only).
 */
export async function loadSharedRun(token: string, options: { countView?: boolean } = {}) {
  const share = await activeShare(token);
  if (!share) {
    return null;
  }
  const run = await prisma.run.findUnique({
    where: { id: share.runId },
    select: {
      id: true,
      status: true,
      attempt: true,
      problemNote: true,
      failingStepIndex: true,
      consoleErrors: true,
      networkFailures: true,
      startedAt: true,
      finishedAt: true,
      case: { select: { title: true, target: { select: { name: true } } } },
      target: { select: { name: true } },
      steps: {
        orderBy: { index: "asc" },
        select: { id: true, index: true, actionType: true, selector: true, ok: true, error: true, screenshotArtifactId: true },
      },
      artifacts: { select: { id: true, kind: true, s3Key: true } },
    },
  });
  if (!run) {
    return null;
  }
  if (options.countView) {
    await prisma.runShare
      .update({ where: { id: share.id }, data: { viewCount: { increment: 1 }, lastViewedAt: new Date() } })
      .catch(() => undefined);
  }
  const urls = new Map<string, string>();
  for (const artifact of run.artifacts) {
    if (artifact.kind === "video" || artifact.kind === "screenshot") {
      urls.set(artifact.id, await presignGet(artifact.s3Key));
    }
  }
  const video = run.artifacts.find((artifact) => artifact.kind === "video");
  return {
    expiresAt: share.expiresAt,
    run: {
      id: run.id,
      status: run.status,
      attempt: run.attempt,
      title: run.case?.title ?? "Run",
      product: run.case?.target?.name ?? run.target?.name ?? null,
      problemNote: run.problemNote,
      failingStepIndex: run.failingStepIndex,
      consoleErrorCount: Array.isArray(run.consoleErrors) ? run.consoleErrors.length : 0,
      networkFailureCount: Array.isArray(run.networkFailures) ? run.networkFailures.length : 0,
      startedAt: run.startedAt,
      finishedAt: run.finishedAt,
      videoUrl: video ? (urls.get(video.id) ?? null) : null,
      steps: run.steps.map((step) => ({
        id: step.id,
        index: step.index,
        actionType: step.actionType,
        selector: step.selector,
        ok: step.ok,
        error: step.error,
        screenshotUrl: step.screenshotArtifactId ? (urls.get(step.screenshotArtifactId) ?? null) : null,
      })),
    },
  };
}

/** A screenshot for a thumbnail: the failing step's, else the last step's with one. */
export async function sharedRunThumbnailKey(token: string) {
  const share = await activeShare(token);
  if (!share) {
    return null;
  }
  const run = await prisma.run.findUnique({
    where: { id: share.runId },
    select: {
      failingStepIndex: true,
      steps: { orderBy: { index: "asc" }, select: { index: true, screenshotArtifactId: true } },
      artifacts: { where: { kind: "screenshot" }, select: { id: true, s3Key: true } },
    },
  });
  if (!run) {
    return null;
  }
  const keys = new Map(run.artifacts.map((artifact) => [artifact.id, artifact.s3Key]));
  const withShot = run.steps.filter((step) => step.screenshotArtifactId && keys.has(step.screenshotArtifactId));
  const pick =
    withShot.find((step) => step.index === run.failingStepIndex) ?? withShot[withShot.length - 1] ?? null;
  return pick?.screenshotArtifactId ? (keys.get(pick.screenshotArtifactId) ?? null) : null;
}
