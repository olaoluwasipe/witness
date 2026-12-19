import { encodeGif, type GifFrame } from "@witnessai/schema";

/** The longest stretch saved as one GIF; longer runs keep their first minute. */
export const MAX_GIF_MS = 60_000;

function once(target: HTMLMediaElement, event: string) {
  return new Promise<void>((resolve, reject) => {
    const done = () => {
      target.removeEventListener(event, done);
      target.removeEventListener("error", failed);
      resolve();
    };
    const failed = () => {
      target.removeEventListener(event, done);
      target.removeEventListener("error", failed);
      reject(new Error("The video could not be loaded"));
    };
    target.addEventListener(event, done);
    target.addEventListener("error", failed);
  });
}

async function seek(video: HTMLVideoElement, seconds: number) {
  if (Math.abs(video.currentTime - seconds) < 0.001) return;
  const seeked = once(video, "seeked");
  video.currentTime = seconds;
  await seeked;
}

function sameFrame(a: Uint8ClampedArray, b: Uint8ClampedArray) {
  const x = new Uint32Array(a.buffer, a.byteOffset, a.length / 4);
  const y = new Uint32Array(b.buffer, b.byteOffset, b.length / 4);
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false;
  return true;
}

/**
 * Cut a stretch of a video into an animated GIF, in the browser: seek frame by frame, draw each
 * onto a canvas, encode. The video must come from this site (a canvas refuses other origins).
 */
export async function captureGif(
  src: string,
  range: { startMs: number; endMs: number | null },
  options: { fps: number; maxWidth: number; onProgress?: (done: number) => void },
): Promise<Blob> {
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  const loaded = once(video, "loadeddata");
  video.src = src;
  await loaded;
  if (!Number.isFinite(video.duration)) {
    // Some recordings don't say how long they are until the player has seen the end.
    await seek(video, 1e9);
  }
  const durationMs = video.duration * 1000;
  const startMs = Math.min(Math.max(0, range.startMs), durationMs);
  const endMs = Math.min(range.endMs ?? durationMs, durationMs, startMs + MAX_GIF_MS);
  const scale = Math.min(1, options.maxWidth / video.videoWidth);
  const width = Math.max(1, Math.round(video.videoWidth * scale));
  const height = Math.max(1, Math.round(video.videoHeight * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("This browser can't draw the video");
  const gap = 1000 / options.fps;
  const frames: GifFrame[] = [];
  let previous: Uint8ClampedArray | null = null;
  for (let at = startMs; at <= endMs; at += gap) {
    await seek(video, at / 1000);
    context.drawImage(video, 0, 0, width, height);
    const rgba = context.getImageData(0, 0, width, height).data;
    // App screens hold still a lot: a repeated frame only makes the one before it last longer.
    if (previous && sameFrame(previous, rgba)) {
      frames[frames.length - 1]!.delayMs += gap;
    } else {
      frames.push({ rgba, delayMs: gap });
      previous = rgba;
    }
    options.onProgress?.(Math.min(1, (at - startMs + gap) / Math.max(gap, endMs - startMs)));
  }
  video.removeAttribute("src");
  video.load();
  return new Blob([encodeGif(width, height, frames) as BlobPart], { type: "image/gif" });
}

export function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function gifName(title: string, suffix = "") {
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "witness";
  return `${slug}${suffix}.gif`;
}
