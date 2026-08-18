import { NextResponse } from "next/server";
import { prisma } from "@witnessai/db";
import { runCancelKey } from "@witnessai/schema";
import { cancelQueuedRun } from "@/lib/queue";
import { getRedis } from "@/lib/redis";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const run = await prisma.run.findUnique({ where: { id } });
  if (!run) {
    return NextResponse.json({ error: "Run not found" }, { status: 404 });
  }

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
}
