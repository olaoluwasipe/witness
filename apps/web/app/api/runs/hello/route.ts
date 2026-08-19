import { NextResponse } from "next/server";
import { prisma } from "@witnessai/db";
import { enqueueHelloRun } from "@/lib/queue";
import { requireAccess } from "@/lib/auth";
import { accessResponse } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST() {
  try {
    const access = await requireAccess({ minRole: "member" });
    const hello = await prisma.target.findFirst({
      where: { workspaceId: access.workspace.id, name: "Hello fixture" },
      select: { id: true },
    });
    const run = await prisma.run.create({
      data: { status: "queued", targetId: hello?.id },
    });
    await enqueueHelloRun(run.id);
    return NextResponse.json({ id: run.id, status: run.status });
  } catch (error) {
    return accessResponse(error) ?? NextResponse.json({ error: "Could not start hello run" }, { status: 400 });
  }
}
