import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { LIVE_RUN_STATUSES, TERMINAL_RUN_STATUSES, syncBatchItem } from "./helpers";
import type { Batch, ProductCase, Run, Selection } from "./types";

/**
 * The run being viewed: fetched when the selection points at it, polled every second while it
 * is live, and its case's run list refreshed once it finishes. Errors show as "Reconnecting…"
 * until three polls in a row fail.
 */
export function useRunPolling({
  selectedRunId,
  selection,
  refreshCaseRuns,
  setError,
}: {
  selectedRunId: string | null;
  /** Any selection change re-fetches the run (picking a step shows its latest state). */
  selection: Selection | null;
  refreshCaseRuns: (caseIds: string[]) => Promise<void>;
  setError: Dispatch<SetStateAction<string | null>>;
}) {
  const [run, setRun] = useState<Run | null>(null);
  const pollFailCount = useRef(0);

  const poll = useCallback(async (id: string) => {
    const reconnecting = "Reconnecting to run…";
    function notePollFailure(message: string, fatal: boolean) {
      if (fatal) {
        pollFailCount.current = 3;
        setError(message);
        return;
      }
      pollFailCount.current += 1;
      setError(pollFailCount.current >= 3 ? message : reconnecting);
    }

    try {
      const response = await fetch(`/api/runs/${id}`, { cache: "no-store" });
      const data = (await response.json()) as Run & { error?: string };
      if (!response.ok) {
        const message = data.error ?? "Could not load run";
        const fatal = response.status === 401 || response.status === 403 || response.status === 404;
        notePollFailure(message, fatal);
        return null;
      }
      pollFailCount.current = 0;
      setError((current) =>
        current === reconnecting || current === "Could not load run" || current === "Poll failed" ? null : current,
      );
      setRun(data);
      return data;
    } catch {
      notePollFailure("Could not load run", false);
      return null;
    }
  }, []);

  useEffect(() => {
    pollFailCount.current = 0;
  }, [selectedRunId]);

  useEffect(() => {
    if (!selectedRunId) {
      return;
    }
    void poll(selectedRunId);
  }, [selection, poll, selectedRunId]);

  const runId = run?.id;
  const runStatus = run?.status;

  useEffect(() => {
    if (!runId || !runStatus || TERMINAL_RUN_STATUSES.includes(runStatus)) {
      return;
    }
    const timer = window.setInterval(() => {
      void poll(runId);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [runId, runStatus, poll]);

  const previousRunStatus = useRef<string | undefined>(undefined);
  const runCaseId = run?.caseId;
  useEffect(() => {
    const wasLive = Boolean(previousRunStatus.current && LIVE_RUN_STATUSES.includes(previousRunStatus.current));
    previousRunStatus.current = runStatus;
    if (wasLive && runStatus && TERMINAL_RUN_STATUSES.includes(runStatus) && runCaseId) {
      void refreshCaseRuns([runCaseId]).catch(() => undefined);
    }
  }, [runId, runStatus, runCaseId, refreshCaseRuns]);

  return { run, setRun, poll };
}

const BATCH_POLL_MS = 3000;

/**
 * A batch's per-run statuses, kept in step with the viewed run, the explorer's run lists, and
 * (for a server-side batch) its progress, polled every few seconds while any run is live.
 * `onFinished` gets the cases whose runs just finished, to refresh their rows.
 */
export function useBatchSync(run: Run | null, cases: ProductCase[], onFinished?: (caseIds: string[]) => void) {
  const [batch, setBatch] = useState<Batch | null>(null);
  const onFinishedRef = useRef(onFinished);
  onFinishedRef.current = onFinished;
  const suiteRunId = batch?.suiteRunId;
  const live = Boolean(
    batch && !batch.stopped && batch.items.some((item) => LIVE_RUN_STATUSES.includes(item.status)),
  );

  useEffect(() => {
    if (!suiteRunId || !live) {
      return;
    }
    let cancelled = false;
    const timer = window.setInterval(() => {
      void fetch(`/api/suite-runs/${suiteRunId}?view=progress`, { cache: "no-store" })
        .then((response) => (response.ok ? response.json() : null))
        .then((progress: { items?: Array<{ runId: string; status: string; caseId: string }> } | null) => {
          if (cancelled || !progress?.items) {
            return;
          }
          const finished: string[] = [];
          setBatch((current) => {
            if (!current || current.suiteRunId !== suiteRunId) {
              return current;
            }
            let next = current;
            for (const item of progress.items ?? []) {
              const before = next.items.find((entry) => entry.runId === item.runId);
              const updated = syncBatchItem(next, item.runId, item.status);
              if (updated !== next && before && TERMINAL_RUN_STATUSES.includes(item.status)) {
                finished.push(item.caseId);
              }
              next = updated;
            }
            return next;
          });
          if (finished.length > 0) {
            onFinishedRef.current?.(finished);
          }
        })
        .catch(() => undefined);
    }, BATCH_POLL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [suiteRunId, live]);

  useEffect(() => {
    if (!run) {
      return;
    }
    setBatch((current) => (current ? syncBatchItem(current, run.id, run.status) : current));
  }, [run]);

  useEffect(() => {
    setBatch((current) => {
      if (!current) {
        return current;
      }
      let next = current;
      for (const testCase of cases) {
        for (const summary of testCase.runs) {
          const updated = syncBatchItem(next, summary.id, summary.status);
          if (updated !== next) {
            next = updated;
          }
        }
      }
      return next;
    });
  }, [cases]);

  return [batch, setBatch] as const;
}
