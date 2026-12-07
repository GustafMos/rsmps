/**
 * Letter effects (pure). The Text node can draw its text ONE LETTER AT A TIME so each letter can be hidden, moved, turned or colored by
 * the effect nodes wired into its "Letter effects" input (Write On, Letter Offset, Letter Colors). This file has no GPU and no node code:
 *  - `layoutLetters` puts the letters on lines (letter spacing, word spacing, wrapping, alignment),
 *  - `letterFx` says what the effects do to one letter,
 *  - `composeLetters` draws the letters (with those changes) into one picture.
 * The wire between the nodes carries a `LettersValue`: a plain list of effects in chain order, plain numbers only (the time is baked in).
 */
import { clamp, fract } from './num';
import { mulberry32 } from './prng';
import type { LetterEffect, TextSpec } from '../types';

export type Raster = (spec: TextSpec) => { data: Uint8ClampedArray; width: number; height: number } | null;
type Bmp = { data: Uint8ClampedArray; width: number; height: number };

export interface LayoutOpts {
  text: string;
  font: string;
  sizePx: number;
  weight: number;
  italic: boolean;
  align: 'left' | 'center' | 'right';
  lineHeight: number;
  /** wrap lines wider than this (0 = only at line breaks) */
  maxWidthPx: number;
  /** extra gap between letters, px (negative = tighter) */
  letterSpacing: number;
  /** extra gap added to each space, px */
  wordSpacing: number;
}

export interface Glyph {
  /** the letter */
  ch: string;
  /** its own bitmap (white letter with alpha; includes the rasteriser's padding) */
  bmp: Bmp;
  /** left edge of the letter's advance box, relative to the anchor point */
  x: number;
  /** advance (width of the letter itself), px */
  w: number;
  /** vertical centre of its line, relative to the block's centre */
  y: number;
  index: number;
  count: number;
  word: number;
  wordCount: number;
  line: number;
  lineCount: number;
}

export interface Layout {
  glyphs: Glyph[];
  /** the rasteriser's padding at this size */
  pad: number;
  /** block width, the widest line, px */
  width: number;
  /** block height, px */
  height: number;
  /** x, relative to the anchor point, where the text block starts (left align: 0) */
  left: number;
}

export const rasterPad = (sizePx: number): number => Math.ceil(sizePx * 0.15) + 2;
const MAX_LETTERS = 600;

/** Lay the letters out. Letters are rasterised one by one with `raster`; spaces are gaps. */
export function layoutLetters(raster: Raster, o: LayoutOpts): Layout | null {
  const size = Math.max(1, o.sizePx);
  const pad = rasterPad(size);
  const spaceW = size * 0.3;
  type Item = { ch: string; bmp: Bmp; w: number; word: number };
  type Line = { items: { it: Item | null; w: number }[]; width: number };
  const lines: Line[] = [];
  let word = -1;
  let total = 0;
  const srcLines = o.text.replace(/\r/g, '').split('\n');
  for (const src of srcLines) {
    let line: Line = { items: [], width: 0 };
    lines.push(line);
    // words and the spaces between them
    const parts = src.match(/\S+|\s+/g) ?? [];
    for (const part of parts) {
      if (/^\s/.test(part)) {
        const gap = Array.from(part).length * (spaceW + o.wordSpacing + o.letterSpacing);
        // a space is an empty item: it moves the cursor and is dropped at a wrap
        line.items.push({ it: null, w: gap });
        line.width += gap;
        continue;
      }
      const letters: Item[] = [];
      word++;
      for (const ch of Array.from(part)) {
        if (total >= MAX_LETTERS) break;
        const bmp = raster({ text: ch, font: o.font || 'sans-serif', sizePx: size, weight: o.weight, italic: o.italic, align: 'left', lineHeight: 1, maxWidthPx: 0 });
        if (!bmp || bmp.width < 1 || bmp.height < 1) continue;
        total++;
        letters.push({ ch, bmp, w: Math.max(size * 0.05, bmp.width - 2 * pad), word });
      }
      const ww = letters.reduce((s, l) => s + l.w + o.letterSpacing, 0);
      if (o.maxWidthPx > 0 && line.items.length && line.width + ww - o.letterSpacing > o.maxWidthPx) {
        // wrap: drop the spaces that end this line
        while (line.items.length && !line.items[line.items.length - 1].it) line.width -= line.items.pop()!.w;
        line = { items: [], width: 0 };
        lines.push(line);
      }
      for (const l of letters) {
        line.items.push({ it: l, w: l.w + o.letterSpacing });
        line.width += l.w + o.letterSpacing;
      }
    }
  }
  const count = total;
  if (count === 0) return null;
  const wordCount = word + 1;
  const lineH = size * (o.lineHeight > 0 ? o.lineHeight : 1.2);
  // spaces at the end of a line, and the spacing after its last letter, are not part of its width
  for (const l of lines) {
    while (l.items.length && !l.items[l.items.length - 1].it) l.width -= l.items.pop()!.w;
    if (l.items.length) l.width -= o.letterSpacing;
  }
  const widest = Math.max(1, ...lines.map((l) => l.width));
  const lineCount = lines.length;
  const glyphs: Glyph[] = [];
  let index = 0;
  lines.forEach((l, li) => {
    const start = o.align === 'left' ? 0 : o.align === 'right' ? -l.width : -l.width / 2;
    let cx = start;
    for (const m of l.items) {
      if (m.it) {
        glyphs.push({ ch: m.it.ch, bmp: m.it.bmp, x: cx, w: m.it.w, y: (li + 0.5 - lineCount / 2) * lineH, index: index++, count, word: m.it.word, wordCount, line: li, lineCount });
      }
      cx += m.w;
    }
  });
  const left = o.align === 'left' ? 0 : o.align === 'right' ? -widest : -widest / 2;
  return { glyphs, pad, width: widest, height: lineCount * lineH, left };
}

