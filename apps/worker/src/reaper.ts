import type { Queue } from "bullmq";
import { prisma } from "@witnessai/db";
import type { RunJobData } from "@witnessai/schema";
import { scheduleSuiteRetry, syncSuiteRunStatus } from "./suite-run.js";

export const ORPHANED_RUN_NOTE = "Worker stopped mid-run. Run it again.";
const LOST_QUEUED_NOTE = "Run was lost from the queue. Run it again.";

// Leaves room between `run.create` and `queue.add` in the web app, and for a worker to pick up a job.
const GRACE_MS = 2 * 60 * 1000;
const SWEEP_MS = 60 * 1000;

/**
 * Mark a run that a dead worker left as `running` (or a `queued` run whose job vanished from
 * Redis) as `error`, so the workbench and suite runs stop waiting on it. A run whose BullMQ
 * job is still active or waiting is left alone: BullMQ owns those, including stall recovery.
 */
export async function reapOrphanedRuns(queue: Queue<RunJobData>) {
  const cutoff = new Date(Date.now() - GRACE_MS);
  const candidates = await prisma.run.findMany({
    where: {
      OR: [
        { status: "running", startedAt: { lt: cutoff } },
        { status: "queued", createdAt: { lt: cutoff } },
      ],
    },
    select: { id: true, status: true, suiteRunId: true },
    take: 200,
  });

  const suiteRunIds = new Set<string>();
  for (const run of candidates) {
    const job = await queue.getJob(run.id);
    const state = job ? await job.getState() : "missing";
    if (state === "active" || state === "waiting" || state === "delayed" || state === "prioritized" || state === "waiting-children") {
      continue;
    }
    const reaped = await prisma.run.updateMany({
      where: { id: run.id, status: run.status },
      data: {
        status: "error",
        finishedAt: new Date(),
        problemNote: run.status === "running" ? ORPHANED_RUN_NOTE : LOST_QUEUED_NOTE,
      },
    });
    if (reaped.count > 0) {
      console.warn(`reaped ${run.status} run ${run.id} (job ${state})`);
      if (run.suiteRunId) {
        await scheduleSuiteRetry(run.id).catch(() => undefined);
        suiteRunIds.add(run.suiteRunId);
      }
    }
  }

  for (const suiteRunId of suiteRunIds) {
    await syncSuiteRunStatus(suiteRunId).catch(() => undefined);
  }
}

export function startReaper(queue: Queue<RunJobData>) {
  let sweeping = false;
  const sweep = async () => {
    if (sweeping) {
      return;
    }
    sweeping = true;
    try {
      await reapOrphanedRuns(queue);
    } catch (error) {
      console.error("run reaper sweep failed", error);
    } finally {
      sweeping = false;
    }
  };
  void sweep();
  const timer = setInterval(() => void sweep(), SWEEP_MS);
  return () => clearInterval(timer);
}
