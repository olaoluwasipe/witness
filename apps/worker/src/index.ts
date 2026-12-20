import { writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import "./env.js";
import { DelayedError, Queue, Worker } from "bullmq";
import { Redis } from "ioredis";
import { prisma } from "@witnessai/db";
import { RUNS_QUEUE, type RunJobData } from "@witnessai/schema";
import { runSpec } from "./spec-run.js";
import { startReaper } from "./reaper.js";
import { startFileCleanup } from "./file-cleanup.js";
import { closeAllBrowsers } from "./browser-pool.js";
import { closePersonaLocks } from "./persona-lock.js";
import { setRetryQueue } from "./suite-run.js";
import { startScheduler } from "./scheduler.js";
import { startRecorder } from "./recorder.js";

function workerConcurrency() {
  const parsed = Number.parseInt(process.env.WITNESS_WORKER_CONCURRENCY ?? "1", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
}

const connection = new Redis(process.env.REDIS_URL ?? "redis://localhost:6379", {
  maxRetriesPerRequest: null,
});

const concurrency = workerConcurrency();

// How long a run whose saved login is busy waits before it is tried again.
const PERSONA_RETRY_MS = 1_500;

const worker = new Worker<RunJobData>(
  RUNS_QUEUE,
  async (job, token) => {
    if (job.data.kind !== "spec" && job.data.kind !== "hello") {
      throw new Error(`Unsupported job kind: ${String(job.data.kind)}`);
    }
    const outcome = await runSpec(job.data.runId);
    if (outcome === "deferred") {
      // Free this slot for runs that can start now; the run stays queued.
      await job.moveToDelayed(Date.now() + PERSONA_RETRY_MS, token);
      throw new DelayedError();
    }
  },
  { connection, concurrency },
);

const sweepQueue = new Queue<RunJobData>(RUNS_QUEUE, { connection });
setRetryQueue(sweepQueue);
const stopReaper = startReaper(sweepQueue);
const stopScheduler = startScheduler(sweepQueue);
const stopFileCleanup = startFileCleanup();

// For container health checks: the file's age says whether this process is still alive.
const HEARTBEAT_FILE = process.env.WITNESS_HEARTBEAT_FILE ?? join(tmpdir(), "witness-worker-heartbeat");
const beat = () => void writeFile(HEARTBEAT_FILE, new Date().toISOString()).catch(() => undefined);
beat();
const heartbeat = setInterval(beat, 30_000);
const recorder = startRecorder(connection);

worker.on("completed", (job) => {
  console.log(`run completed: ${job.data.runId}`);
});

worker.on("failed", (job, error) => {
  console.error(`run failed: ${job?.data.runId ?? "unknown"}`, error);
});

async function shutdown() {
  stopReaper();
  stopScheduler();
  stopFileCleanup();
  clearInterval(heartbeat);
  await worker.close();
  await recorder.close();
  await sweepQueue.close();
  await closeAllBrowsers();
  await closePersonaLocks();
  await connection.quit();
  await prisma.$disconnect();
  process.exit(0);
}

process.on("SIGINT", () => void shutdown());
process.on("SIGTERM", () => void shutdown());

console.log(`WitnessAI worker listening on queue ${RUNS_QUEUE} (concurrency ${concurrency})`);
