import { NextResponse } from "next/server";
import { prisma } from "@witnessai/db";
import { runCancelKey } from "@witnessai/schema";
import { cancelQueuedRun } from "@/lib/queue";
import { getRedis } from "@/lib/redis";
import { requireRun } from "@/lib/auth";
import { accessResponse } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params;
    const { run } = await requireRun(id, "member");

    if (["passed", "failed", "error", "cancelled"].includes(run.status)) {
      return NextResponse.json({ id: run.id, status: run.status, cancelled: run.status === "cancelled" });
    }

    await getRedis().set(runCancelKey(id), "1", "EX", 3600);
    await cancelQueuedRun(id).catch(() => undefined);

    const updated = await prisma.run.update({
      where: { id },
      data: {
        status: "cancelled",
        finishedAt: new Date(),
        problemNote: run.problemNote ?? "Stopped",
      },
    });

    return NextResponse.json({ id: updated.id, status: updated.status, cancelled: true });
  } catch (error) {
    return accessResponse(error) ?? NextResponse.json({ error: "Could not stop the run" }, { status: 400 });
  }
}
