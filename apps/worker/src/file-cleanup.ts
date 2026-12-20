import { prisma, Prisma } from "@witnessai/db";
import { CLEANABLE_ARTIFACT_KINDS, KEEP_NEWEST_RUN_FILES } from "@witnessai/schema";
import { deleteObjects } from "./s3.js";

const SWEEP_MS = 60 * 60 * 1000;
const BATCH = 100;
/** A run whose product was deleted keeps its files this long. */
const DEFAULT_DAYS = 30;

/**
 * Finished runs whose videos and screenshots are past their product's keep-files setting, apart
 * from each case's newest runs. `targetId` limits it to one product.
 */
export async function runsToClean(limit = BATCH, targetId?: string) {
  const kinds = Prisma.join(CLEANABLE_ARTIFACT_KINDS.map((kind) => Prisma.sql`${kind}::"ArtifactKind"`));
  const onlyTarget = targetId ? Prisma.sql`AND r."targetId" = ${targetId}` : Prisma.empty;
  return prisma.$queryRaw<Array<{ id: string }>>`
    SELECT r.id
    FROM "Run" r
    LEFT JOIN "Target" t ON t.id = r."targetId"
    WHERE r."filesRemovedAt" IS NULL
      AND r.status IN ('passed', 'failed', 'error', 'cancelled')
      AND (t.id IS NULL OR t."keepRunFilesDays" IS NOT NULL)
      AND COALESCE(r."finishedAt", r."createdAt")
        < now() - make_interval(days => COALESCE(t."keepRunFilesDays", ${DEFAULT_DAYS}::int))
      AND EXISTS (SELECT 1 FROM "Artifact" a WHERE a."runId" = r.id AND a.kind IN (${kinds}))
      AND (
        r."caseId" IS NULL
        OR (SELECT count(*) FROM "Run" newer
            WHERE newer."caseId" = r."caseId" AND newer."createdAt" > r."createdAt") >= ${KEEP_NEWEST_RUN_FILES}
      )
      ${onlyTarget}
    ORDER BY r."createdAt"
    LIMIT ${limit}
  `;
}

/** Delete a run's video, screenshots, and Playwright trace; its status, steps, and trace JSON stay. */
export async function removeRunFiles(runId: string) {
  const artifacts = await prisma.artifact.findMany({
    where: { runId, kind: { in: [...CLEANABLE_ARTIFACT_KINDS] } },
    select: { id: true, s3Key: true },
  });
  await deleteObjects([...new Set(artifacts.map((artifact) => artifact.s3Key))]);
  const ids = artifacts.map((artifact) => artifact.id);
  await prisma.$transaction([
    prisma.step.updateMany({ where: { runId, screenshotArtifactId: { in: ids } }, data: { screenshotArtifactId: null } }),
    prisma.artifact.deleteMany({ where: { id: { in: ids } } }),
    prisma.run.update({ where: { id: runId }, data: { filesRemovedAt: new Date() } }),
  ]);
  return artifacts.length;
}

/** Clean until nothing is left to clean (or `maxRuns`), a batch at a time. */
export async function cleanRunFiles(options: { targetId?: string; maxRuns?: number } = {}) {
  let runs = 0;
  let files = 0;
  const max = options.maxRuns ?? 5_000;
  while (runs < max) {
    const batch = await runsToClean(Math.min(BATCH, max - runs), options.targetId);
    if (batch.length === 0) break;
    for (const run of batch) {
      files += await removeRunFiles(run.id);
      runs += 1;
    }
  }
  return { runs, files };
}

/** Hourly. `WITNESS_FILE_CLEANUP=off` turns it off (say, on a machine with data you want to keep as is). */
export function startFileCleanup() {
  if (process.env.WITNESS_FILE_CLEANUP === "off") {
    console.log("run file cleanup is off (WITNESS_FILE_CLEANUP=off)");
    return () => undefined;
  }
  let sweeping = false;
  const sweep = async () => {
    if (sweeping) return;
    sweeping = true;
    try {
      const { runs, files } = await cleanRunFiles();
      if (runs > 0) console.log(`removed ${files} files from ${runs} old runs`);
    } catch (error) {
      console.error("run file cleanup failed", error);
    } finally {
      sweeping = false;
    }
  };
  // Not at startup: give a restarted worker a few minutes before it deletes anything.
  const first = setTimeout(() => void sweep(), 5 * 60 * 1000);
  const timer = setInterval(() => void sweep(), SWEEP_MS);
  return () => {
    clearTimeout(first);
    clearInterval(timer);
  };
}
