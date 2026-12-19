import { Redis } from "ioredis";
import type { Page } from "playwright";
import { screencastChannel, screencastLatestKey } from "@witnessai/schema";

const MIN_FRAME_GAP_MS = 80;

type ScreencastFrame = {
  data: string;
  sessionId: number;
};

export async function startScreencast(page: Page, runId: string) {
  const redis = new Redis(process.env.REDIS_URL ?? "redis://localhost:6379", {
    maxRetriesPerRequest: 1,
    lazyConnect: true,
  });

  try {
    await redis.connect();
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Page.startScreencast", {
      format: "jpeg",
      quality: 55,
      maxWidth: 1440,
      maxHeight: 900,
      everyNthFrame: 1,
    });

    const latestKey = screencastLatestKey(runId);
    const channel = screencastChannel(runId);
    let lastSent = 0;

    cdp.on("Page.screencastFrame", (event: ScreencastFrame) => {
      void cdp
        .send("Page.screencastFrameAck", { sessionId: event.sessionId })
        .catch(() => undefined);

      const now = Date.now();
      if (now - lastSent < MIN_FRAME_GAP_MS) {
        return;
      }
      lastSent = now;

      const jpeg = Buffer.from(event.data, "base64");
      // Latest frame for viewers who connect mid-run; the publish streams to those watching.
      void redis.set(latestKey, jpeg, "EX", 45).catch(() => undefined);
      void redis.publish(channel, jpeg).catch(() => undefined);
    });

    return async () => {
      await cdp.send("Page.stopScreencast").catch(() => undefined);
      await redis.del(latestKey).catch(() => undefined);
      // An empty message tells open streams the run's browser is gone.
      await redis.publish(channel, Buffer.alloc(0)).catch(() => undefined);
      await redis.quit().catch(() => undefined);
    };
  } catch {
    await redis.quit().catch(() => undefined);
    return async () => undefined;
  }
}
