-- Runs have kept trace.json only in S3 (Artifact kind trace_json) since 20261219011254.
-- Every older inline copy was checked identical to its S3 object before this drop.
ALTER TABLE "Run" DROP COLUMN "trace";
