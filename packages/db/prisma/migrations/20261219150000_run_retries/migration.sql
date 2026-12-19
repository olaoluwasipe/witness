-- Suite runs retry a failed or errored case as a new run (attempt + 1, retryOfId). Additive only.
-- AlterTable
ALTER TABLE "Run" ADD COLUMN     "attempt" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "retryOfId" TEXT;

-- AlterTable
ALTER TABLE "SuiteRun" ADD COLUMN     "retries" INTEGER NOT NULL DEFAULT 1;

-- CreateIndex
CREATE UNIQUE INDEX "Run_retryOfId_key" ON "Run"("retryOfId");

-- AddForeignKey
ALTER TABLE "Run" ADD CONSTRAINT "Run_retryOfId_fkey" FOREIGN KEY ("retryOfId") REFERENCES "Run"("id") ON DELETE SET NULL ON UPDATE CASCADE;

