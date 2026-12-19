import { randomBytes } from "node:crypto";
import { Redis } from "ioredis";
import { personaLockKey, personaSlug } from "@witnessai/schema";

// Short TTL renewed while the run is alive: a crashed run stops renewing, and the login frees
// itself within LOCK_TTL_MS instead of blocking that persona for the length of a long timeout.
const LOCK_TTL_MS = 60 * 1000;
const RENEW_EVERY_MS = 20 * 1000;

const RELEASE = `
if redis.call("get", KEYS[1]) == ARGV[1] then
  return redis.call("del", KEYS[1])
end
return 0
`;

const RENEW = `
if redis.call("get", KEYS[1]) == ARGV[1] then
  return redis.call("pexpire", KEYS[1], ARGV[2])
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
  const renew = setInterval(() => {
    void redis
      .eval(RENEW, 1, key, token, String(LOCK_TTL_MS))
      .then((renewed) => {
        if (renewed === 0) {
          console.warn(`persona lock ${key} was lost while its run was still going`);
        }
      })
      .catch(() => undefined);
  }, RENEW_EVERY_MS);
  renew.unref();

  return {
    async release() {
      clearInterval(renew);
      await redis.eval(RELEASE, 1, key, token).catch(() => undefined);
    },
  };
}

export async function closePersonaLocks() {
  await shared?.quit().catch(() => undefined);
  shared = null;
}
