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
    // Chrome sends a frame only when the page changes, so a frame skipped for coming too soon may
    // be the page's final look (a dropdown closing just after an option is picked). Keep the
    // newest skipped frame and send it once the gap has passed.
    let pending: string | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const send = (data: string) => {
      lastSent = Date.now();
      const jpeg = Buffer.from(data, "base64");
      // Latest frame for viewers who connect mid-run; the publish streams to those watching.
      void redis.set(latestKey, jpeg, "EX", 45).catch(() => undefined);
      void redis.publish(channel, jpeg).catch(() => undefined);
    };

    cdp.on("Page.screencastFrame", (event: ScreencastFrame) => {
      void cdp
        .send("Page.screencastFrameAck", { sessionId: event.sessionId })
        .catch(() => undefined);

      const wait = MIN_FRAME_GAP_MS - (Date.now() - lastSent);
      if (wait <= 0 && !timer) {
        send(event.data);
        return;
      }
      pending = event.data;
      timer ??= setTimeout(() => {
        timer = null;
        if (pending) {
          const data = pending;
          pending = null;
          send(data);
        }
      }, Math.max(wait, 0));
    });

    return async () => {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      pending = null;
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
