import { NextResponse } from "next/server";
import { prisma } from "@witnessai/db";
import { z, ZodError } from "zod";
import { enqueueSpecRuns } from "@/lib/queue";
import { requireTarget } from "@/lib/auth";
import { accessResponse } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const bodySchema = z.object({
  caseIds: z.array(z.string().min(1)).min(1).max(100),
});

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id: targetId } = await context.params;
  try {
    const body = bodySchema.parse(await request.json());
    await requireTarget(targetId, "member");

    const uniqueIds = [...new Set(body.caseIds)];
    const cases = await prisma.case.findMany({
      where: { id: { in: uniqueIds }, targetId },
      select: { id: true, spec: true },
    });
    if (cases.length !== uniqueIds.length) {
      return NextResponse.json({ error: "One or more cases are not on this product" }, { status: 400 });
    }
    const order = new Map(uniqueIds.map((caseId, index) => [caseId, index]));
    const ordered = [...cases].sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));

    const created = await prisma.run.createManyAndReturn({
      data: ordered.map((testCase) => ({
        status: "queued",
        caseId: testCase.id,
        targetId,
        specSnapshot: testCase.spec ?? undefined,
      })),
      select: { id: true, caseId: true, status: true },
    });
    const runByCase = new Map(created.map((run) => [run.caseId, run]));
    const runs = ordered.flatMap((testCase) => {
      const run = runByCase.get(testCase.id);
      return run ? [{ id: run.id, caseId: testCase.id, status: run.status }] : [];
    });
    await enqueueSpecRuns(runs.map((run) => run.id));

    return NextResponse.json({ runs });
  } catch (error) {
    const denied = accessResponse(error);
    if (denied) {
      return denied;
    }
    if (error instanceof ZodError) {
      return NextResponse.json({ error: error.issues[0]?.message ?? "Choose cases to run" }, { status: 400 });
    }
    const message = error instanceof Error ? error.message : "Could not start runs";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
