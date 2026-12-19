import { Queue } from "bullmq";
import { RUNS_QUEUE, type RunJobData, type RunJobKind } from "@witnessai/schema";
import { getRedis } from "@/lib/redis";

declare global {
  var witnessRunsQueue: Queue<RunJobData> | undefined;
}

/** One queue per server process, on the shared Redis connection (kept across dev reloads). */
function runsQueue() {
  if (!globalThis.witnessRunsQueue) {
    globalThis.witnessRunsQueue = new Queue<RunJobData>(RUNS_QUEUE, { connection: getRedis() });
  }
  return globalThis.witnessRunsQueue;
}

const JOB_OPTIONS = { removeOnComplete: 50, removeOnFail: 50 } as const;

function jobFor(runId: string, kind: RunJobKind) {
  return {
    name: kind === "hello" ? "run:hello" : "run:spec",
    data: { runId, kind },
    opts: { ...JOB_OPTIONS, jobId: runId },
  };
}

/** Enqueue runs in one Redis round trip, in the order given. */
export async function enqueueSpecRuns(runIds: string[]) {
  if (runIds.length === 0) {
    return;
  }
  await runsQueue().addBulk(runIds.map((runId) => jobFor(runId, "spec")));
}

export async function enqueueSpecRun(runId: string) {
  await enqueueSpecRuns([runId]);
}

export async function enqueueHelloRun(runId: string) {
  const job = jobFor(runId, "hello");
  await runsQueue().add(job.name, job.data, job.opts);
}

/** Remove a run's job if it has not started. Jobs use the run id as their job id. */
export async function cancelQueuedRun(runId: string) {
  const job = await runsQueue().getJob(runId);
  if (!job) {
    return;
  }
  const state = await job.getState();
  if (state === "waiting" || state === "delayed" || state === "prioritized") {
    await job.remove();
  }
}
