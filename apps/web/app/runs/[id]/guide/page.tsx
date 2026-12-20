import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { capabilities, requireRun } from "@/lib/auth";
import { guideImageUrls, loadRunGuide } from "@/lib/run-guide";
import { StepClip } from "./guide-clip";
import { GuideSentence } from "./guide-sentence";
import { GuideToolbar } from "./guide-toolbar";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Guide · Witness", robots: { index: false } };

/** A run as a how-to guide: one sentence and one screenshot per step, printable. */
export default async function RunGuidePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const access = await requireRun(id, "viewer").catch(() => null);
  if (!access) {
    notFound();
  }
  const guide = await loadRunGuide(access.run.id);
  if (!guide) {
    notFound();
  }
  const images = await guideImageUrls(guide);
  const canEdit = capabilities(access.role).canEdit;

  return (
    <main className="min-h-screen bg-white text-zinc-900">
      <div className="mx-auto max-w-3xl px-6 py-12">
        <GuideToolbar
          runId={guide.runId}
          title={guide.title}
          hasVideo={guide.hasVideo}
          clips={guide.steps.flatMap((step) => (step.clip ? [{ number: step.number, clip: step.clip }] : []))}
        />
        <h1 className="text-3xl font-semibold tracking-tight">{guide.title}</h1>
        {guide.product ? <p className="mt-1 text-zinc-500">{guide.product}</p> : null}
        {guide.partial ? (
          <p className="mt-4 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-800 print:hidden">
            This run didn&apos;t pass, so the guide stops before the step that failed. Make the guide from a passing run.
          </p>
        ) : null}
        {guide.filesRemoved ? (
          <p className="mt-4 rounded-md bg-zinc-100 px-3 py-2 text-sm text-zinc-600 print:hidden">
            This run&apos;s screenshots and video were removed after the product&apos;s keep period. Run the case again for a guide with pictures.
          </p>
        ) : null}
        {guide.steps.length === 0 ? (
          <p className="mt-10 text-zinc-500">This run has no steps to show.</p>
        ) : (
          <ol className="mt-10 list-decimal space-y-10 pl-6 marker:font-semibold marker:text-zinc-400">
            {guide.steps.map((step) => {
              const image = images.get(step.number);
              const shot = image ? (
                <div className="relative">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={image} alt={`Step ${step.number}`} className="w-full rounded-lg border border-zinc-200" />
                  {step.highlight ? (
                    <span
                      aria-hidden
                      className="pointer-events-none absolute rounded-md border-[3px] border-orange-500 shadow-[0_0_0_4px_rgba(249,115,22,0.25)]"
                      style={{
                        left: `${step.highlight.left}%`,
                        top: `${step.highlight.top}%`,
                        width: `${step.highlight.width}%`,
                        height: `${step.highlight.height}%`,
                      }}
                    />
                  ) : null}
                </div>
              ) : null;
              return (
                <li key={step.number} className="break-inside-avoid">
                  <GuideSentence
                    caseId={guide.caseId}
                    stepId={step.stepId}
                    text={step.text}
                    edited={step.edited}
                    canEdit={canEdit}
                  />
                  {guide.hasVideo && step.clip ? (
                    <StepClip runId={guide.runId} title={guide.title} number={step.number} clip={step.clip}>
                      {shot}
                    </StepClip>
                  ) : (
                    shot
                  )}
                </li>
              );
            })}
          </ol>
        )}
        <p className="mt-12 border-t border-zinc-200 pt-4 text-sm text-zinc-400">
          Recorded by Witness{guide.finishedAt ? ` on ${guide.finishedAt.toISOString().slice(0, 10)}` : ""}.
        </p>
      </div>
    </main>
  );
}
