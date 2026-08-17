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
      { removeOnComplete: 50, removeOnFail: 50 },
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