/* ------------------------------------------------------------------ the effects, per letter */

export interface LetterFx {
  /** 0 = hidden, 1 = shown */
  alpha: number;
  /** move, px */
  dx: number;
  dy: number;
  /** turn, degrees */
  rot: number;
  /** size factor */
  scale: number;
  /** replaces the letter's color (null = the Text node's own color) */
  color: [number, number, number] | null;
}

/** What a letter is, for the effects. Spaces are not letters. */
export interface LetterInfo {
  index: number;
  count: number;
  word: number;
  wordCount: number;
  line: number;
  lineCount: number;
}

const hash = (a: number, b: number): number => mulberry32((Math.imul(a + 1, 0x9e3779b1) ^ Math.imul(b + 7, 0x85ebca6b)) >>> 0)();

/** How far through the text a letter is, in "units" of the effect's `by` (letters, words or lines). */
export function unitOf(by: 'letter' | 'word' | 'line', l: LetterInfo): { u: number; n: number } {
  return by === 'word' ? { u: l.word, n: l.wordCount } : by === 'line' ? { u: l.line, n: l.lineCount } : { u: l.index, n: l.count };
}

/** Write On: how much of this letter is shown. */
export function writeOnAlpha(e: Extract<LetterEffect, { type: 'write-on' }>, l: LetterInfo): number {
  const { u, n } = unitOf(e.by === 'word' ? 'word' : 'letter', l);
  const w = Math.max(0, e.soft) * 4;
  const front = e.mode === 'speed' ? Math.max(0, e.seconds - e.delay) * e.speed : clamp(e.progress, 0, 1) * (n + w);
  if (w <= 0) return front > u ? 1 : 0;
  return clamp((front - u) / w, 0, 1);
}

/** Letter Offset: the move, turn and size change of this letter. */
export function offsetFx(e: Extract<LetterEffect, { type: 'offset' }>, l: LetterInfo): Pick<LetterFx, 'dx' | 'dy' | 'rot' | 'scale'> {
  let mx = 1;
  let my = 1;
  let mr = 1;
  let ms = 1;
  if (e.vary === 'random') {
    const step = e.rate > 0 ? Math.floor(e.seconds * e.rate) : 0;
    const seed = e.seed * 7919 + step * 104729;
    mx = hash(l.index, seed) * 2 - 1;
    my = hash(l.index, seed + 1) * 2 - 1;
    mr = hash(l.index, seed + 2) * 2 - 1;
    ms = hash(l.index, seed + 3) * 2 - 1;
  } else if (e.vary === 'wave') {
    const m = Math.sin(Math.PI * 2 * (l.index / Math.max(1, e.waveLength) - e.seconds * e.rate));
    mx = my = mr = ms = m;
  }
  return { dx: e.x * mx, dy: e.y * my, rot: e.rotate * mr, scale: Math.max(0.01, 1 + (e.scale - 1) * ms) };
}

