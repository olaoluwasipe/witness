import { createHash } from "crypto";
import { NextResponse } from "next/server";
import { prisma } from "@witnessai/db";
import { z, ZodError } from "zod";
import { enqueueSpecRuns } from "@/lib/queue";
import { requireTarget } from "@/lib/auth";
import { accessResponse } from "@/lib/http";
import { loadBatchProgress } from "@/lib/suite-run";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const bodySchema = z.object({
  caseIds: z.array(z.string().min(1)).min(1).max(100),
});

/**
 * A workbench batch: queues the cases in order as one suite run (source "workbench", no
 * retries), so its progress lives on the server and a refreshed page can pick it up again.
 */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id: targetId } = await context.params;
  try {
    const body = bodySchema.parse(await request.json());
    const access = await requireTarget(targetId, "member");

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

    const created = await prisma.$transaction(async (tx) => {
      const suiteRun = await tx.suiteRun.create({
        data: {
          workspaceId: access.workspace.id,
          targetId,
          source: "workbench",
          retries: 0,
          requestHash: createHash("sha256").update(uniqueIds.join(",")).digest("hex"),
          status: "queued",
          createdById: access.user.id,
          createdByTokenId: access.apiTokenId,
        },
        select: { id: true },
      });
      // One at a time so createdAt keeps queue order for the progress list.
      const runs: Array<{ id: string; caseId: string; status: string }> = [];
      for (const testCase of ordered) {
        const run = await tx.run.create({
          data: {
            status: "queued",
            caseId: testCase.id,
            targetId,
            suiteRunId: suiteRun.id,
            specSnapshot: testCase.spec ?? undefined,
          },
          select: { id: true, status: true },
        });
        runs.push({ id: run.id, caseId: testCase.id, status: run.status });
      }
      return { suiteRunId: suiteRun.id, runs };
    });
    await enqueueSpecRuns(created.runs.map((run) => run.id));

    return NextResponse.json(created);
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

/** Your newest workbench batch on this product that is still queued or running, or null. */
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id: targetId } = await context.params;
    const access = await requireTarget(targetId, "member");
    const active = await prisma.suiteRun.findFirst({
      where: {
        targetId: access.target.id,
        createdById: access.user.id,
        source: "workbench",
        status: { in: ["queued", "running"] },
      },
      orderBy: { createdAt: "desc" },
      select: { id: true },
    });
    return NextResponse.json(
      { batch: active ? await loadBatchProgress(active.id) : null },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return accessResponse(error) ?? NextResponse.json({ error: "Could not load the batch" }, { status: 500 });
  }
}
