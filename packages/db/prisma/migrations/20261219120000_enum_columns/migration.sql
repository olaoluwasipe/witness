-- Free-text status, role, and kind columns become enums, converted in place so no row is lost.
-- A value outside the set fails the cast and aborts the migration (nothing is changed).

CREATE TYPE "Role" AS ENUM ('viewer', 'member', 'admin', 'owner');
CREATE TYPE "RunStatus" AS ENUM ('queued', 'running', 'passed', 'failed', 'error', 'cancelled');
CREATE TYPE "CaseStatus" AS ENUM ('draft', 'ready');
CREATE TYPE "ArtifactKind" AS ENUM ('video', 'screenshot', 'trace_json', 'playwright_trace');

ALTER TABLE "Membership" ALTER COLUMN "role" TYPE "Role" USING "role"::"Role";
ALTER TABLE "Invitation" ALTER COLUMN "role" TYPE "Role" USING "role"::"Role";

ALTER TABLE "Run" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "Run" ALTER COLUMN "status" TYPE "RunStatus" USING "status"::"RunStatus";
ALTER TABLE "Run" ALTER COLUMN "status" SET DEFAULT 'queued';

ALTER TABLE "SuiteRun" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "SuiteRun" ALTER COLUMN "status" TYPE "RunStatus" USING "status"::"RunStatus";
ALTER TABLE "SuiteRun" ALTER COLUMN "status" SET DEFAULT 'queued';

ALTER TABLE "Case" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "Case" ALTER COLUMN "status" TYPE "CaseStatus" USING "status"::"CaseStatus";
ALTER TABLE "Case" ALTER COLUMN "status" SET DEFAULT 'draft';

ALTER TABLE "Artifact" ALTER COLUMN "kind" TYPE "ArtifactKind" USING "kind"::"ArtifactKind";
