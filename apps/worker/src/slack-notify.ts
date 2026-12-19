import { prisma } from "@witnessai/db";
import { finalAttempts, isSlackWebhookUrl, passedOnRetry, slackSuiteMessage } from "@witnessai/schema";
import { openString } from "@witnessai/schema/at-rest";
import { mintShareToken } from "@witnessai/schema/share-token";

/** Share links in alerts last a week, like the default in the workbench. */
const SHARE_DAYS = 7;
const MAX_SHARED = 5;

function webUrl() {
  return (process.env.WEB_URL ?? "http://localhost:3201").replace(/\/$/, "");
}

function allowLocal() {
  return process.env.NODE_ENV !== "production" && process.env.WITNESS_SLACK_ALLOW_LOCAL === "1";
}

async function shareRun(runId: string, createdById: string | null) {
  const { token, tokenHash } = mintShareToken();
  await prisma.runShare.create({
    data: {
      runId,
      tokenHash,
      createdById,
      expiresAt: new Date(Date.now() + SHARE_DAYS * 24 * 60 * 60 * 1000),
    },
  });
  return { url: `${webUrl()}/share/${token}`, thumbnailUrl: `${webUrl()}/api/share/${token}/thumbnail` };
}

/**
 * Post a CI suite's result to the product's Slack channel, once. Failed suites always post;
 * passed ones post when the product asks for every result, or when the previous CI result failed
 * ("fixed"). Workbench batches and stopped suites never post.
 */
export async function notifySuiteFinished(suiteRunId: string) {
  const claimed = await prisma.suiteRun.updateMany({
    where: { id: suiteRunId, notifiedAt: null, status: { in: ["passed", "failed"] } },
    data: { notifiedAt: new Date() },
  });
  if (claimed.count === 0) {
    return { sent: false, reason: "already handled or not finished" };
  }
  const suite = await prisma.suiteRun.findUnique({
    where: { id: suiteRunId },
    select: {
      id: true,
      status: true,
      source: true,
      scheduleId: true,
      schedule: { select: { name: true } },
      targetId: true,
      createdById: true,
      createdAt: true,
      target: { select: { name: true, slackWebhook: true, slackNotify: true } },
      runs: {
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: {
          id: true,
          status: true,
          attempt: true,
          retryOfId: true,
          problemNote: true,
          failingStepIndex: true,
          case: { select: { title: true, externalId: true } },
          steps: { orderBy: { index: "asc" }, select: { index: true, error: true, ok: true, screenshotArtifactId: true } },
        },
      },
    },
  });
  if (!suite || suite.source === "workbench" || !suite.target.slackWebhook) {
    return { sent: false, reason: "no webhook or a workbench batch" };
  }

  // The previous result to compare with: the same schedule's, or the product's last CI suite.
  const previous = await prisma.suiteRun.findFirst({
    where: {
      id: { not: suite.id },
      status: { in: ["passed", "failed"] },
      createdAt: { lt: suite.createdAt },
      ...(suite.scheduleId ? { scheduleId: suite.scheduleId } : { targetId: suite.targetId, source: "api" as const }),
    },
    orderBy: { createdAt: "desc" },
    select: { status: true },
  });
  const fixed = suite.status === "passed" && previous?.status === "failed";
  if (suite.target.slackNotify === "failures") {
    if (suite.status === "passed" && !fixed) {
      return { sent: false, reason: "passed; only failures and fixes are sent" };
    }
    // A schedule repeats every few minutes: post when it starts failing, not on every check.
    if (suite.scheduleId && suite.status === "failed" && previous?.status === "failed") {
      return { sent: false, reason: "still failing; already posted" };
    }
  }

  const webhook = openString(suite.target.slackWebhook, "slack-webhook");
  if (!isSlackWebhookUrl(webhook, { allowLocal: allowLocal() })) {
    return { sent: false, reason: "webhook is not a Slack URL" };
  }

  const finals = finalAttempts(suite.runs);
  const failedRuns = finals.filter((run) => run.status === "failed" || run.status === "error");
  const flakyRuns = finals.filter((run) => passedOnRetry(run));
  let imageUrl: string | undefined;
  const failures = [];
  for (const [index, run] of failedRuns.entries()) {
    const failing =
      run.failingStepIndex != null
        ? run.steps.find((step) => step.index === run.failingStepIndex)
        : run.steps.find((step) => !step.ok && step.error);
    const shared = index < MAX_SHARED ? await shareRun(run.id, suite.createdById).catch(() => null) : null;
    if (!imageUrl && shared && run.steps.some((step) => step.screenshotArtifactId)) {
      imageUrl = shared.thumbnailUrl;
    }
    failures.push({
      title: run.case?.title ?? "Untitled",
      externalId: run.case?.externalId ?? null,
      step: failing ? `step ${failing.index + 1}` : null,
      reason: failing?.error ?? run.problemNote ?? run.status,
      shareUrl: shared?.url,
    });
  }
  const flaky = [];
  for (const [index, run] of flakyRuns.entries()) {
    const shared = index < MAX_SHARED ? await shareRun(run.id, suite.createdById).catch(() => null) : null;
    flaky.push({
      title: run.case?.title ?? "Untitled",
      externalId: run.case?.externalId ?? null,
      attempts: run.attempt,
      shareUrl: shared?.url,
    });
  }

  const message = slackSuiteMessage({
    status: suite.status,
    productName: suite.schedule ? `${suite.target.name} (${suite.schedule.name})` : suite.target.name,
    productUrl: `${webUrl()}/products/${suite.targetId}`,
    total: finals.length,
    passed: finals.filter((run) => run.status === "passed").length,
    fixed,
    failures,
    flaky,
    imageUrl,
  });
  try {
    const response = await fetch(webhook, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(message),
      signal: AbortSignal.timeout(10_000),
      redirect: "error",
    });
    if (!response.ok) {
      console.error(`Slack alert for suite ${suite.id} failed: ${response.status}`);
      return { sent: false, reason: `Slack answered ${response.status}` };
    }
    return { sent: true, reason: suite.status };
  } catch (error) {
    console.error(`Slack alert for suite ${suite.id} failed`, error instanceof Error ? error.message : error);
    return { sent: false, reason: "could not reach Slack" };
  }
}
