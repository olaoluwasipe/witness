import { NextResponse } from "next/server";
import { prisma } from "@witnessai/db";
import { enqueueSpecRun } from "@/lib/queue";
import { requireCase } from "@/lib/auth";
import { accessResponse } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The case's recent runs, newest first, for its pass-rate history. `?take=` up to 100 (default 30). */
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id: caseId } = await context.params;
    const { testCase } = await requireCase(caseId, "viewer");
    const take = Math.min(100, Math.max(1, Number(new URL(request.url).searchParams.get("take")) || 30));
    const runs = await prisma.run.findMany({
      where: { caseId: testCase.id },
      orderBy: { createdAt: "desc" },
      take,
      select: { id: true, status: true, createdAt: true, attempt: true, retryOfId: true },
    });
    return NextResponse.json({
      runs: runs.map((run) => ({ ...run, createdAt: run.createdAt.toISOString() })),
    });
  } catch (error) {
    return accessResponse(error) ?? NextResponse.json({ error: "Could not load runs" }, { status: 500 });
  }
}

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id: caseId } = await context.params;
    const { testCase } = await requireCase(caseId, "member");
    if (!testCase.targetId) {
      return NextResponse.json({ error: "Case is not attached to a product" }, { status: 400 });
    }

    const run = await prisma.run.create({
      data: {
        status: "queued",
        caseId: testCase.id,
        targetId: testCase.targetId,
        specSnapshot: testCase.spec ?? undefined,
      },
    });
    await enqueueSpecRun(run.id);
    return NextResponse.json({ id: run.id, status: run.status });
  } catch (error) {
    return accessResponse(error) ?? NextResponse.json({ error: "Could not start run" }, { status: 400 });
  }
}
