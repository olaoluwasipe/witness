import { prisma } from "@witnessai/db";
import { rollupSuiteStatus } from "@witnessai/schema";

export async function syncSuiteRunStatus(suiteRunId: string | null | undefined) {
  if (!suiteRunId) {
    return;
  }
  const runs = await prisma.run.findMany({
    where: { suiteRunId },
    select: { status: true, startedAt: true },
  });
  const status = rollupSuiteStatus(runs.map((run) => run.status));
  const startedAt = runs.map((run) => run.startedAt).find((value) => value) ?? undefined;
  const terminal = status === "passed" || status === "failed" || status === "cancelled";
  await prisma.suiteRun.update({
    where: { id: suiteRunId },
    data: {
      status,
      ...(startedAt ? { startedAt } : {}),
      finishedAt: terminal ? new Date() : null,
    },
  });
}
