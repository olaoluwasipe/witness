export const RUNS_QUEUE = "witness-runs";

export type RunJobKind = "spec" | "hello";

export type RunJobData = {
  runId: string;
  kind: RunJobKind;
};
