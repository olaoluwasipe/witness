import { createHash } from "node:crypto";
import type { Queue } from "bullmq";
import { prisma } from "@witnessai/db";
import type { RunJobData } from "@witnessai/schema";

/** How often the worker looks for due schedules; "Run now" starts within this. */
const TICK_MS = 15_000;
const MAX_CASES = 100;
const DUE_BATCH = 20;

/**
 * Start a suite for one due schedule. The claim moves nextRunAt forward only if no other worker
 * moved it first, so a schedule starts once per slot however many workers run.
 */
async function startDueSchedule(
  queue: Queue<RunJobData>,
  schedule: {
    id: string;
    workspaceId: string;
    targetId: string;
    intervalMinutes: number;
    folder: string | null;
    baseUrlOverride: string | null;
    retries: number;
    createdById: string | null;
    nextRunAt: Date;
  },
) {
  const now = new Date();
  const claimed = await prisma.schedule.updateMany({
    where: { id: schedule.id, enabled: true, nextRunAt: schedule.nextRunAt },
    data: { nextRunAt: new Date(now.getTime() + schedule.intervalMinutes * 60_000), lastRunAt: now },
  });
  if (claimed.count === 0) {
    return null;
  }

  // Still checking the last slot (slow app, long suite): skip this one rather than pile up.
  const busy = await prisma.suiteRun.findFirst({
    where: { scheduleId: schedule.id, status: { in: ["queued", "running"] } },
    select: { id: true },
  });
  if (busy) {
    console.log(`schedule ${schedule.id}: previous suite ${busy.id} still running, skipped`);
    return null;
  }

  const cases = await prisma.case.findMany({
    where: {
      targetId: schedule.targetId,
      ...(schedule.folder ? { folder: { equals: schedule.folder, mode: "insensitive" as const } } : {}),
    },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    take: MAX_CASES,
    select: { id: true, spec: true },
  });
  if (cases.length === 0) {
    console.log(`schedule ${schedule.id}: no cases to run, skipped`);
    return null;
  }

  const created = await prisma.$transaction(async (tx) => {
    const suite = await tx.suiteRun.create({
      data: {
        workspaceId: schedule.workspaceId,
        targetId: schedule.targetId,
        scheduleId: schedule.id,
        source: "schedule",
        status: "queued",
        retries: schedule.retries,
        baseUrlOverride: schedule.baseUrlOverride,
        createdById: schedule.createdById,
        requestHash: createHash("sha256").update(`${schedule.id}:${now.toISOString()}`).digest("hex"),
      },
      select: { id: true },
    });
    const runIds: string[] = [];
    for (const testCase of cases) {
      const run = await tx.run.create({
        data: {
          status: "queued",
          caseId: testCase.id,
          targetId: schedule.targetId,
          suiteRunId: suite.id,
          specSnapshot: testCase.spec ?? undefined,
          baseUrlOverride: schedule.baseUrlOverride,
        },
        select: { id: true },
      });
      runIds.push(run.id);
    }
    return { suiteId: suite.id, runIds };
  });

  // If this fails the runs stay queued and the reaper closes them out as lost.
  await queue.addBulk(
    created.runIds.map((runId) => ({
      name: "run:spec",
      data: { runId, kind: "spec" as const },
      opts: { jobId: runId, removeOnComplete: 50, removeOnFail: 50 },
    })),
  );
  console.log(`schedule ${schedule.id}: started suite ${created.suiteId} (${created.runIds.length} cases)`);
  return created.suiteId;
}

export async function runDueSchedules(queue: Queue<RunJobData>) {
  const due = await prisma.schedule.findMany({
    where: { enabled: true, nextRunAt: { lte: new Date() } },
    orderBy: { nextRunAt: "asc" },
    take: DUE_BATCH,
    select: {
      id: true,
      workspaceId: true,
      targetId: true,
      intervalMinutes: true,
      folder: true,
      baseUrlOverride: true,
      retries: true,
      createdById: true,
      nextRunAt: true,
    },
  });
  const started: string[] = [];
  for (const schedule of due) {
    const suiteId = await startDueSchedule(queue, schedule).catch((error: unknown) => {
      console.error(`schedule ${schedule.id} not started`, error);
      return null;
    });
    if (suiteId) {
      started.push(suiteId);
    }
  }
  return started;
}

export function startScheduler(queue: Queue<RunJobData>) {
  let running = false;
  const tick = async () => {
    if (running) {
      return;
    }
    running = true;
    try {
      await runDueSchedules(queue);
    } catch (error) {
      console.error("schedule check failed", error);
    } finally {
      running = false;
    }
  };
  void tick();
  const timer = setInterval(() => void tick(), TICK_MS);
  timer.unref();
  return () => clearInterval(timer);
}