type Rgb = [number, number, number];
const mixc = (a: number[], b: number[], t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** Letter Colors: the color of this letter (a list of 1..6 colors; an empty list leaves the color alone). */
export function colorFx(e: Extract<LetterEffect, { type: 'colors' }>, l: LetterInfo): Rgb | null {
  const cols = e.colors.slice(0, 6);
  if (!cols.length) return null;
  const { u, n } = unitOf(e.by, l);
  const k = cols.length;
  const shift = e.seconds * e.speed;
  if (e.mode === 'cycle') return [...cols[(((u + Math.floor(shift)) % k) + k) % k]] as Rgb;
  if (e.mode === 'random') return [...cols[Math.floor(hash(u, e.seed * 31 + Math.floor(e.seconds * Math.max(0, e.speed))) * k) % k]] as Rgb;
  // gradient across the text: the colors spread evenly from the first letter to the last; a speed turns it into a ring that slides along
  if (k === 1) return [...cols[0]] as Rgb;
  const t0 = n > 1 ? u / (n - 1) : 0;
  if (e.speed === 0) {
    const f = t0 * (k - 1);
    const i = Math.min(k - 2, Math.floor(f));
    return mixc(cols[i], cols[i + 1], f - i);
  }
  const f = fract(t0 + shift / Math.max(1, n)) * k;
  const i = Math.floor(f) % k;
  return mixc(cols[i], cols[(i + 1) % k], f - Math.floor(f));
}

/** What the whole stack of effects does to one letter, in chain order. */
export function letterFx(effects: readonly LetterEffect[], l: LetterInfo): LetterFx {
  const fx: LetterFx = { alpha: 1, dx: 0, dy: 0, rot: 0, scale: 1, color: null };
  for (const e of effects) {
    if (e.type === 'write-on') fx.alpha *= writeOnAlpha(e, l);
    else if (e.type === 'offset') {
      const o = offsetFx(e, l);
      fx.dx += o.dx;
      fx.dy += o.dy;
      fx.rot += o.rot;
      fx.scale *= o.scale;
    } else if (e.type === 'colors') fx.color = colorFx(e, l) ?? fx.color;
  }
  return fx;
}

/** The blinking cursor of a Write On with its cursor on: the letter it sits after (-1 = before the first) and whether it shows now. Null = no cursor. */
export function cursorOf(effects: readonly LetterEffect[], glyphs: readonly { fx: LetterFx }[]): { after: number; on: boolean } | null {
  const w = effects.find((e): e is Extract<LetterEffect, { type: 'write-on' }> => e.type === 'write-on' && e.cursor);
  if (!w) return null;
  let after = -1;
  for (let i = 0; i < glyphs.length; i++) if (glyphs[i].fx.alpha > 0) after = i;
  const typing = after < glyphs.length - 1;
  return { after, on: typing || Math.floor(w.seconds * 2) % 2 === 0 };
}

/* ------------------------------------------------------------------ drawing */

export interface Composed {
  /** straight RGBA, white letters (tinted where a Letter Colors effect says so) */
  data: Uint8ClampedArray;
  width: number;
  height: number;
  /** where the anchor point (the Text node's position) is inside this picture, px */
  ax: number;
  ay: number;
}

interface Placed { g: { bmp: Bmp }; fx: LetterFx; cx: number; cy: number }

/** Draw the letters, with the effects applied, into one picture (null when nothing is visible). */
export function composeLetters(layout: Layout, effects: readonly LetterEffect[], opts: { sizePx: number }): Composed | null {
  const { pad } = layout;
  const size = opts.sizePx;
  const placed: Placed[] = layout.glyphs.map((g) => ({ g, fx: letterFx(effects, g), cx: g.x + g.w / 2, cy: g.y }));
  const cursor = cursorOf(effects, placed);
  if (cursor?.on && placed.length) {
    const cw = Math.max(2, Math.round(size * 0.07));
    const ch = Math.round(size * 0.95);
    const bw = cw + 2 * pad;
    const bh = ch + 2 * pad;
    const data = new Uint8ClampedArray(bw * bh * 4);
    for (let y = pad; y < pad + ch; y++) for (let x = pad; x < pad + cw; x++) data.fill(255, (y * bw + x) * 4, (y * bw + x) * 4 + 4);
    const prev = cursor.after >= 0 ? layout.glyphs[cursor.after] : null;
    const first = layout.glyphs[0];
    const x = prev ? prev.x + prev.w + size * 0.04 : first.x - cw - size * 0.04;
    const y = (prev ?? first).y;
    placed.push({ g: { bmp: { data, width: bw, height: bh } }, fx: { alpha: 1, dx: 0, dy: 0, rot: 0, scale: 1, color: null }, cx: x + cw / 2, cy: y });
  }
  type Box = { p: Placed; x0: number; y0: number; x1: number; y1: number; cos: number; sin: number; s: number; tx: number; ty: number };
  const boxes: Box[] = [];
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of placed) {
    if (p.fx.alpha <= 0.002) continue;
    const a = (p.fx.rot * Math.PI) / 180;
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    const s = p.fx.scale;
    const tx = p.cx + p.fx.dx;
    const ty = p.cy + p.fx.dy;
    const hw = (p.g.bmp.width / 2) * s;
    const hh = (p.g.bmp.height / 2) * s;
    const ex = Math.abs(cos) * hw + Math.abs(sin) * hh + 1;
    const ey = Math.abs(sin) * hw + Math.abs(cos) * hh + 1;
    const b: Box = { p, x0: Math.floor(tx - ex), y0: Math.floor(ty - ey), x1: Math.ceil(tx + ex), y1: Math.ceil(ty + ey), cos, sin, s, tx, ty };
    boxes.push(b);
    minX = Math.min(minX, b.x0);
    minY = Math.min(minY, b.y0);
    maxX = Math.max(maxX, b.x1);
    maxY = Math.max(maxY, b.y1);
  }
  if (!boxes.length) return null;
  const width = maxX - minX;
  const height = maxY - minY;
  if (width < 1 || height < 1 || width > 16384 || height > 16384) return null;
  const out = new Float32Array(width * height * 4); // premultiplied
  for (const b of boxes) {
    const { bmp } = b.p.g;
    const col = b.p.fx.color;
    const al = b.p.fx.alpha;
    const hw = bmp.width / 2;
    const hh = bmp.height / 2;
    for (let y = b.y0; y < b.y1; y++) {
      for (let x = b.x0; x < b.x1; x++) {
        // back into the letter's own picture
        const rx = x + 0.5 - b.tx;
        const ry = y + 0.5 - b.ty;
        const sx = (rx * b.cos + ry * b.sin) / b.s + hw - 0.5;
        const sy = (-rx * b.sin + ry * b.cos) / b.s + hh - 0.5;
        const x0 = Math.floor(sx);
        const y0 = Math.floor(sy);
        const fx = sx - x0;
        const fy = sy - y0;
        let r = 0;
        let g = 0;
        let bl = 0;
        let a = 0;
        for (let j = 0; j < 4; j++) {
          const xx = x0 + (j & 1);
          const yy = y0 + (j >> 1);
          if (xx < 0 || yy < 0 || xx >= bmp.width || yy >= bmp.height) continue;
          const wgt = ((j & 1) ? fx : 1 - fx) * ((j >> 1) ? fy : 1 - fy);
          const i = (yy * bmp.width + xx) * 4;
          const pa = (bmp.data[i + 3] / 255) * wgt;
          r += (bmp.data[i] / 255) * pa;
          g += (bmp.data[i + 1] / 255) * pa;
          bl += (bmp.data[i + 2] / 255) * pa;
          a += pa;
        }
        if (a <= 0) continue;
        if (col) {
          r *= col[0];
          g *= col[1];
          bl *= col[2];
        }
        const o = ((y - minY) * width + (x - minX)) * 4;
        const k = 1 - a * al;
        out[o] = r * al + out[o] * k;
        out[o + 1] = g * al + out[o + 1] * k;
        out[o + 2] = bl * al + out[o + 2] * k;
        out[o + 3] = a * al + out[o + 3] * k;
      }
    }
  }
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const a = out[i * 4 + 3];
    if (a <= 0) continue;
    data[i * 4] = Math.round((out[i * 4] / a) * 255);
    data[i * 4 + 1] = Math.round((out[i * 4 + 1] / a) * 255);
    data[i * 4 + 2] = Math.round((out[i * 4 + 2] / a) * 255);
    data[i * 4 + 3] = Math.round(a * 255);
  }
  return { data, width, height, ax: -minX, ay: -minY };
}
