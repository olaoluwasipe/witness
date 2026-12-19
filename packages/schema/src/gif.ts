/**
 * A small animated GIF encoder, for clips cut from run videos in the browser (the server has no
 * GIF-capable ffmpeg). Frames are RGBA at one size. Colors come from one shared 256-color palette,
 * the most common colors across the clip, which suits app screens. A frame identical to the one
 * before only lengthens it, and a changed frame stores just the rectangle that changed.
 */
export type GifFrame = { rgba: Uint8Array | Uint8ClampedArray; delayMs: number };

const key15 = (r: number, g: number, b: number) => ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);

function buildPalette(frames: GifFrame[], pixels: number): Uint8Array {
  const count = new Uint32Array(32768);
  const sums = new Float64Array(32768 * 3);
  const step = Math.max(1, Math.floor((pixels * frames.length) / 2_000_000));
  for (const frame of frames) {
    const data = frame.rgba;
    for (let p = 0; p < pixels; p += step) {
      const i = p * 4;
      const k = key15(data[i]!, data[i + 1]!, data[i + 2]!);
      count[k]! += 1;
      sums[k * 3] += data[i]!;
      sums[k * 3 + 1] += data[i + 1]!;
      sums[k * 3 + 2] += data[i + 2]!;
    }
  }
  const used: number[] = [];
  for (let k = 0; k < 32768; k++) if (count[k]) used.push(k);
  used.sort((a, b) => count[b]! - count[a]!);
  const palette = new Uint8Array(256 * 3);
  used.slice(0, 256).forEach((k, n) => {
    for (let c = 0; c < 3; c++) palette[n * 3 + c] = Math.round(sums[k * 3 + c]! / count[k]!);
  });
  return palette;
}

function indexer(palette: Uint8Array) {
  const cache = new Int16Array(32768).fill(-1);
  return (r: number, g: number, b: number) => {
    const k = key15(r, g, b);
    let best = cache[k]!;
    if (best >= 0) return best;
    let bestDistance = Infinity;
    for (let n = 0; n < 256; n++) {
      const dr = palette[n * 3]! - r;
      const dg = palette[n * 3 + 1]! - g;
      const db = palette[n * 3 + 2]! - b;
      const distance = dr * dr + dg * dg + db * db;
      if (distance < bestDistance) {
        bestDistance = distance;
        best = n;
      }
    }
    cache[k] = best;
    return best;
  };
}

class Bytes {
  private chunks: number[] = [];
  byte(value: number) {
    this.chunks.push(value & 0xff);
  }
  word(value: number) {
    this.byte(value);
    this.byte(value >> 8);
  }
  text(value: string) {
    for (const ch of value) this.byte(ch.charCodeAt(0));
  }
  all(values: ArrayLike<number>) {
    for (let i = 0; i < values.length; i++) this.byte(values[i]!);
  }
  done() {
    return Uint8Array.from(this.chunks);
  }
}

/** LZW-compress color indexes (minimum code size 8) into GIF data sub-blocks. */
function lzw(indexes: Uint8Array, out: Bytes) {
  const clear = 256;
  const end = 257;
  const packed: number[] = [];
  let bits = 0;
  let bitCount = 0;
  let size = 9;
  const emit = (code: number) => {
    bits |= code << bitCount;
    bitCount += size;
    while (bitCount >= 8) {
      packed.push(bits & 0xff);
      bits >>>= 8;
      bitCount -= 8;
    }
  };
  let table = new Map<number, number>();
  let next = 258;
  emit(clear);
  let prefix = indexes[0]!;
  for (let i = 1; i < indexes.length; i++) {
    const k = indexes[i]!;
    const key = (prefix << 8) | k;
    const found = table.get(key);
    if (found !== undefined) {
      prefix = found;
      continue;
    }
    emit(prefix);
    if (next === 4096) {
      emit(clear);
      table = new Map();
      next = 258;
      size = 9;
    } else {
      if (next >= 1 << size) size++;
      table.set(key, next++);
    }
    prefix = k;
  }
  emit(prefix);
  emit(end);
  if (bitCount > 0) packed.push(bits & 0xff);
  out.byte(8);
  for (let i = 0; i < packed.length; i += 255) {
    const block = packed.slice(i, i + 255);
    out.byte(block.length);
    out.all(block);
  }
  out.byte(0);
}

export function encodeGif(width: number, height: number, frames: GifFrame[]): Uint8Array {
  if (frames.length === 0) throw new Error("A GIF needs at least one frame");
  const pixels = width * height;
  for (const frame of frames) {
    if (frame.rgba.length < pixels * 4) throw new Error("A frame is smaller than the GIF");
  }
  const palette = buildPalette(frames, pixels);
  const toIndex = indexer(palette);
  type Part = { x: number; y: number; w: number; h: number; indexes: Uint8Array; delayMs: number };
  const parts: Part[] = [];
  let previous: Uint8Array | null = null;
  for (const frame of frames) {
    const indexes = new Uint8Array(pixels);
    const data = frame.rgba;
    for (let p = 0; p < pixels; p++) indexes[p] = toIndex(data[p * 4]!, data[p * 4 + 1]!, data[p * 4 + 2]!);
    let [x0, y0, x1, y1] = [0, 0, width - 1, height - 1];
    if (previous) {
      [x0, y0, x1, y1] = [width, height, -1, -1];
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const p = y * width + x;
          if (indexes[p] !== previous[p]) {
            if (x < x0) x0 = x;
            if (x > x1) x1 = x;
            if (y < y0) y0 = y;
            if (y > y1) y1 = y;
          }
        }
      }
      if (x1 < 0) {
        parts[parts.length - 1]!.delayMs += frame.delayMs;
        continue;
      }
    }
    const w = x1 - x0 + 1;
    const h = y1 - y0 + 1;
    const crop = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) crop.set(indexes.subarray((y0 + y) * width + x0, (y0 + y) * width + x0 + w), y * w);
    parts.push({ x: x0, y: y0, w, h, indexes: crop, delayMs: frame.delayMs });
    previous = indexes;
  }
  const out = new Bytes();
  out.text("GIF89a");
  out.word(width);
  out.word(height);
  out.byte(0xf7); // global color table, 8 bits per channel, 256 entries
  out.byte(0);
  out.byte(0);
  out.all(palette);
  // Loop forever.
  out.all([0x21, 0xff, 0x0b]);
  out.text("NETSCAPE2.0");
  out.all([0x03, 0x01, 0x00, 0x00, 0x00]);
  for (const part of parts) {
    out.all([0x21, 0xf9, 0x04, 0x04]); // keep the previous frame under this one
    out.word(Math.max(2, Math.round(part.delayMs / 10)));
    out.all([0x00, 0x00]);
    out.byte(0x2c);
    out.word(part.x);
    out.word(part.y);
    out.word(part.w);
    out.word(part.h);
    out.byte(0);
    lzw(part.indexes, out);
  }
  out.byte(0x3b);
  return out.done();
}
