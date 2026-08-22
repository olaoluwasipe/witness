import { randomBytes } from "node:crypto";
import { Redis } from "ioredis";
import { personaLockKey, personaSlug } from "@witnessai/schema";
import { RunCancelledError } from "./cancel.js";

const LOCK_TTL_MS = 20 * 60 * 1000;
const WAIT_MS = 250;

const RELEASE = `
if redis.call("get", KEYS[1]) == ARGV[1] then
  return redis.call("del", KEYS[1])
end
return 0
`;

export async function acquirePersonaLock(
  targetId: string,
  persona: string,
  cancel: { check: () => Promise<boolean> },
) {
  const redis = new Redis(process.env.REDIS_URL ?? "redis://localhost:6379", {
    maxRetriesPerRequest: 1,
    lazyConnect: true,
  });
  const key = personaLockKey(targetId, personaSlug(persona));
  const token = randomBytes(16).toString("hex");

  if (redis.status === "wait") {
    await redis.connect();
  }

  while (!(await redis.set(key, token, "PX", LOCK_TTL_MS, "NX"))) {
    if (await cancel.check()) {
      await redis.quit().catch(() => undefined);
      throw new RunCancelledError();
    }
    await new Promise((resolve) => setTimeout(resolve, WAIT_MS));
  }

  return {
    async release() {
      await redis.eval(RELEASE, 1, key, token).catch(() => undefined);
      await redis.quit().catch(() => undefined);
    },
  };
}
