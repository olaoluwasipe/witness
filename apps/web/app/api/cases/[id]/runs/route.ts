import { NextResponse } from "next/server";
import { prisma } from "@witnessai/db";
import { enqueueSpecRun } from "@/lib/queue";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id: caseId } = await context.params;
  const testCase = await prisma.case.findUnique({
    where: { id: caseId },
    include: { target: true },
  });
  if (!testCase) {
    return NextResponse.json({ error: "Case not found" }, { status: 404 });
  }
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
}
