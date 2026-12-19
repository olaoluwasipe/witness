"use client";

import { useEffect, useState } from "react";
import { runHistory, type RunHistoryPoint } from "@witnessai/schema";

function color(point: RunHistoryPoint) {
  if (point.status !== "passed") return "bg-red-500";
  return point.flaky ? "bg-amber-400" : "bg-emerald-500";
}

function label(point: RunHistoryPoint) {
  const when = new Date(point.createdAt).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
  const what = point.status === "passed" ? (point.flaky ? "Passed on retry" : "Passed") : point.status === "error" ? "Error" : "Failed";
  return `${what} · ${when}`;
}

/**
 * The case's pass rate over its last 30 runs: one mark per run, oldest on the left. Amber is a pass
 * that needed a retry. Clicking a mark opens that run.
 */
export function RunHistory({
  caseId,
  refreshKey,
  selectedRunId,
  onOpenRun,
}: {
  caseId: string;
  /** Changes when the case gets a new run or one finishes, to load the history again. */
  refreshKey: string;
  selectedRunId: string | null;
  onOpenRun: (runId: string) => void;
}) {
  const [history, setHistory] = useState<ReturnType<typeof runHistory> | null>(null);

  useEffect(() => {
    let current = true;
    void fetch(`/api/cases/${caseId}/runs?take=30`, { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((data: { runs?: Parameters<typeof runHistory>[0] } | null) => {
        if (current && data?.runs) setHistory(runHistory(data.runs));
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [caseId, refreshKey]);

  if (!history) {
    return null;
  }
  return (
    <section className="flex flex-col gap-2" aria-label="Run history">
      <div className="flex items-center justify-between">
        <h2 className="text-xs font-semibold tracking-wider text-zinc-500 uppercase">Run history</h2>
        <span className="text-[11px] text-zinc-400">
          {history.rate === null
            ? "No finished runs yet"
            : `${history.passed} of ${history.finished} passed (${history.rate}%)`}
        </span>
      </div>
      {history.points.length > 0 ? (
        <div className="flex items-end gap-1">
          {history.points.map((point) => (
            <button
              key={point.id}
              type="button"
              title={label(point)}
              aria-label={label(point)}
              onClick={() => onOpenRun(point.id)}
              className={`h-5 w-2.5 rounded-sm ${color(point)} ${
                point.id === selectedRunId ? "ring-2 ring-zinc-100 ring-offset-1 ring-offset-zinc-950" : "opacity-80 hover:opacity-100"
              }`}
            />
          ))}
        </div>
      ) : null}
    </section>
  );
}
