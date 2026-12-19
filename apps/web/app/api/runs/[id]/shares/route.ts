import { NextResponse } from "next/server";
import { z, ZodError } from "zod";
import { requireRun } from "@/lib/auth";
import { accessResponse } from "@/lib/http";
import { createRunShare, isShareDays, listRunShares, ShareError } from "@/lib/run-share";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const createSchema = z.object({
  days: z.number().refine(isShareDays, "Links last 1, 7, or 30 days").default(7),
});

/** Active (unexpired, unrevoked) links for a run. Members only, since they can revoke them. */
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const { run } = await requireRun(id, "member");
    return NextResponse.json({ shares: await listRunShares(run.id) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return accessResponse(error) ?? NextResponse.json({ error: "Could not load share links" }, { status: 400 });
  }
}

/** Create a read-only link to this run. The URL is shown once; Witness keeps only its hash. */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const access = await requireRun(id, "member");
    const body = createSchema.parse(await request.json().catch(() => ({})));
    const share = await createRunShare({
      runId: access.run.id,
      runStatus: access.run.status,
      userId: access.user.id,
      days: body.days,
    });
    return NextResponse.json(
      { id: share.id, url: share.url, expiresAt: share.expiresAt, createdAt: share.createdAt },
      { status: 201, headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    const denied = accessResponse(error);
    if (denied) {
      return denied;
    }
    if (error instanceof ShareError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    if (error instanceof ZodError) {
      return NextResponse.json({ error: error.issues[0]?.message ?? "Invalid share" }, { status: 400 });
    }
    return NextResponse.json({ error: "Could not create a share link" }, { status: 400 });
  }
}
