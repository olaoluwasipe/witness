-- AlterTable
ALTER TABLE "Run" ADD COLUMN     "filesRemovedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Target" ADD COLUMN     "keepRunFilesDays" INTEGER DEFAULT 30;

