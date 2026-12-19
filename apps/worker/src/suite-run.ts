import type { Queue } from "bullmq";
import { Prisma } from "@prisma/client";
import { notifySuiteFinished } from "./slack-notify.js";
import { prisma } from "@witnessai/db";
import {
  finalAttempts,
  RETRYABLE_RUN_STATUSES,
  rollupSuiteStatus,
  type RunJobData,
} from "@witnessai/schema";

let retryQueue: Queue<RunJobData> | null = null;

/** The queue retries go on (the worker's own, set at startup). */
export function setRetryQueue(queue: Queue<RunJobData>) {
  retryQueue = queue;
}

/**
 * Queue one more attempt of a suite run's case that failed or errored, if the suite allows it.
 * Call before syncSuiteRunStatus so the suite never reports "failed" between attempts.
 * Returns the new run's id, or null when no retry is due.
 */
export async function scheduleSuiteRetry(runId: string): Promise<string | null> {
  const run = await prisma.run.findUnique({
    where: { id: runId },
    select: {
      id: true,
      status: true,
      attempt: true,
      caseId: true,
      targetId: true,
      suiteRunId: true,
      baseUrlOverride: true,
      specSnapshot: true,
      retry: { select: { id: true } },
      suiteRun: {
        select: {
          retries: true,
          status: true,
          // A stopped suite cancels its runs; don't start new attempts after that.
          runs: { where: { status: "cancelled" }, select: { id: true }, take: 1 },
        },
      },
    },
  });
  if (
    !run?.suiteRunId ||
    !run.suiteRun ||
    !run.caseId ||
    run.retry ||
    run.suiteRun.status === "cancelled" ||
    run.suiteRun.runs.length > 0 ||
    !RETRYABLE_RUN_STATUSES.includes(run.status) ||
    run.attempt > run.suiteRun.retries
  ) {
    return null;
  }

  let retryId: string;
  try {
    const created = await prisma.run.create({
      data: {
        status: "queued",
        caseId: run.caseId,
        targetId: run.targetId,
        suiteRunId: run.suiteRunId,
        baseUrlOverride: run.baseUrlOverride,
        // Retry exactly what was tested, even if the case was edited in between.
        ...(run.specSnapshot === null ? {} : { specSnapshot: run.specSnapshot as Prisma.InputJsonValue }),
        attempt: run.attempt + 1,
        retryOfId: run.id,
      },
      select: { id: true },
    });
    retryId = created.id;
  } catch (error) {
    // Another path (a redelivered job, the reaper) already retried this run.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return null;
    }
    throw error;
  }

  // If this fails the run stays queued and the reaper closes it out as lost.
  await retryQueue?.add(
    "run:spec",
    { runId: retryId, kind: "spec" },
    { jobId: retryId, removeOnComplete: 50, removeOnFail: 50 },
  );
  console.log(`retrying run ${run.id} as ${retryId} (attempt ${run.attempt + 1})`);
  return retryId;
}

export async function syncSuiteRunStatus(suiteRunId: string | null | undefined) {
  if (!suiteRunId) {
    return;
  }
  const runs = await prisma.run.findMany({
    where: { suiteRunId },
    select: { id: true, retryOfId: true, status: true, startedAt: true },
  });
  const status = rollupSuiteStatus(finalAttempts(runs).map((run) => run.status));
  const startedAt = runs.map((run) => run.startedAt).find((value) => value) ?? undefined;
  const terminal = status === "passed" || status === "failed" || status === "cancelled";
  await prisma.suiteRun.update({
    where: { id: suiteRunId },
    data: {
      status,
      ...(startedAt ? { startedAt } : {}),
      finishedAt: terminal ? new Date() : null,
    },
  });
  if (status === "passed" || status === "failed") {
    await notifySuiteFinished(suiteRunId).catch((error: unknown) =>
      console.error(`Slack alert for suite ${suiteRunId} not sent`, error),
    );
  }
}
