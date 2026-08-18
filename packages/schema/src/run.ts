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
