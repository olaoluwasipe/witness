import { describe, expect, it } from "vitest";
import { encodeGif } from "./gif";

/** A plain GIF decoder for the tests: full canvas RGB for each frame, and each frame's delay. */
function decode(bytes: Uint8Array) {
  let at = 6;
  const word = () => bytes[at++]! | (bytes[at++]! << 8);
  const width = word();
  const height = word();
  const flags = bytes[at++]!;
  at += 2;
  const palette = bytes.slice(at, at + 3 * (1 << ((flags & 7) + 1)));
  at += palette.length;
  const canvas = new Uint8Array(width * height * 3);
  const frames: { rgb: Uint8Array; delayCs: number }[] = [];
  let delayCs = 0;
  let loops = false;
  const subBlocks = () => {
    const data: number[] = [];
    for (let n = bytes[at++]!; n > 0; n = bytes[at++]!) {
      data.push(...bytes.slice(at, at + n));
      at += n;
    }
    return data;
  };
  while (at < bytes.length) {
    const kind = bytes[at++];
    if (kind === 0x3b) break;
    if (kind === 0x21) {
      const label = bytes[at++];
      const data = subBlocks();
      if (label === 0xf9) delayCs = data[1]! | (data[2]! << 8);
      if (label === 0xff && String.fromCharCode(...data.slice(0, 11)) === "NETSCAPE2.0") loops = true;
      continue;
    }
    expect(kind).toBe(0x2c);
    const x = word();
    const y = word();
    const w = word();
    const h = word();
    at++;
    const minSize = bytes[at++]!;
    const data = subBlocks();
    const clear = 1 << minSize;
    let size = minSize + 1;
    let dict: number[][] = [];
    const reset = () => {
      dict = Array.from({ length: clear + 2 }, (_, i) => [i]);
      size = minSize + 1;
    };
    reset();
    const out: number[] = [];
    let bitPos = 0;
    let prev: number[] | null = null;
    for (;;) {
      let code = 0;
      for (let b = 0; b < size; b++, bitPos++) code |= ((data[bitPos >> 3]! >> (bitPos & 7)) & 1) << b;
      if (code === clear) {
        reset();
        prev = null;
        continue;
      }
      if (code === clear + 1) break;
      const entry: number[] = code < dict.length ? dict[code]! : [...prev!, prev![0]!];
      out.push(...entry);
      if (prev && dict.length < 4096) dict.push([...prev, entry[0]!]);
      if (dict.length === 1 << size && size < 12) size++;
      prev = entry;
    }
    expect(out.length).toBe(w * h);
    out.forEach((index, i) => {
      const p = ((y + Math.floor(i / w)) * width + x + (i % w)) * 3;
      canvas.set(palette.slice(index * 3, index * 3 + 3), p);
    });
    frames.push({ rgb: canvas.slice(), delayCs });
  }
  return { width, height, frames, loops };
}

function frame(width: number, height: number, paint: (x: number, y: number) => [number, number, number]) {
  const rgba = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const [r, g, b] = paint(x, y);
      rgba.set([r, g, b, 255], (y * width + x) * 4);
    }
  return rgba;
}

const near = (a: ArrayLike<number>, b: ArrayLike<number>, tolerance: number) => {
  for (let i = 0; i < a.length; i++) if (Math.abs(a[i]! - b[i]!) > tolerance) return false;
  return true;
};

describe("encodeGif", () => {
  it("round-trips flat app-like frames exactly, looping", () => {
    const a = frame(40, 30, (x) => (x < 20 ? [255, 255, 255] : [79, 70, 229]));
    const b = frame(40, 30, (x, y) => (x > 5 && x < 15 && y > 5 && y < 10 ? [249, 115, 22] : x < 20 ? [255, 255, 255] : [79, 70, 229]));
    const gif = decode(encodeGif(40, 30, [{ rgba: a, delayMs: 100 }, { rgba: b, delayMs: 250 }]));
    expect(gif).toMatchObject({ width: 40, height: 30, loops: true });
    expect(gif.frames.map((f) => f.delayCs)).toEqual([10, 25]);
    const rgb = (rgba: Uint8Array) => rgba.filter((_, i) => i % 4 !== 3);
    expect(near(gif.frames[0]!.rgb, rgb(a), 0)).toBe(true);
    expect(near(gif.frames[1]!.rgb, rgb(b), 0)).toBe(true);
  });

  it("merges unchanged frames into a longer one", () => {
    const a = frame(8, 8, () => [10, 20, 30]);
    const b = frame(8, 8, () => [200, 20, 30]);
    const gif = decode(encodeGif(8, 8, [a, a, a, b].map((rgba) => ({ rgba, delayMs: 100 }))));
    expect(gif.frames.map((f) => f.delayCs)).toEqual([30, 10]);
  });

  it("stays close on photo-like frames and survives a full code table", () => {
    const noisy = frame(160, 120, (x, y) => [(x * 7 + y * 3) & 255, (x * y) & 255, (x ^ y) & 255]);
    const gif = decode(encodeGif(160, 120, [{ rgba: noisy, delayMs: 50 }]));
    const rgb = noisy.filter((_, i) => i % 4 !== 3);
    let total = 0;
    for (let i = 0; i < rgb.length; i++) total += Math.abs(gif.frames[0]!.rgb[i]! - rgb[i]!);
    expect(total / rgb.length).toBeLessThan(24);
  });
});
