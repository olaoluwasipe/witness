import { screencastLatestKey } from "@witnessai/schema";
import { getRedis } from "@/lib/redis";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const jpeg = await getRedis().getBuffer(screencastLatestKey(id));
  if (!jpeg || jpeg.length === 0) {
    return new Response(null, { status: 204 });
  }
  return new Response(new Uint8Array(jpeg), {
    headers: {
      "Content-Type": "image/jpeg",
      "Cache-Control": "no-store",
    },
  });
}
