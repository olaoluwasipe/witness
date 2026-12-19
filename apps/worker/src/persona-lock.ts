import { randomBytes } from "node:crypto";
import { Redis } from "ioredis";
import { personaLockKey, personaSlug } from "@witnessai/schema";

const LOCK_TTL_MS = 20 * 60 * 1000;

const RELEASE = `
if redis.call("get", KEYS[1]) == ARGV[1] then
  return redis.call("del", KEYS[1])
end
return 0
`;

let shared: Redis | null = null;

function lockRedis() {
  if (!shared) {
    shared = new Redis(process.env.REDIS_URL ?? "redis://localhost:6379", { maxRetriesPerRequest: 1 });
    shared.on("error", () => undefined);
  }
  return shared;
}

export type PersonaLock = { release: () => Promise<void> };

/**
 * One saved login runs one case at a time on a product (sessions would trample each other).
 * This tries once and returns null if another run holds it; the caller puts the job back on
 * the queue instead of holding a worker slot while it waits.
 */
export async function tryAcquirePersonaLock(targetId: string, persona: string): Promise<PersonaLock | null> {
  const redis = lockRedis();
  const key = personaLockKey(targetId, personaSlug(persona));
  const token = randomBytes(16).toString("hex");
  const acquired = await redis.set(key, token, "PX", LOCK_TTL_MS, "NX");
  if (!acquired) {
    return null;
  }
  return {
    async release() {
      await redis.eval(RELEASE, 1, key, token).catch(() => undefined);
    },
  };
}

export async function closePersonaLocks() {
  await shared?.quit().catch(() => undefined);
  shared = null;
}
