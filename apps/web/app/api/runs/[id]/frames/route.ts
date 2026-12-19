import { screencastLatestKey } from "@witnessai/schema";
import { getRedis } from "@/lib/redis";
import { requireRun } from "@/lib/auth";
import { accessResponse } from "@/lib/http";
import { watchScreencast } from "@/lib/screencast-hub";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const HEARTBEAT_MS = 15_000;
const LIVE = new Set(["queued", "running"]);

/**
 * Live browser frames as Server-Sent Events: one connection and one access check per viewer,
 * instead of a polled request every 120 ms. Each `frame` event is a base64 JPEG; `end` means
 * the run's browser closed (or the run is already over).
 */
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  let runId: string;
  let status: string;
  try {
    const { id } = await context.params;
    const { run } = await requireRun(id, "viewer");
    runId = run.id;
    status = run.status;
  } catch (error) {
    return accessResponse(error) ?? new Response(null, { status: 400 });
  }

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
      if (!LIVE.has(status)) {
        send("event: end\ndata: \n\n");
        await close();
        return;
      }

      unsubscribe = await watchScreencast(runId, (jpeg) => {
        if (jpeg.length === 0) {
          send("event: end\ndata: \n\n");
          void close();
          return;
        }
        sendFrame(jpeg);
      });

      const latest = await getRedis().getBuffer(screencastLatestKey(runId)).catch(() => null);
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
