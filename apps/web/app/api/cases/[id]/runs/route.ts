import { NextResponse } from "next/server";
import { prisma } from "@witnessai/db";
import { enqueueSpecRun } from "@/lib/queue";
import { requireCase } from "@/lib/auth";
import { accessResponse } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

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
