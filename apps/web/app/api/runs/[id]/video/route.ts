import { NextResponse } from "next/server";
import { prisma } from "@witnessai/db";
import { requireRun } from "@/lib/auth";
import { accessResponse } from "@/lib/http";
import { getObjectStream } from "@/lib/s3";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The run's video from Witness's own address, so the guide can draw its frames onto a canvas to
 * make GIFs (a canvas refuses frames from another origin without CORS on the bucket). Supports
 * Range requests, which video players use to seek.
 */
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const { run } = await requireRun(id, "viewer");
    const video = await prisma.artifact.findFirst({ where: { runId: run.id, kind: "video" }, select: { s3Key: true } });
    if (!video) {
      return NextResponse.json({ error: "This run has no video" }, { status: 404 });
    }
    const range = request.headers.get("range");
    const object = await getObjectStream(video.s3Key, range && /^bytes=\d*-\d*$/.test(range) ? range : null);
    if (!object.body) {
      return NextResponse.json({ error: "This run has no video" }, { status: 404 });
    }
    const headers = new Headers({
      "Content-Type": object.contentType,
      "Accept-Ranges": "bytes",
      "Cache-Control": "private, max-age=3600",
    });
    if (object.contentLength !== null) headers.set("Content-Length", String(object.contentLength));
    if (object.contentRange) headers.set("Content-Range", object.contentRange);
    return new Response(object.body, { status: object.contentRange ? 206 : 200, headers });
  } catch (error) {
    if ((error as { name?: string })?.name === "InvalidRange") {
      return new Response(null, { status: 416 });
    }
    return accessResponse(error) ?? NextResponse.json({ error: "Could not load the video" }, { status: 500 });
  }
}
