"use client";

import { useState } from "react";
import { gifName, MAX_GIF_MS } from "@/lib/clip-gif";
import { useGifSaver } from "./guide-clip";

export function GuideToolbar({ runId, title, hasVideo }: { runId: string; title: string; hasVideo: boolean }) {
  const [copied, setCopied] = useState<string | null>(null);
  const gif = useGifSaver(runId);
  const button = "rounded-md border border-zinc-300 bg-white px-3 py-1.5 text-sm text-zinc-700 hover:bg-zinc-50";
  return (
    <div className="mb-10 flex flex-wrap items-center gap-2 print:hidden">
      <button type="button" className={button} onClick={() => window.print()}>
        Print or save as PDF
      </button>
      <a className={button} href={`/api/runs/${runId}/guide?format=html`}>
        Download HTML
      </a>
      <button
        type="button"
        className={button}
        onClick={async () => {
          try {
            const response = await fetch(`/api/runs/${runId}/guide?format=md`);
            await navigator.clipboard.writeText(await response.text());
            setCopied("Copied. Screenshots aren't included in Markdown.");
          } catch {
            setCopied("Could not copy");
          }
        }}
      >
        Copy as Markdown
      </button>
      {hasVideo ? (
        <button
          type="button"
          className={button}
          disabled={gif.busy}
          title={`The whole run as one GIF (the first ${MAX_GIF_MS / 1000} seconds of a longer one)`}
          onClick={() => gif.save({ startMs: 0, endMs: null }, gifName(title), { fps: 5, maxWidth: 720 })}
        >
          Save run as GIF
        </button>
      ) : null}
      {copied ? <span className="text-sm text-zinc-500">{copied}</span> : null}
      {gif.note ? <span className="text-sm text-zinc-500">{gif.note}</span> : null}
    </div>
  );
}
