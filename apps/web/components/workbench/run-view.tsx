"use client";

import { useEffect, useState, type ReactNode } from "react";
import type { Step, Artifact, ConsoleError, NetworkFailure, Run } from "./types";
import { EmptyState } from "./case-pane";
import { stepKind, stepLabel, asList, isFlowFailure } from "./helpers";

export function BrowserPane({
  run,
  running,
  screenshot,
  step,
}: {
  run: Run | null;
  running: boolean;
  screenshot: Artifact | undefined;
  step: Step | null;
}) {
  const assumed = run?.steps.find((item) => item.actionType === "setup")?.selector ?? undefined;
  if (!run) {
    return (
      <EmptyState
        title="No run selected"
        body="Run a case to watch the live browser. Video is generated after the session."
      />
    );
  }
  if (running) {
    return <LiveBrowser runId={run.id} step={step} assumed={assumed} />;
  }
  if (screenshot) {
    return (
      <div className="flex h-full flex-col gap-2">
        {assumed ? <p className="text-[11px] text-zinc-500">{assumed}</p> : null}
        <p className="text-xs text-zinc-500">
          {step
            ? `Step ${step.index + 1} · ${stepKind(step)} · ${stepLabel(step)}`
            : "Last captured frame"}
        </p>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={screenshot.url}
          alt="Run screenshot"
          className="h-full max-h-full w-full object-contain object-top"
        />
      </div>
    );
  }
  return <EmptyState title="No browser frame" body="This run did not capture a page." />;
}

export function LiveBrowser({
  runId,
  step,
  assumed,
}: {
  runId: string;
  step: Step | null;
  assumed?: string;
}) {
  const [frame, setFrame] = useState<string | null>(null);

  useEffect(() => {
    // One streamed connection per viewer; each event is the newest JPEG the worker painted.
    const source = new EventSource(`/api/runs/${runId}/frames`);
    source.addEventListener("frame", (event) => {
      const data = (event as MessageEvent<string>).data;
      if (data) {
        setFrame(`data:image/jpeg;base64,${data}`);
      }
    });
    source.addEventListener("end", () => source.close());
    return () => source.close();
  }, [runId]);

  if (!frame) {
    return (
      <EmptyState
        title="Opening browser"
        body="The live page appears as Chromium paints. Stay on Browser while the test runs."
      />
    );
  }

  return (
    <div className="flex h-full flex-col gap-2">
      {assumed ? <p className="text-[11px] text-zinc-500">{assumed}</p> : null}
      <p className="flex items-center gap-2 text-xs text-zinc-500">
        <span className="inline-flex items-center gap-1.5 font-medium text-emerald-400">
          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
          Live
        </span>
        {step
          ? `Step ${step.index + 1} · ${stepKind(step)} · ${stepLabel(step)}`
          : "Chromium session"}
      </p>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={frame}
        alt="Live browser"
        className="h-full max-h-full w-full bg-black object-contain object-top"
      />
    </div>
  );
}

export function VideoPane({
  videoUrl,
  running,
  filesRemoved = false,
}: {
  videoUrl: string | null;
  running: boolean;
  /** The video was deleted under the product's keep-files setting. */
  filesRemoved?: boolean;
}) {
  if (!videoUrl && filesRemoved) {
    return (
      <EmptyState
        title="Video removed"
        body="This run is older than the product keeps videos and screenshots (Settings → Keep run videos). Its result and steps are still here."
      />
    );
  }
  if (videoUrl) {
    return (
      <video
        className="h-full w-full bg-black object-contain"
        src={videoUrl}
        controls
        playsInline
      />
    );
  }
  return (
    <EmptyState
      title={running ? "Recording after the run" : "No video yet"}
      body="Video is generated when Playwright finishes the session. Stay on Browser while the test runs."
    />
  );
}

export function formatClock(value?: string) {
  if (!value) {
    return null;
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

export function flowErrorText(step: Step) {
  return [
    `Step ${step.index + 1} · ${stepKind(step)} ${stepLabel(step)}`.trim(),
    step.error,
  ]
    .filter(Boolean)
    .join("\n");
}

export function consoleErrorText(entry: ConsoleError) {
  return [
    [entry.level ?? "error", formatClock(entry.timestamp)].filter(Boolean).join(" · "),
    entry.text,
    entry.url,
  ]
    .filter(Boolean)
    .join("\n");
}

export function networkErrorText(entry: NetworkFailure) {
  return [
    `${entry.method} ${entry.status ?? "failed"}${
      formatClock(entry.timestamp) ? ` · ${formatClock(entry.timestamp)}` : ""
    }`,
    entry.url,
  ].join("\n");
}

export function allErrorsText(
  orphanNote: string | null,
  flowSteps: Step[],
  consoleErrors: ConsoleError[],
  networkFailures: NetworkFailure[],
) {
  const sections: string[] = [];
  const flow = [...(orphanNote ? [orphanNote] : []), ...flowSteps.map(flowErrorText)];
  if (flow.length) {
    sections.push(["Flow", ...flow].join("\n\n"));
  }
  if (consoleErrors.length) {
    sections.push(["Console", ...consoleErrors.map(consoleErrorText)].join("\n\n"));
  }
  if (networkFailures.length) {
    sections.push(["Network", ...networkFailures.map(networkErrorText)].join("\n\n"));
  }
  return sections.join("\n\n");
}

export function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);

  async function copy(event: { preventDefault(): void; stopPropagation(): void }) {
    event.preventDefault();
    event.stopPropagation();
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1_200);
    } catch {
      /* clipboard may be blocked */
    }
  }

  return (
    <button
      type="button"
      className="shrink-0 text-[11px] text-zinc-500 hover:text-zinc-200"
      onClick={copy}
    >
      {copied ? "Copied" : label}
    </button>
  );
}

