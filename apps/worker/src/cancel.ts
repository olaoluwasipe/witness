import { Redis } from "ioredis";
import { runCancelKey } from "@witnessai/schema";

export class RunCancelledError extends Error {
  constructor() {
    super("Run cancelled");
    this.name = "RunCancelledError";
  }
}

export function createCancelWatch(runId: string) {
  const redis = new Redis(process.env.REDIS_URL ?? "redis://localhost:6379", {
    maxRetriesPerRequest: 1,
    lazyConnect: true,
  });
  let flagged = false;

  async function check() {
    if (flagged) {
      return true;
    }
    try {
      if (redis.status === "wait") {
        await redis.connect();
      }
      flagged = Boolean(await redis.get(runCancelKey(runId)));
    } catch {
      return flagged;
    }
    return flagged;
  }

  return {
    check,
    /** Disconnect but keep any cancel flag, for a run that is going back on the queue. */
    async dispose() {
      await redis.quit().catch(() => undefined);
    },
    async close() {
      await redis.del(runCancelKey(runId)).catch(() => undefined);
      await redis.quit().catch(() => undefined);
    },
  };
}
