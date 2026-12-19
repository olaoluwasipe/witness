import { NextResponse } from "next/server";
import { presignGet } from "@/lib/s3";
import { sharedRunThumbnailKey } from "@/lib/run-share";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Public, by share token: redirects to a fresh signed URL for the run's key screenshot, so an
 * image in a pull-request comment keeps loading for as long as the link lives.
 */
export async function GET(_request: Request, context: { params: Promise<{ token: string }> }) {
  const { token } = await context.params;
  const key = await sharedRunThumbnailKey(token).catch(() => null);
  if (!key) {
    return NextResponse.json({ error: "Not available" }, { status: 404, headers: { "Cache-Control": "no-store" } });
  }
  return NextResponse.redirect(await presignGet(key), {
    status: 302,
    headers: { "Cache-Control": "private, max-age=300", "Referrer-Policy": "no-referrer" },
  });
}
