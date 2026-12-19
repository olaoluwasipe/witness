import { screencastLatestKey } from "@witnessai/schema";
import { getRedis } from "@/lib/redis";
import { watchScreencast } from "@/lib/screencast-hub";

const HEARTBEAT_MS = 15_000;

/**
 * Live browser frames as Server-Sent Events: each `frame` event is a base64 JPEG; `end` means
 * the browser closed (or `live` was false). Shared by runs and recordings.
 */
export function screencastResponse(request: Request, streamId: string, live: boolean) {
  const encoder = new TextEncoder();
  let cleanup: (() => Promise<void>) | null = null;

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false;
      const send = (text: string) => {
        if (!closed) {
          controller.enqueue(encoder.encode(text));
        }
      };
      const sendFrame = (jpeg: Buffer) => send(`event: frame\ndata: ${jpeg.toString("base64")}\n\n`);

      let unsubscribe: (() => Promise<void>) | null = null;
      const heartbeat = setInterval(() => send(": keep-alive\n\n"), HEARTBEAT_MS);
      const close = async () => {
        if (closed) {
          return;
        }
        closed = true;
        clearInterval(heartbeat);
        request.signal.removeEventListener("abort", onAbort);
        await unsubscribe?.().catch(() => undefined);
        try {
          controller.close();
        } catch {
          /* already closed by the client */
        }
      };
      const onAbort = () => void close();
      cleanup = close;
      request.signal.addEventListener("abort", onAbort);

      // Reconnect slowly if the connection drops; frames resume from the next one.
      send("retry: 1000\n\n");
      if (!live) {
        send("event: end\ndata: \n\n");
        await close();
        return;
      }

      unsubscribe = await watchScreencast(streamId, (jpeg) => {
        if (jpeg.length === 0) {
          send("event: end\ndata: \n\n");
          void close();
          return;
        }
        sendFrame(jpeg);
      });

      const latest = await getRedis().getBuffer(screencastLatestKey(streamId)).catch(() => null);
      if (latest && latest.length > 0) {
        sendFrame(latest);
      }
    },
    async cancel() {
      await cleanup?.();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-store, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
