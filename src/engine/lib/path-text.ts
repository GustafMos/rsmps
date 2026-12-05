/**
 * Text On Path helpers (pure). The text is rasterised ONE LETTER AT A TIME by the host (so the gap between letters can be set), and the
 * letters are laid side by side into one strip: a straight line of text that the shader then bends along the path.
 * The host's rasteriser pads each bitmap by `ceil(size * 0.15) + 2` on every side (io/library.ts); the advance of a letter is its bitmap
 * width minus that padding.
 */
import type { TextSpec } from '../types';

export type Raster = (spec: TextSpec) => { data: Uint8ClampedArray; width: number; height: number } | null;

export interface TextStrip {
  /** RGBA, white letters with alpha (straight, as the host gives them). */
  data: Uint8ClampedArray;
  width: number;
  height: number;
  /** Length of the text itself along the line, texels (the strip has `pad` of room on each side of it). */
  length: number;
  pad: number;
}

export const rasterPad = (sizePx: number): number => Math.ceil(sizePx * 0.15) + 2;

export function buildTextStrip(raster: Raster, o: { text: string; font: string; sizePx: number; weight: number; italic: boolean; spacing: number }): TextStrip | null {
  const chars = Array.from(o.text.replace(/\s+/g, ' ').trim()).slice(0, 200);
  if (!chars.length) return null;
  const pad = rasterPad(o.sizePx);
  const glyphs: { x: number; bmp: { data: Uint8ClampedArray; width: number; height: number } | null }[] = [];
  let cursor = 0;
  let height = 0;
  for (const ch of chars) {
    if (ch === ' ') {
      cursor += o.sizePx * 0.3 + o.spacing;
      glyphs.push({ x: cursor, bmp: null });
      continue;
    }
    const bmp = raster({ text: ch, font: o.font || 'sans-serif', sizePx: o.sizePx, weight: o.weight, italic: o.italic, align: 'left', lineHeight: 1, maxWidthPx: 0 });
    if (!bmp || bmp.width < 1 || bmp.height < 1) continue;
    glyphs.push({ x: cursor, bmp });
    height = Math.max(height, bmp.height);
    cursor += Math.max(o.sizePx * 0.05, bmp.width - 2 * pad) + o.spacing;
  }
  if (height <= 0) return null;
  const length = Math.max(1, cursor - o.spacing);
  const width = Math.max(1, Math.ceil(length + 2 * pad));
  const data = new Uint8ClampedArray(width * height * 4);
  for (const g of glyphs) {
    if (!g.bmp) continue;
    const x0 = Math.round(g.x);
    const { bmp } = g;
    for (let y = 0; y < bmp.height; y++) {
      for (let x = 0; x < bmp.width; x++) {
        const dx = x0 + x;
        if (dx < 0 || dx >= width) continue;
        const a = bmp.data[(y * bmp.width + x) * 4 + 3];
        const o2 = (y * width + dx) * 4;
        if (a > data[o2 + 3]) {
          data[o2] = bmp.data[(y * bmp.width + x) * 4];
          data[o2 + 1] = bmp.data[(y * bmp.width + x) * 4 + 1];
          data[o2 + 2] = bmp.data[(y * bmp.width + x) * 4 + 2];
          data[o2 + 3] = a;
        }
      }
    }
  }
  return { data, width, height, length, pad };
}

/** Where the start of the text sits on the path, in pixels along it. Closed paths wrap; open ones slide so 0 = text starts at the start, 1 = it ends at the end. */
export function textStart(o: { offset: number; laps: number; phase: number; closed: boolean; pathLen: number; textLen: number }): number {
  const x = o.offset + (o.laps > 0 ? Math.round(o.laps) * o.phase : 0);
  const f = x - Math.floor(x);
  if (o.closed) return f * o.pathLen;
  // there and back for a moving text on an open path (it closes exactly); a still offset is taken as it is
  const pos = o.laps > 0 ? (f < 0.5 ? 2 * f : 2 - 2 * f) : Math.min(1, Math.max(0, o.offset));
  return pos * Math.max(0, o.pathLen - o.textLen);
}
