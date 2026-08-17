import { Redis } from "ioredis";

declare global {
  var witnessRedis: Redis | undefined;
}

export function getRedis() {
  if (!globalThis.witnessRedis) {
    globalThis.witnessRedis = new Redis(process.env.REDIS_URL ?? "redis://localhost:6379", {
      maxRetriesPerRequest: 1,
    });
  }
  return globalThis.witnessRedis;
}
