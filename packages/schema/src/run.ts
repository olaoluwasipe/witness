import { z } from "zod";

export const runStatusSchema = z.enum([
  "queued",
  "running",
  "passed",
  "failed",
  "error",
  "cancelled",
]);

export const artifactKindSchema = z.enum([
  "video",
  "screenshot",
  "trace_json",
  "playwright_trace",
]);

export type RunStatus = z.infer<typeof runStatusSchema>;
export type ArtifactKind = z.infer<typeof artifactKindSchema>;

export function rollupSuiteStatus(statuses: string[]): RunStatus {
  if (statuses.length === 0) {
    return "queued";
  }
  if (statuses.some((status) => status === "running")) {
    return "running";
  }
  if (statuses.some((status) => status === "queued")) {
    return "queued";
  }
  if (statuses.some((status) => status === "failed" || status === "error")) {
    return "failed";
  }
  if (statuses.some((status) => status === "cancelled")) {
    return "cancelled";
  }
  return "passed";
}
