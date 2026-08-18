import { Queue } from "bullmq";
import { Redis } from "ioredis";
import { RUNS_QUEUE, type RunJobData, type RunJobKind } from "@witnessai/schema";

function redisUrl() {
  return process.env.REDIS_URL ?? "redis://localhost:6379";
}

async function enqueueRun(runId: string, kind: RunJobKind) {
  const connection = new Redis(redisUrl(), { maxRetriesPerRequest: null });
  const queue = new Queue<RunJobData>(RUNS_QUEUE, { connection });
  try {
    await queue.add(
      kind === "hello" ? "run:hello" : "run:spec",
      { runId, kind },
      { jobId: runId, removeOnComplete: 50, removeOnFail: 50 },
    );
  } finally {
    await queue.close();
    await connection.quit();
  }
}

export async function enqueueSpecRun(runId: string) {
  await enqueueRun(runId, "spec");
}

export async function enqueueHelloRun(runId: string) {
  await enqueueRun(runId, "hello");
}

export async function cancelQueuedRun(runId: string) {
  const connection = new Redis(redisUrl(), { maxRetriesPerRequest: null });
  const queue = new Queue<RunJobData>(RUNS_QUEUE, { connection });
  try {
    const byId = await queue.getJob(runId);
    const waiting = await queue.getJobs(["waiting", "delayed"]);
    const jobs = [
      ...(byId ? [byId] : []),
      ...waiting.filter((job) => job.id !== runId && job.data.runId === runId),
    ];
    for (const job of jobs) {
      const state = await job.getState();
      if (state === "waiting" || state === "delayed") {
        await job.remove();
      }
    }
  } finally {
    await queue.close();
    await connection.quit();
  }
}
