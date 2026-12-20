"use client";

import { useState } from "react";
import type { GuideClip } from "@witnessai/schema";
import { captureGif, gifName, MAX_GIF_MS, saveBlob } from "@/lib/clip-gif";
import { useGifSaver } from "./guide-clip";

function dataUrl(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Could not read the GIF"));
    reader.readAsDataURL(blob);
  });
}

export function GuideToolbar({
  runId,
  title,
  hasVideo,
  clips,
}: {
  runId: string;
  title: string;
  hasVideo: boolean;
  clips: Array<{ number: number; clip: GuideClip }>;
}) {
  const [copied, setCopied] = useState<string | null>(null);
  const gif = useGifSaver(runId);
  const [clipNote, setClipNote] = useState<string | null>(null);

  /** The downloadable HTML with each step's GIF in place of its screenshot, made in the browser. */
  async function downloadWithClips() {
    try {
      setClipNote("Loading the guide…");
      const response = await fetch(`/api/runs/${runId}/guide?format=html`);
      if (!response.ok) throw new Error("Could not load the guide");
      const doc = new DOMParser().parseFromString(await response.text(), "text/html");
      for (const [i, { number, clip }] of clips.entries()) {
        setClipNote(`Making clip ${i + 1} of ${clips.length}…`);
        const blob = await captureGif(`/api/runs/${runId}/video`, clip, { fps: 8, maxWidth: 760 });
        const item = doc.querySelector(`li[data-step="${number}"]`);
        if (!item) continue;
        const shot = item.querySelector(".shot") ?? item.appendChild(doc.createElement("div"));
        shot.className = "shot";
        const image = doc.createElement("img");
        image.src = await dataUrl(blob);
        image.alt = `Step ${number}`;
        shot.replaceChildren(image);
      }
      const html = `<!DOCTYPE html>\n${doc.documentElement.outerHTML}`;
      const file = new Blob([html], { type: "text/html" });
      saveBlob(file, gifName(title, "-with-clips").replace(/\.gif$/, ".html"));
      setClipNote(`Saved ${(file.size / 1024 / 1024).toFixed(1)} MB`);
    } catch (error) {
      setClipNote(error instanceof Error ? error.message : "Could not make the clips");
    }
  }
  const button = "rounded-md border border-zinc-300 bg-white px-3 py-1.5 text-sm text-zinc-700 hover:bg-zinc-50";
  return (
    <div className="mb-10 flex flex-wrap items-center gap-2 print:hidden">
      <button type="button" className={button} onClick={() => window.print()}>
        Print or save as PDF
      </button>
      <a className={button} href={`/api/runs/${runId}/guide?format=html`}>
        Download HTML
      </a>
      {hasVideo && clips.length > 0 ? (
        <button
          type="button"
          className={button}
          disabled={clipNote?.startsWith("Making") || clipNote?.startsWith("Loading")}
          title="The same file with each step's clip as a GIF instead of a still screenshot (larger)"
          onClick={() => void downloadWithClips()}
        >
          Download HTML with clips
        </button>
      ) : null}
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
      {clipNote ? <span className="text-sm text-zinc-500">{clipNote}</span> : null}
    </div>
  );
}
