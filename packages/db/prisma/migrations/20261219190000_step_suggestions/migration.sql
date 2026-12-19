-- "Did you mean" suggestions for a step whose target was not on the page. Additive only.
-- AlterTable
ALTER TABLE "Step" ADD COLUMN     "suggestions" JSONB;

