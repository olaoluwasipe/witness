import { Queue } from "bullmq";
import { RECORD_QUEUE, RUNS_QUEUE, type RecordJobData, type RunJobData, type RunJobKind } from "@witnessai/schema";
import { getRedis } from "@/lib/redis";

declare global {
  var witnessRunsQueue: Queue<RunJobData> | undefined;
  var witnessRecordQueue: Queue<RecordJobData> | undefined;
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

/** Start a recording's browser on the worker (its own queue, so it never waits behind runs). */
export async function enqueueRecording(sessionId: string) {
  if (!globalThis.witnessRecordQueue) {
    globalThis.witnessRecordQueue = new Queue<RecordJobData>(RECORD_QUEUE, { connection: getRedis() });
  }
  await globalThis.witnessRecordQueue.add("record", { sessionId }, { jobId: sessionId, removeOnComplete: 20, removeOnFail: 20 });
}
