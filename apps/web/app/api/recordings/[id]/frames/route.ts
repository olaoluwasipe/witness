import { recordScreencastId } from "@witnessai/schema";
import { requireRecording } from "@/lib/auth";
import { accessResponse } from "@/lib/http";
import { screencastResponse } from "@/lib/screencast-sse";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Live frames of a recording's browser, for the person recording. */
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const { recording } = await requireRecording(id);
    return screencastResponse(request, recordScreencastId(recording.id), !recording.ended);
  } catch (error) {
    return accessResponse(error) ?? new Response(null, { status: 400 });
  }
}
