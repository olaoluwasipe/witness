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

type AttemptLike = { id: string; retryOfId?: string | null };

/**
 * The runs that count for a suite: each case's last attempt. A run that was retried is
 * superseded by its retry and left out (it keeps its own video and steps for the record).
 */
export function finalAttempts<T extends AttemptLike>(runs: T[]): T[] {
  const retried = new Set(runs.map((run) => run.retryOfId).filter((id): id is string => Boolean(id)));
  return runs.filter((run) => !retried.has(run.id));
}

/** Passed, but only after an earlier attempt failed: the case is flaky, not broken. */
export function passedOnRetry(run: { status: string; attempt?: number | null }) {
  return run.status === "passed" && (run.attempt ?? 1) > 1;
}

/** Statuses a suite run retries (a stopped run is never retried). */
export const RETRYABLE_RUN_STATUSES: readonly string[] = ["failed", "error"];

export const MAX_SUITE_RETRIES = 2;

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
