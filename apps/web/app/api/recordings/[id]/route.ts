import { NextResponse } from "next/server";
import { recordCommandSchema, recordCommandsKey, recordEventsKey, type RecordEvent } from "@witnessai/schema";
import { ZodError } from "zod";
import { requireRecording } from "@/lib/auth";
import { accessResponse } from "@/lib/http";
import { getRedis } from "@/lib/redis";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Recorded events from index `after` on (steps, options, errors, status). */
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const { recording } = await requireRecording(id);
    const after = Math.max(0, Number.parseInt(new URL(request.url).searchParams.get("after") ?? "0", 10) || 0);
    const raw = await getRedis().lrange(recordEventsKey(recording.id), after, -1);
    const events = raw.map((item) => JSON.parse(item) as RecordEvent);
    return NextResponse.json(
      { events, next: after + events.length, ended: recording.ended },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return accessResponse(error) ?? NextResponse.json({ error: "Could not read the recording" }, { status: 500 });
  }
}

/** Send one action (click, type, press, choose, goto, check, scroll, stop) to the browser. */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const { recording } = await requireRecording(id);
    if (recording.ended) {
      return NextResponse.json({ error: "This recording has ended" }, { status: 409 });
    }
    const command = recordCommandSchema.parse(await request.json());
    const key = recordCommandsKey(recording.id);
    await getRedis().multi().rpush(key, JSON.stringify(command)).expire(key, 60 * 60).exec();
    return NextResponse.json({ queued: true });
  } catch (error) {
    const denied = accessResponse(error);
    if (denied) {
      return denied;
    }
    if (error instanceof ZodError) {
      return NextResponse.json({ error: "Unknown action" }, { status: 400 });
    }
    return NextResponse.json({ error: "Could not send that action" }, { status: 500 });
  }
}

/** Close the recording's browser. */
export async function DELETE(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const { recording } = await requireRecording(id);
    if (!recording.ended) {
      await getRedis().rpush(recordCommandsKey(recording.id), JSON.stringify({ type: "stop" }));
    }
    return NextResponse.json({ stopped: true });
  } catch (error) {
    return accessResponse(error) ?? NextResponse.json({ error: "Could not stop the recording" }, { status: 500 });
  }
}