/**
 * "Did you mean…" under a step whose target was not on the page. Members can point the case's
 * step at a suggestion, then run the case again.
 */
function StepSuggestions({
  step,
  caseId,
  canEdit,
  onFixed,
  onRunAgain,
}: {
  step: Step;
  caseId: string | null;
  canEdit: boolean;
  onFixed?: () => void;
  onRunAgain?: () => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [fixed, setFixed] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const suggestions = step.suggestions ?? [];
  if (suggestions.length === 0) {
    return null;
  }
  const from = step.selector ?? "";

  async function apply(target: string) {
    if (!caseId || !step.intent) {
      return;
    }
    setBusy(target);
    setError(null);
    try {
      const response = await fetch(`/api/cases/${caseId}/retarget`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stepId: step.intent, from, to: target }),
      });
      const data = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) {
        throw new Error(data.error ?? "Could not update the step");
      }
      setFixed(target);
      onFixed?.();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not update the step");
    } finally {
      setBusy(null);
    }
  }

  if (fixed) {
    return (
      <div className="mt-2 flex items-center justify-between gap-2 rounded border border-emerald-900/60 bg-emerald-950/30 px-2 py-1.5">
        <p className="text-[11px] text-emerald-200">
          Step now targets “{fixed}”.
        </p>
        {onRunAgain ? (
          <button type="button" onClick={onRunAgain} className="shrink-0 text-[11px] font-medium text-emerald-200 hover:text-white">
            Run again
          </button>
        ) : null}
      </div>
    );
  }

  return (
    <div className="mt-2">
      <p className="text-[11px] text-zinc-500">Did you mean</p>
      <ul className="mt-1 flex flex-col gap-1">
        {suggestions.map((item) => (
          <li key={item.target} className="flex items-center gap-2">
            <span className="min-w-0 flex-1 truncate text-xs text-zinc-200" title={item.target}>
              “{item.target}” <span className="text-[10px] text-zinc-500">{item.kind}</span>
            </span>
            {canEdit && caseId && step.intent && from ? (
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void apply(item.target)}
                className="shrink-0 rounded border border-zinc-700 px-1.5 py-0.5 text-[11px] text-zinc-300 hover:border-zinc-500 hover:text-white disabled:opacity-40"
              >
                {busy === item.target ? "Saving…" : "Use"}
              </button>
            ) : null}
          </li>
        ))}
      </ul>
      {error ? <p className="mt-1 text-[11px] text-red-300">{error}</p> : null}
    </div>
  );
}

