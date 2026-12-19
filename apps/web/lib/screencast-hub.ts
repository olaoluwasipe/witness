import { Redis } from "ioredis";
import { screencastChannel } from "@witnessai/schema";

type Listener = (jpeg: Buffer) => void;

type Hub = {
  subscriber: Redis;
  listeners: Map<string, Set<Listener>>;
};

declare global {
  var witnessScreencastHub: Hub | undefined;
}

/**
 * One Redis subscriber per server process, fanned out to every open frame stream. A channel is
 * subscribed while at least one viewer watches that run.
 */
function hub(): Hub {
  if (!globalThis.witnessScreencastHub) {
    const subscriber = new Redis(process.env.REDIS_URL ?? "redis://localhost:6379", {
      maxRetriesPerRequest: null,
    });
    const listeners = new Map<string, Set<Listener>>();
    subscriber.on("messageBuffer", (channel: Buffer, message: Buffer) => {
      for (const listener of listeners.get(channel.toString()) ?? []) {
        listener(message);
      }
    });
    subscriber.on("error", () => undefined);
    globalThis.witnessScreencastHub = { subscriber, listeners };
  }
  return globalThis.witnessScreencastHub;
}

/** Call `listener` with each frame the worker publishes for this run. Returns an unsubscribe. */
export async function watchScreencast(runId: string, listener: Listener) {
  const { subscriber, listeners } = hub();
  const channel = screencastChannel(runId);
  let set = listeners.get(channel);
  if (!set) {
    set = new Set();
    listeners.set(channel, set);
    await subscriber.subscribe(channel);
  }
  set.add(listener);

  return async () => {
    const current = listeners.get(channel);
    if (!current) {
      return;
    }
    current.delete(listener);
    if (current.size === 0) {
      listeners.delete(channel);
      await subscriber.unsubscribe(channel).catch(() => undefined);
    }
  };
}
