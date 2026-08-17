-- AlterTable
ALTER TABLE "Case" ADD COLUMN     "prompt" JSONB NOT NULL DEFAULT '{}',
ADD COLUMN     "targetId" TEXT,
ALTER COLUMN "specPromptVersion" SET DEFAULT 'what-when-where.v1';

-- CreateIndex
CREATE INDEX "Case_targetId_idx" ON "Case"("targetId");

-- AddForeignKey
ALTER TABLE "Case" ADD CONSTRAINT "Case_targetId_fkey" FOREIGN KEY ("targetId") REFERENCES "Target"("id") ON DELETE SET NULL ON UPDATE CASCADE;