export function ErrorDrawer({
  open,
  run,
  onClose,
  onSelectStep,
  canEdit = false,
  onStepFixed,
  onRunAgain,
  onRerecord,
}: {
  open: boolean;
  run: Run | null;
  onClose: () => void;
  onSelectStep: (stepId: string) => void;
  canEdit?: boolean;
  onStepFixed?: () => void;
  onRunAgain?: () => void;
  /** Re-record the case from a step (its case step id), when the viewer can. */
  onRerecord?: (stepId: string) => void;
}) {
  useEffect(() => {
    if (!open) {
      return;
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onClose();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const flowSteps = run?.steps.filter(isFlowFailure) ?? [];
  const consoleErrors = asList<ConsoleError>(run?.consoleErrors);
  const networkFailures = asList<NetworkFailure>(run?.networkFailures);
  const orphanNote = run?.problemNote && flowSteps.length === 0 ? run.problemNote : null;
  const empty =
    !run || (flowSteps.length === 0 && !orphanNote && consoleErrors.length === 0 && networkFailures.length === 0);
  const report = empty ? "" : allErrorsText(orphanNote, flowSteps, consoleErrors, networkFailures);

  return (
    <>
      <button
        type="button"
        aria-label="Close errors"
        onClick={onClose}
        className={`absolute inset-0 z-20 bg-black/40 transition-opacity ${
          open ? "opacity-100" : "pointer-events-none opacity-0"
        }`}
      />
      <aside
        className={`absolute inset-y-0 right-0 z-30 flex w-80 flex-col border-l border-zinc-800 bg-zinc-900 shadow-2xl transition-transform duration-200 ${
          open ? "translate-x-0" : "pointer-events-none translate-x-full"
        }`}
      >
        <div className="flex h-9 shrink-0 items-center justify-between border-b border-zinc-800 px-3">
          <span className="text-[11px] font-semibold tracking-wider text-zinc-500 uppercase">
            Run errors
          </span>
          <div className="flex items-center gap-3">
            {report ? <CopyButton text={report} label="Copy all" /> : null}
            <button type="button" className="text-[11px] text-zinc-400 hover:text-zinc-200" onClick={onClose}>
              Close
            </button>
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-auto p-3">
          {empty ? (
            <p className="text-xs text-zinc-500">No errors on this run.</p>
          ) : (
            <div className="flex flex-col gap-5">
              <ErrorSection title="Flow" count={flowSteps.length + (orphanNote ? 1 : 0)}>
                {orphanNote ? (
                  <div className="flex items-start justify-between gap-2 rounded-md border border-zinc-800 bg-zinc-950 px-2 py-2">
                    <p className="min-w-0 text-xs leading-5 text-red-300">{orphanNote}</p>
                    <CopyButton text={orphanNote} />
                  </div>
                ) : null}
                {flowSteps.map((step) => (
                  <div key={step.id}>
                  <div
                    className="flex items-start gap-2 rounded-md border border-zinc-800 bg-zinc-950 px-2 py-2 hover:border-zinc-600"
                  >
                    <button
                      type="button"
                      onClick={() => onSelectStep(step.id)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <p className="font-mono text-[11px] text-zinc-400">
                        Step {step.index + 1} · {stepKind(step)} {stepLabel(step)}
                      </p>
                      <p className="mt-1 text-xs leading-5 text-red-300">{step.error}</p>
                    </button>
                    <CopyButton text={flowErrorText(step)} />
                  </div>
                  {step.suggestions?.length ? (
                    <div className="-mt-1 rounded-b-md border border-t-0 border-zinc-800 bg-zinc-950 px-2 pb-2">
                      <StepSuggestions
                        step={step}
                        caseId={run?.caseId ?? null}
                        canEdit={canEdit}
                        onFixed={onStepFixed}
                        onRunAgain={onRunAgain}
                      />
                    </div>
                  ) : null}
                  {onRerecord && step.intent ? (
                    <button
                      type="button"
                      onClick={() => onRerecord(step.intent as string)}
                      className="mt-1 text-[11px] text-zinc-400 underline decoration-zinc-700 underline-offset-4 hover:text-zinc-100"
                    >
                      Re-record from this step
                    </button>
                  ) : null}
                  </div>
                ))}
              </ErrorSection>
              <ErrorSection title="Console" count={consoleErrors.length}>
                {consoleErrors.map((entry, index) => (
                  <div
                    key={`${entry.timestamp ?? "c"}-${index}`}
                    className="flex items-start gap-2 rounded-md border border-zinc-800 bg-zinc-950 px-2 py-2"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-[11px] text-zinc-500">
                        {[entry.level ?? "error", formatClock(entry.timestamp)].filter(Boolean).join(" · ")}
                      </p>
                      <p className="mt-1 text-xs leading-5 break-words text-red-300">{entry.text}</p>
                      {entry.url ? (
                        <p className="mt-1 break-all font-mono text-[10px] text-zinc-600">{entry.url}</p>
                      ) : null}
                    </div>
                    <CopyButton text={consoleErrorText(entry)} />
                  </div>
                ))}
              </ErrorSection>
              <ErrorSection title="Network" count={networkFailures.length}>
                {networkFailures.map((entry, index) => (
                  <div
                    key={`${entry.url}-${index}`}
                    className="flex items-start gap-2 rounded-md border border-zinc-800 bg-zinc-950 px-2 py-2"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-[11px] text-zinc-500">
                        {entry.method} {entry.status ?? "failed"}
                        {formatClock(entry.timestamp) ? ` · ${formatClock(entry.timestamp)}` : ""}
                      </p>
                      <p className="mt-1 break-all font-mono text-[11px] text-red-300">{entry.url}</p>
                    </div>
                    <CopyButton text={networkErrorText(entry)} />
                  </div>
                ))}
              </ErrorSection>
            </div>
          )}
        </div>
      </aside>
    </>
  );
}

export function ErrorSection({
  title,
  count,
  children,
}: {
  title: string;
  count: number;
  children: ReactNode;
}) {
  if (count === 0) {
    return null;
  }
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-[11px] font-semibold tracking-wider text-zinc-500 uppercase">
        {title}
        <span className="ml-1.5 font-mono text-zinc-400">{count}</span>
      </h3>
      {children}
    </section>
  );
}
