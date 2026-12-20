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

export type RunHistoryPoint = { id: string; status: string; createdAt: string; flaky: boolean };

/**
 * A case's run history for a pass-rate strip: final attempts only (a retried run counts once, as
 * its last try), finished runs only, oldest first. `flaky` marks a pass that needed a retry.
 */
export function runHistory(runs: Array<AttemptLike & { status: string; createdAt: string; attempt?: number | null }>) {
  const points: RunHistoryPoint[] = finalAttempts(runs)
    .filter((run) => run.status === "passed" || run.status === "failed" || run.status === "error")
    .map((run) => ({ id: run.id, status: run.status, createdAt: run.createdAt, flaky: passedOnRetry(run) }))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const passed = points.filter((point) => point.status === "passed").length;
  return {
    points,
    passed,
    finished: points.length,
    /** Whole percent, or null before any run finished. */
    rate: points.length > 0 ? Math.round((passed / points.length) * 100) : null,
  };
}

/** Choices for how long a product keeps finished runs' videos and screenshots, in days. */
export const RUN_FILE_DAYS = [7, 30, 90, 365] as const;

/** A case's newest runs keep their files whatever the product's setting, so every case has some. */
export const KEEP_NEWEST_RUN_FILES = 5;

/** The artifact kinds file cleanup deletes; the trace JSON is small and stays. */
export const CLEANABLE_ARTIFACT_KINDS = ["video", "screenshot", "playwright_trace"] as const;
