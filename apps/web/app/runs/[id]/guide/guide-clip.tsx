"use client";

import { useEffect, useRef, useState } from "react";
import type { GuideClip } from "@witnessai/schema";
import { captureGif, gifName, saveBlob } from "@/lib/clip-gif";

const button =
  "rounded-md border border-zinc-300 bg-white px-2.5 py-1 text-xs text-zinc-700 hover:bg-zinc-50 disabled:opacity-60";

/** Save part or all of a run's video as a GIF, with progress while it's made. */
export function useGifSaver(runId: string) {
  const [state, setState] = useState<{ busy: boolean; note: string | null }>({ busy: false, note: null });
  const save = async (range: { startMs: number; endMs: number | null }, name: string, options: { fps: number; maxWidth: number }) => {
    setState({ busy: true, note: "Making GIF…" });
    try {
      const blob = await captureGif(`/api/runs/${runId}/video`, range, {
        ...options,
        onProgress: (done) => setState({ busy: true, note: `Making GIF… ${Math.round(done * 100)}%` }),
      });
      saveBlob(blob, name);
      setState({ busy: false, note: `Saved ${(blob.size / 1024 / 1024).toFixed(1)} MB GIF` });
    } catch (error) {
      setState({ busy: false, note: error instanceof Error ? error.message : "Could not make the GIF" });
    }
  };
  return { ...state, save };
}

/** A step's clip: play it in place of the screenshot, or save it as a GIF. */
export function StepClip({
  runId,
  title,
  number,
  clip,
  children,
}: {
  runId: string;
  title: string;
  number: number;
  clip: GuideClip;
  children: React.ReactNode;
}) {
  const [playing, setPlaying] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const gif = useGifSaver(runId);

  useEffect(() => {
    const element = video.current;
    if (!playing || !element) return;
    const start = clip.startMs / 1000;
    const end = clip.endMs / 1000;
    const loop = () => {
      if (element.currentTime >= end || element.ended) {
        element.currentTime = start;
        void element.play().catch(() => undefined);
      }
    };
    const begin = () => {
      element.currentTime = start;
      void element.play().catch(() => undefined);
    };
    element.addEventListener("timeupdate", loop);
    element.addEventListener("ended", loop);
    if (element.readyState >= 1) begin();
    else element.addEventListener("loadedmetadata", begin, { once: true });
    return () => {
      element.removeEventListener("timeupdate", loop);
      element.removeEventListener("ended", loop);
    };
  }, [playing, clip.startMs, clip.endMs]);

  return (
    <div>
      {playing ? (
        <video
          ref={video}
          src={`/api/runs/${runId}/video`}
          muted
          playsInline
          aria-label={`Step ${number} clip`}
          className="w-full rounded-lg border border-zinc-200 bg-black"
        />
      ) : (
        children
      )}
      <div className="mt-2 flex flex-wrap items-center gap-2 print:hidden">
        <button type="button" className={button} onClick={() => setPlaying((value) => !value)}>
          {playing ? "Show screenshot" : "Play clip"}
        </button>
        <button
          type="button"
          className={button}
          disabled={gif.busy}
          onClick={() => gif.save(clip, gifName(title, `-step-${number}`), { fps: 10, maxWidth: 960 })}
        >
          Save GIF
        </button>
        {gif.note ? <span className="text-xs text-zinc-500">{gif.note}</span> : null}
      </div>
    </div>
  );
}
