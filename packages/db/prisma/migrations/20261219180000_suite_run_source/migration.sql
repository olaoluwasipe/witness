-- Marks suite runs started by a workbench batch, so a refreshed page can resume one. Additive only.
-- CreateEnum
CREATE TYPE "SuiteRunSource" AS ENUM ('api', 'workbench');

-- AlterTable
ALTER TABLE "SuiteRun" ADD COLUMN     "source" "SuiteRunSource" NOT NULL DEFAULT 'api';

-- CreateIndex
CREATE INDEX "SuiteRun_targetId_createdById_source_createdAt_idx" ON "SuiteRun"("targetId", "createdById", "source", "createdAt");

