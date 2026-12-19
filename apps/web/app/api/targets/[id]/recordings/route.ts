import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { prisma } from "@witnessai/db";
import { RECORD_MAX_MS, recordSessionKey } from "@witnessai/schema";
import { z, ZodError } from "zod";
import { requireTarget } from "@/lib/auth";
import { accessResponse } from "@/lib/http";
import { enqueueRecording } from "@/lib/queue";
import { getRedis } from "@/lib/redis";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const bodySchema = z.object({
  route: z.string().trim().min(1).max(2000).default("/"),
  persona: z.string().trim().max(200).optional(),
  viewport: z.string().trim().max(100).optional(),
  /** Re-record a saved case: replay its steps before `fromStepId` (omit for all), then record. */
  caseId: z.string().uuid().optional(),
  fromStepId: z.string().trim().min(1).max(100).nullable().optional(),
});

/** Members: open a browser on the worker to record a case by clicking. */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const access = await requireTarget(id, "member");
    const body = bodySchema.parse(await request.json().catch(() => ({})));
    if (body.caseId) {
      const owned = await prisma.case.findFirst({
        where: { id: body.caseId, targetId: access.target.id },
        select: { id: true },
      });
      if (!owned) {
        return NextResponse.json({ error: "Case not found on this product" }, { status: 404 });
      }
    }
    const sessionId = randomUUID();
    const key = recordSessionKey(sessionId);
    await getRedis()
      .multi()
      .hset(key, {
        targetId: access.target.id,
        workspaceId: access.workspace.id,
        userId: access.user.id,
        route: body.route,
        persona: body.persona ?? "",
        viewport: body.viewport ?? "",
        caseId: body.caseId ?? "",
        fromStepId: body.caseId ? (body.fromStepId ?? "") : "",
        createdAt: new Date().toISOString(),
      })
      .pexpire(key, RECORD_MAX_MS + 60 * 60_000)
      .exec();
    await enqueueRecording(sessionId);
    return NextResponse.json({ id: sessionId }, { status: 201 });
  } catch (error) {
    const denied = accessResponse(error);
    if (denied) {
      return denied;
    }
    if (error instanceof ZodError) {
      return NextResponse.json({ error: error.issues[0]?.message ?? "Invalid recording" }, { status: 400 });
    }
    return NextResponse.json({ error: "Could not start recording" }, { status: 500 });
  }
}
