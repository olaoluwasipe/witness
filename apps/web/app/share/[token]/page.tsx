import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { loadSharedRun } from "@/lib/run-share";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Shared links are unlisted: keep them out of search results and out of Referer headers.
export const metadata: Metadata = {
  title: "Shared run · WitnessAI",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

const TONE: Record<string, string> = {
  passed: "text-emerald-300 border-emerald-800",
  failed: "text-red-300 border-red-900",
  error: "text-amber-300 border-amber-800",
  cancelled: "text-zinc-400 border-zinc-700",
};

function formatDate(value: Date | null) {
  return value
    ? new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }).format(value) +
        " UTC"
    : null;
}

function duration(start: Date | null, end: Date | null) {
  if (!start || !end) {
    return null;
  }
  const seconds = Math.max(0, Math.round((end.getTime() - start.getTime()) / 1000));
  return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

export default async function SharedRunPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const shared = await loadSharedRun(token, { countView: true }).catch(() => null);

  if (!shared) {
    // Same 404 for missing, expired, and revoked links, so a link reveals nothing once it stops working.
    notFound();
  }

  const { run, expiresAt } = shared;
  const failing = run.steps.find((step) => step.index === run.failingStepIndex) ?? run.steps.find((step) => !step.ok);
  const facts = [
    run.product,
    formatDate(run.finishedAt ?? run.startedAt),
    duration(run.startedAt, run.finishedAt),
    run.attempt > 1 ? `attempt ${run.attempt}` : null,
  ].filter(Boolean);

  return (
    <div className="h-full overflow-auto">
      <main className="mx-auto max-w-5xl px-5 py-8">
        <p className="text-[11px] font-semibold tracking-wider text-zinc-500 uppercase">Shared run · WitnessAI</p>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <h1 className="text-lg font-semibold text-zinc-50">{run.title}</h1>
          <span className={`rounded-sm border px-1.5 py-0.5 text-[11px] ${TONE[run.status] ?? "text-zinc-400 border-zinc-700"}`}>
            {run.status === "cancelled" ? "stopped" : run.status}
          </span>
        </div>
        {facts.length > 0 ? <p className="mt-1 text-xs text-zinc-500">{facts.join(" · ")}</p> : null}

        {run.status !== "passed" && (run.problemNote || failing?.error) ? (
          <section className="mt-5 rounded-md border border-red-900/60 bg-red-950/30 p-3">
            <h2 className="text-xs font-semibold text-red-200">What went wrong</h2>
            <p className="mt-1 font-mono text-xs break-words whitespace-pre-wrap text-red-200/90">
              {failing?.error ?? run.problemNote}
            </p>
          </section>
        ) : null}

        {run.consoleErrorCount + run.networkFailureCount > 0 ? (
          <p className="mt-3 text-xs text-zinc-500">
            {run.consoleErrorCount} console {run.consoleErrorCount === 1 ? "error" : "errors"} ·{" "}
            {run.networkFailureCount} network {run.networkFailureCount === 1 ? "failure" : "failures"} (details in
            Witness)
          </p>
        ) : null}

        <section className="mt-6">
          <h2 className="mb-2 text-xs font-semibold text-zinc-300">Video</h2>
          {run.videoUrl ? (
            <video className="w-full rounded-md border border-zinc-800 bg-black" src={run.videoUrl} controls playsInline />
          ) : (
            <p className="text-xs text-zinc-500">
              {run.filesRemoved
                ? "This run's video and screenshots were removed after the product's keep period."
                : "No video was recorded for this run."}
            </p>
          )}
        </section>

        <section className="mt-8">
          <h2 className="mb-2 text-xs font-semibold text-zinc-300">Steps</h2>
          <ol className="space-y-3">
            {run.steps.map((step) => (
              <li
                key={step.id}
                className={`rounded-md border p-3 ${step.ok ? "border-zinc-800" : "border-red-900/70 bg-red-950/20"}`}
              >
                <div className="flex items-start gap-3">
                  <span className={`mt-0.5 font-mono text-[11px] ${step.ok ? "text-zinc-500" : "text-red-300"}`}>
                    {step.index + 1}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs text-zinc-200">
                      <span className="text-zinc-500">{step.actionType}</span>
                      {step.selector ? <span className="ml-2 font-mono break-all">{step.selector}</span> : null}
                    </p>
                    {step.error ? (
                      <p className="mt-1 font-mono text-[11px] break-words whitespace-pre-wrap text-red-300">{step.error}</p>
                    ) : null}
                  </div>
                </div>
                {step.screenshotUrl ? (
                  <a href={step.screenshotUrl} target="_blank" rel="noreferrer" className="mt-2 block">
                    {/* eslint-disable-next-line @next/next/no-img-element -- signed S3 URL, not optimisable */}
                    <img
                      src={step.screenshotUrl}
                      alt={`Screenshot after step ${step.index + 1}`}
                      loading="lazy"
                      className="max-h-72 rounded border border-zinc-800"
                    />
                  </a>
                ) : null}
              </li>
            ))}
          </ol>
        </section>

        <p className="mt-10 text-[11px] text-zinc-600">
          Read-only link. Expires {formatDate(expiresAt)}. Media links refresh when the page is reloaded.
        </p>
      </main>
    </div>
  );
}
