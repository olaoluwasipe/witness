import { NextResponse } from "next/server";
import { prisma } from "@witnessai/db";
import { runCancelKey } from "@witnessai/schema";
import { cancelQueuedRun } from "@/lib/queue";
import { requireSuiteRun } from "@/lib/auth";
import { accessResponse } from "@/lib/http";
import { getRedis } from "@/lib/redis";
import { loadSuiteRun, serializeSuiteRun, syncSuiteRunStatus } from "@/lib/suite-run";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const TERMINAL = new Set(["passed", "failed", "error", "cancelled"]);

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params;
    const { suiteRun } = await requireSuiteRun(id, "member");
    const runs = await prisma.run.findMany({
      where: { suiteRunId: suiteRun.id },
      select: { id: true, status: true, problemNote: true },
    });

    const redis = getRedis();
    for (const run of runs) {
      if (TERMINAL.has(run.status)) {
        continue;
      }
      await redis.set(runCancelKey(run.id), "1", "EX", 3600);
      await cancelQueuedRun(run.id).catch(() => undefined);
      await prisma.run.update({
        where: { id: run.id },
        data: {
          status: "cancelled",
          finishedAt: new Date(),
          problemNote: run.problemNote ?? "Stopped",
        },
      });
    }

    await syncSuiteRunStatus(suiteRun.id);
    const loaded = await loadSuiteRun(suiteRun.id);
    if (!loaded) {
      return NextResponse.json({ error: "Suite run not found" }, { status: 404 });
    }
    return NextResponse.json({ ...serializeSuiteRun(loaded), cancelled: true });
  } catch (error) {
    return accessResponse(error) ?? NextResponse.json({ error: "Could not stop the suite run" }, { status: 400 });
  }
}
