import { requireRun } from "@/lib/auth";
import { accessResponse } from "@/lib/http";
import { screencastResponse } from "@/lib/screencast-sse";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const LIVE = new Set(["queued", "running"]);

/** Live browser frames for a run (one connection and one access check per viewer). */
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const { run } = await requireRun(id, "viewer");
    return screencastResponse(request, run.id, LIVE.has(run.status));
  } catch (error) {
    return accessResponse(error) ?? new Response(null, { status: 400 });
  }
}
