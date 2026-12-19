-- Slack alerts for CI suite results: a sealed webhook per product and a sent-once marker. Additive only.
-- CreateEnum
CREATE TYPE "SlackNotify" AS ENUM ('failures', 'all');

-- AlterTable
ALTER TABLE "SuiteRun" ADD COLUMN     "notifiedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Target" ADD COLUMN     "slackNotify" "SlackNotify" NOT NULL DEFAULT 'failures',
ADD COLUMN     "slackWebhook" TEXT;


-- Results that finished before alerts existed never send one.
UPDATE "SuiteRun" SET "notifiedAt" = COALESCE("finishedAt", CURRENT_TIMESTAMP)
WHERE "status" IN ('passed', 'failed', 'cancelled');
