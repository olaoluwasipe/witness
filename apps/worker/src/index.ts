import "./env.js";
import { Queue, Worker } from "bullmq";
import { Redis } from "ioredis";
import { prisma } from "@witnessai/db";
import { RUNS_QUEUE, type RunJobData } from "@witnessai/schema";
import { runSpec } from "./spec-run.js";
import { startReaper } from "./reaper.js";
import { closeAllBrowsers } from "./browser-pool.js";

function workerConcurrency() {
  const parsed = Number.parseInt(process.env.WITNESS_WORKER_CONCURRENCY ?? "1", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
}

const connection = new Redis(process.env.REDIS_URL ?? "redis://localhost:6379", {
  maxRetriesPerRequest: null,
});

const concurrency = workerConcurrency();

const worker = new Worker<RunJobData>(
  RUNS_QUEUE,
  async (job) => {
    if (job.data.kind !== "spec" && job.data.kind !== "hello") {
      throw new Error(`Unsupported job kind: ${String(job.data.kind)}`);
    }
    await runSpec(job.data.runId);
  },
  { connection, concurrency },
);

const sweepQueue = new Queue<RunJobData>(RUNS_QUEUE, { connection });
const stopReaper = startReaper(sweepQueue);

worker.on("completed", (job) => {
  console.log(`run completed: ${job.data.runId}`);
});

worker.on("failed", (job, error) => {
  console.error(`run failed: ${job?.data.runId ?? "unknown"}`, error);
});

async function shutdown() {
  stopReaper();
  await worker.close();
  await sweepQueue.close();
  await closeAllBrowsers();
  await connection.quit();
  await prisma.$disconnect();
  process.exit(0);
}

process.on("SIGINT", () => void shutdown());
process.on("SIGTERM", () => void shutdown());

console.log(`WitnessAI worker listening on queue ${RUNS_QUEUE} (concurrency ${concurrency})`);
