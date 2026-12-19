"use client";

import { useState } from "react";

export function GuideToolbar({ runId }: { runId: string }) {
  const [copied, setCopied] = useState<string | null>(null);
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
      {copied ? <span className="text-sm text-zinc-500">{copied}</span> : null}
    </div>
  );
}
