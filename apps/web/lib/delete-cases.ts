import { prisma } from "@witnessai/db";
import { catalogStorageKeys, runCancelKey } from "@witnessai/schema";
import { cancelQueuedRun } from "@/lib/queue";
import { getRedis } from "@/lib/redis";
import { deleteObject, listObjectNames } from "@/lib/s3";

const ACTIVE = new Set(["queued", "running"]);

async function purgeRuns(
  runs: Array<{ id: string; status: string; artifacts: Array<{ s3Key: string }> }>,
) {
  const redis = getRedis();
  for (const run of runs) {
    if (ACTIVE.has(run.status)) {
      await redis.set(runCancelKey(run.id), "1", "EX", 3600);
      await cancelQueuedRun(run.id).catch(() => undefined);
    }
    const keys = new Set(run.artifacts.map((artifact) => artifact.s3Key));
    for (const key of await listObjectNames(`runs/${run.id}/`)) {
      keys.add(key);
    }
    await Promise.all([...keys].map((key) => deleteObject(key).catch(() => undefined)));
  }
  if (runs.length > 0) {
    await prisma.run.deleteMany({ where: { id: { in: runs.map((run) => run.id) } } });
  }
}

export async function deleteCaseTree(caseId: string) {
  const runs = await prisma.run.findMany({
    where: { caseId },
    select: { id: true, status: true, artifacts: { select: { s3Key: true } } },
  });
  await purgeRuns(runs);
  await prisma.case.delete({ where: { id: caseId } });
  return { runs: runs.length };
}

export async function deleteProductCaseTree(targetId: string) {
  const cases = await prisma.case.findMany({
    where: { targetId },
    select: { id: true },
  });
  const caseIds = cases.map((item) => item.id);
  const runs = await prisma.run.findMany({
    where: {
      OR: [{ targetId }, ...(caseIds.length > 0 ? [{ caseId: { in: caseIds } }] : [])],
    },
    select: { id: true, status: true, artifacts: { select: { s3Key: true } } },
  });
  await purgeRuns(runs);
  await prisma.suiteRun.deleteMany({ where: { targetId } });
  const deleted = await prisma.case.deleteMany({ where: { targetId } });
  return { cases: deleted.count, runs: runs.length };
}

/**
 * Delete a product and everything it owns: cases, runs (cancelling live ones), suite runs,
 * run artifacts, saved logins, and uploaded files. Objects go first, then rows, so a failure
 * part way leaves the product in place to delete again rather than orphaned files.
 */
export async function deleteProductTree(target: { id: string; loginRecipe: unknown }) {
  const removed = await deleteProductCaseTree(target.id);
  const keys = new Set<string>(catalogStorageKeys(target.loginRecipe));
  for (const key of await listObjectNames(`targets/${target.id}/`)) {
    keys.add(key);
  }
  await Promise.all([...keys].map((key) => deleteObject(key).catch(() => undefined)));
  await prisma.target.delete({ where: { id: target.id } });
  return { ...removed, objects: keys.size };
}
