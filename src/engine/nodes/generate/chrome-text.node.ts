import { defineNode } from '../../define';
import { balloonGlyph } from '../../lib/balloon-font';
import { axes, BalloonSim, unwound, type Home } from '../../lib/balloon-sim';
import { once } from '../../lib/fall/gpu';
import type { Gpu } from '../../gpu/gpu';
import { balloonAdvance, arrange, arrangeWord, bitmapField, strokeField, MAX_LETTERS, TILE, TILE_RES, TILE_Y, type Field, type LetterSpec } from '../../lib/inflate';
import {
  BLUR_WGSL, DATA_ROWS, DISTANCE_WGSL, FADE_WGSL, FLOOD_WGSL, INFLATE_WGSL, MAX_DENTS, MAX_DROPS, PYRAMID_W, PYRAMID_WGSL, ROW_DENTS, ROW_DROPS,
  RIM_WGSL, SEED_WGSL, SOFTEN_WGSL, INFLATE_GEOMETRY_WGSL, INFLATE_SHADE_WGSL, MAX_STILLS, STILL_H, STILL_W, stillCells, stillsWgsl,
} from '../../lib/inflate-wgsl';
import { symbolField, symbolName, SYMBOL_NAMES } from '../../lib/inflate-symbols';
import { lightDevice, livePage } from '../../lib/device-class';
import { rasterPad } from '../../lib/letters';
import { rateClock } from '../../lib/rate-clock';
import { stillKey } from '../../lib/still-picture';
import { toHalf } from '../../lib/sky';
import { wordAt } from '../../lib/word-at';
import type { ColorValue, Host, ImageValue, NodeGpu } from '../../types';
import { VISITOR_HINT } from '../../lib/visitor';

/**
 * Inflated Text: balloon letters of liquid chrome. Every letter is a flat distance field (lib/inflate.ts) that the shader
 * (lib/inflate-wgsl.ts) blows up into a tube with a foil seam, and mirrors in a studio hung with the pictures wired into Reflections.
 */

/** The item of the balloons' spots: past any page's list, so a tap on one opens nothing. */
const NO_ITEM = 1_000_000;

/** Tile size of a wired picture used as the shape. */
const SHAPE_RES = 512;
/** What Springy letters remember from one picture to the next. */
interface Hands {
  sim: BalloonSim | null;
  key: string;
  at: number;
  press: number;
  down: boolean;
  /** A press that no step has seen yet. */
  tap: boolean;
  index: number;
  /** The stills that stood round the word at rest, by their name in the kept ones. */
  rest: string;
  baked: number;
  bakeAt: number;
}

// ---------- the stills around the studio, kept while the very same pictures come ----------
const stillsKept = new WeakMap<GPUDevice, Map<string, ImageValue>>();
/** Sets of stills held at once: the word shown, the one it came from, the ones next to it. */
const STILLS_KEPT = 4;

function keptStills(gpu: NodeGpu): Map<string, ImageValue> {
  let c = stillsKept.get(gpu.device);
  if (!c) stillsKept.set(gpu.device, (c = new Map()));
  return c;
}

/** A name for these pictures at this height, or '' when one of them may change in place (a video). */
function stillsName(pictures: ImageValue[], tall: number): string {
  const keys = pictures.map(stillKey);
  return keys.every((k) => k !== null) ? `${tall}|${pictures.length}|${keys.join(',')}` : '';
}

/** The stills atlas with its smaller copies. Kept ones must not be recycled by the caller: `own` says whether to. */
function stillsOf(gpu: NodeGpu, pictures: ImageValue[], tall: number): { image: ImageValue; own: boolean } {
  const name = stillsName(pictures, tall);
  const cache = keptStills(gpu);
  const hit = name ? cache.get(name) : undefined;
  if (hit) {
    cache.delete(name);
    cache.set(name, hit);
    return { image: hit, own: false };
  }
  const sources: Record<string, ImageValue> = {};
  pictures.forEach((pic, i) => (sources[`s${i}`] = pic));
  const base = gpu.pass({ label: 'inflate-stills', size: { width: STILL_W, height: tall, unit: 1 }, textures: sources, wgsl: stillsWgsl(pictures.length) });
  const image = gpu.pass({ label: 'inflate-stills-mips', size: { width: PYRAMID_W, height: tall, unit: 1 }, textures: { base }, wgsl: PYRAMID_WGSL });
  gpu.recycle(base);
  if (!name) return { image, own: true };
  // a texture of its own holds it for later (the pass's goes back to the pool)
  const texture = gpu.createTexture({ label: 'inflated-text stills', size: [PYRAMID_W, tall], format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST }, 'texture');
  const enc = gpu.device.createCommandEncoder();
  enc.copyTextureToTexture({ texture: image.texture }, { texture }, [PYRAMID_W, tall]);
  gpu.device.queue.submit([enc.finish()]);
  gpu.recycle(image);
  const held: ImageValue = { ...image, texture };
  cache.set(name, held);
  if (cache.size > STILLS_KEPT) {
    const [oldest, old] = cache.entries().next().value as [string, ImageValue];
    cache.delete(oldest);
    gpu.destroyTexture(old.texture);
  }
  return { image: held, own: false };
}

/** Seconds of the press history a dent is made from, and samples per second. */
const DENT_SECONDS = 1.5;
const DENT_RATE = 30;

const smoothstep = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const hash = (n: number): number => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};

// ---------- the letter fields as one texture (content addressed: the same words are uploaded once) ----------
interface Atlas {
  texture: GPUTexture;
  cols: number;
}
const atlases = new WeakMap<GPUDevice, Map<string, Atlas>>();

function atlasOf(gpu: NodeGpu, key: string, fields: Field[]): Atlas {
  let cache = atlases.get(gpu.device);
  if (!cache) atlases.set(gpu.device, (cache = new Map()));
  const hit = cache.get(key);
  if (hit) {
    cache.delete(key);
    cache.set(key, hit);
    return hit;
  }
  const cols = Math.ceil(Math.sqrt(fields.length));
  const rows = Math.ceil(fields.length / cols);
  const w = cols * TILE_RES, h = rows * TILE_RES;
  const data = new Uint16Array(w * h).fill(toHalf(1));
  fields.forEach((f, i) => {
    const x0 = (i % cols) * TILE_RES, y0 = Math.floor(i / cols) * TILE_RES;
    for (let y = 0; y < TILE_RES; y++) {
      for (let x = 0; x < TILE_RES; x++) data[(y0 + y) * w + x0 + x] = toHalf(f.sdf[y * TILE_RES + x]);
    }
  });
  const g = gpu as unknown as Gpu;
  const texture = g.createTexture({ label: 'inflated-text letters', size: [w, h], format: 'r16float', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST }, 'texture');
  g.device.queue.writeTexture({ texture }, data, { bytesPerRow: w * 2 }, [w, h]);
  const made = { texture, cols };
  cache.set(key, made);
  if (cache.size > 12) {
    const oldest = cache.keys().next().value as string;
    g.destroyTexture(cache.get(oldest)!.texture);
    cache.delete(oldest);
  }
  return made;
}

/** A wired picture as a distance field, all on the graphics card: seeds, jump flooding, distances, then the same softening as letters. */
function shapeField(gpu: NodeGpu, pic: ImageValue, fit: [number, number], r: number): ImageValue {
  const size = { width: SHAPE_RES, height: SHAPE_RES, unit: 1 };
  let seeds = gpu.pass({ label: 'inflate-seeds', size, format: 'rgba16float', textures: { pic }, uniforms: { fit }, wgsl: SEED_WGSL });
  for (let hop = SHAPE_RES / 2; hop >= 1; hop /= 2) {
    const next = gpu.pass({ label: 'inflate-flood', size, format: 'rgba16float', textures: { seeds }, uniforms: { hop }, wgsl: FLOOD_WGSL });
    gpu.recycle(seeds);
    seeds = next;
  }
  const dist = gpu.pass({ label: 'inflate-distance', size, format: 'rgba16float', textures: { seeds }, wgsl: DISTANCE_WGSL });
  gpu.recycle(seeds);
  const a = gpu.pass({ label: 'inflate-blur', size, format: 'rgba16float', textures: { src: dist }, uniforms: { axis: [1, 0], radius: 20, first: 1 }, wgsl: BLUR_WGSL });
  const b = gpu.pass({ label: 'inflate-blur', size, format: 'rgba16float', textures: { src: a }, uniforms: { axis: [0, 1], radius: 20, first: 0 }, wgsl: BLUR_WGSL });
  const out = gpu.pass({ label: 'inflate-soften', size, format: 'rgba16float', textures: { src: b }, uniforms: { r }, wgsl: SOFTEN_WGSL });
  gpu.recycle(dist);
  gpu.recycle(a);
  gpu.recycle(b);
  return out;
}

// ---------- the letters of the text ----------
interface Lettered {
  lines: (LetterSpec | null)[][];
  skipped: string[];
  cut: boolean;
}

function balloonLetters(text: string, thick: number): Lettered {
  const skipped: string[] = [];
  let count = 0, cut = false;
  const lines = text.replace(/\r/g, '').replace(/ß/g, 'ss').split('\n').map((line) => {
    const out: (LetterSpec | null)[] = [];
    for (const ch of Array.from(line.trim().normalize('NFC'))) {
      if (/\s/.test(ch)) {
        out.push(null);
        continue;
      }
      const field = strokeField(ch, thick);
      if (!field) {
        skipped.push(ch);
        continue;
      }
      if (count >= MAX_LETTERS) {
        cut = true;
        break;
      }
      count++;
      const tall = balloonGlyph(ch)!.strokes.some((k) => k.segs.some((g) => g[1] < -20));
      out.push({ adv: balloonAdvance(glyphWidth(ch), thick), field, id: ch.toUpperCase(), tall });
    }
    return out;
  });
  return { lines, skipped, cut };
}

const glyphWidth = (ch: string): number => balloonGlyph(ch)?.w ?? 60;

/** The same for a font of the computer: every letter is rasterised once and turned into a field. Null where nothing can rasterise. */
function fontLetters(host: Host, text: string, font: string, weight: number, italic: boolean, thick: number): Lettered | null {
  if (!host.rasterizeText) return null;
  const sizePx = 140;
  const raster = (t: string) => host.rasterizeText!({ text: t, font: font || 'sans-serif', sizePx, weight, italic, align: 'left', lineHeight: 1, maxWidthPx: 0 });
  // the capital H says where the baseline and the cap height are in every one of these bitmaps
  const h = raster('H');
  if (!h) return null;
  let top = h.height, bottom = 0;
  for (let y = 0; y < h.height; y++) {
    for (let x = 0; x < h.width; x++) {
      if (h.data[(y * h.width + x) * 4 + 3] > 127) {
        top = Math.min(top, y);
        bottom = Math.max(bottom, y + 1);
      }
    }
  }
  if (bottom <= top) return null;
  const perUnit = (bottom - top) / 100;
  const pad = rasterPad(sizePx);
  const grow = 3 + (thick - 1) * 22;
  const skipped: string[] = [];
  let count = 0, cut = false;
  const lines = text.replace(/\r/g, '').split('\n').map((line) => {
    const out: (LetterSpec | null)[] = [];
    for (const ch of Array.from(line.trim().normalize('NFC'))) {
      if (/\s/.test(ch)) {
        out.push(null);
        continue;
      }
      const bmp = raster(ch);
      if (!bmp) {
        skipped.push(ch);
        continue;
      }
      if (count >= MAX_LETTERS) {
        cut = true;
        break;
      }
      count++;
      const w = Math.max(4, bmp.width - 2 * pad);
      const id = `${font}|${weight}|${italic ? 1 : 0}|${ch}|${perUnit.toFixed(3)}`;
      const field = bitmapField(id, bmp, pad + w / 2, (top + bottom) / 2, perUnit, grow);
      out.push({ adv: w / perUnit + 8 + Math.max(0, grow), field, id, tall: ch.normalize('NFD').length > 1 });
    }
    return out;
  });
  return { lines, skipped, cut };
}

// ---------- one word per line ----------
/**
 * Where a fractional word number stands between two words: the first word's letters melt into one drop up to 0.5, the second forms
 * out of it after. `melt` 0 is the plain word at both ends, `spin` is one full turn, `mix` blends colours, pictures and sizes.
 */
export function swapCurve(f: number): { second: boolean; melt: number; gather: number; spread: number; spin: number; mix: number } {
  const half = f < 0.5 ? f * 2 : (1 - f) * 2;
  return {
    second: f >= 0.5,
    melt: smoothstep(0, 0.9, half),
    gather: smoothstep(0, 1, half),
    spread: 4 * half * (1 - half),
    spin: smoothstep(0, 1, f) * Math.PI * 2,
    mix: smoothstep(0.2, 0.8, f),
  };
}

export { wordAt };

/** The radius of each of `count` drops so that all of them in one place make one ball of radius `ball`. */
export function ballRadius(count: number, ball: number, k = 0.465): number {
  let grown = 0;
  for (let i = 1; i < count; i++) grown += Math.max(0, 1 - grown / 4) ** 2;
  return ball - (k / 4) * grown;
}

/** Colours of one line of "Colors per word": two panel colours and, after them, how much the walls take them. */
export function wordColors(text: string, word: number): { a: number[]; b: number[]; wash: number | null } | null {
  const m = /^\s*#([0-9a-f]{6})\s+#([0-9a-f]{6})(?:\s+([0-9.]+))?/i.exec(text.split('\n')[word] ?? '');
  if (!m) return null;
  const rgb = (hex: string) => [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const wash = m[3] === undefined ? NaN : Number(m[3]);
  return { a: rgb(m[1]), b: rgb(m[2]), wash: Number.isFinite(wash) ? Math.min(1, Math.max(0, wash)) : null };
}

/** What stands in the middle for one word: the placed shapes, and the fields they use. */
interface Scene {
  letters: { x: number; y: number; size: number; rz: number; id: string; field: Field }[];
  floor: number;
  halfWidth: number;
  unit: number;
  chubby: number;
  tileCentre: number;
  symbol: boolean;
}

// ---------- the two droplets ----------
/** Distance of the camera from the plane of the letters (as in the shader). */
const CAMERA = 9;
/** One beside each end (two at one end would read as a colon): `y` and `r` are height and size, `spin` the way round, `from` the start. */
const MOONS = [
  { side: -1, y: 0.28, r: 0.115, spin: 1, from: 0.6 },
  { side: 1, y: -0.22, r: 0.082, spin: -1, from: 2.4 },
];

/**
 * The droplets circle beside the two ends of the word: never above or below a letter, where one would read as an accent or a dot.
 * All lengths are as seen on screen, in world units at the plane of the letters; `halfWidth` and `textHalf` are the half size of the
 * words, `frameHalf` half the width of the picture. Where the frame leaves little room they shrink.
 */
export function sideDroplets(turn: number, halfWidth: number, textHalf: number, frameHalf: number, scale: number): { x: number; y: number; z: number; r: number }[] {
  // clear of the letters' sway, and far enough that the shader does not melt a droplet onto the end letter
  const gap = 0.16;
  const room = frameHalf - halfWidth - gap;
  return MOONS.map((o) => {
    const a = o.from + turn * o.spin;
    const z = Math.sin(a) * 0.45;
    // nearer looks bigger: keep room for that
    const near = CAMERA / (CAMERA - 0.45);
    const r = Math.max(0, Math.min(o.r * scale, room / (2 * near)));
    const orbit = Math.max(0, Math.min(0.09, room / 2 - r * near));
    const x = o.side * (halfWidth + gap + r * near + orbit * (1 + Math.cos(a)));
    const y = textHalf * o.y + Math.sin(a) * Math.min(0.14, textHalf * 0.22);
    return { x, y, z, r: (r * CAMERA) / (CAMERA - z) };
  });
}

// ---------- dents ----------
interface Dent {
  x: number;
  y: number;
  depth: number;
  phase: number;
}

/**
 * Dents from the history of the press: every stretch during which the pointer was down is one dent, at the place where it was,
 * pushed in by a spring that rings after the finger lets go. A pure function of what the wires carried over the last moments.
 */
function dentsFrom(samples: { press: number; x: number; y: number }[], strength: number): Dent[] {
  const out: Dent[] = [];
  const n = samples.length;
  let i = 0;
  while (i < n) {
    if (samples[i].press <= 0.05) {
      i++;
      continue;
    }
    let end = i;
    while (end + 1 < n && samples[end + 1].press > 0.05) end++;
    let a = 0, v = 1.4 * strength * Math.min(1, samples[i].press);
    for (let k = i; k < n; k++) {
      const target = k <= end ? 0.17 * strength * samples[k].press : 0;
      for (let step = 0; step < 4; step++) {
        const dt = 1 / (DENT_RATE * 4);
        v += ((target - a) * 190 - v * 6.2) * dt;
        a += v * dt;
      }
    }
    if (Math.abs(a) > 0.003) out.push({ x: samples[end].x, y: samples[end].y, depth: a, phase: ((n - i) / DENT_RATE) * 24 });
    i = end + 1;
  }
  return out.slice(-MAX_DENTS);
}

export default defineNode({
  id: 'chrome-text',
  title: 'Inflated Text',
  category: 'generate',
  defaultPins: ['text', 'index', 'melt', 'motion', 'tint', 'transparent'],
  description: 'Soft balloon letters of liquid chrome that mirror a photo studio hung with your pictures. Melt them into drops, poke them with the pointer.',
  keywords: ['chrome', 'balloon', 'foil', '3d text', 'mirror', 'metal', 'liquid', 'bubble letters', 'inflate', 'title', 'melt', 'silver', 'headline'],
  guide: {
    does: 'Blows words up into shiny chrome balloons. The colours you see are reflections: up to sixteen pictures hang around the letters like screens in a studio.',
    steps: [
      'It works as added: type your word into Text. An empty Text shows nothing.',
      'Wire pictures or videos into Reflections (up to 16). Without any, made-up colour panels are used.',
      'For several words or symbols, tick One word per line and wire a number into Word number.',
      'To poke it, switch on Poke and wire Page Input Visitor in, or numbers into Pointer X, Pointer Y and Press.',
    ],
    seeAlso: ['text', 'bloom', 'grain'],
  },
  visitor: { pointerX: 'pointerX', pointerY: 'pointerY', press: 'press', fingerX: 'fingerX', fingerY: 'fingerY' },
  inputs: {
    visitor: { type: 'visitor', label: 'Visitor', hint: VISITOR_HINT },
    size: { type: 'image', label: 'Size from' },
    reflections: { type: 'image', multi: true, label: 'Reflections', addLabel: 'Add a picture' },
    reflectionsNext: { type: 'image', multi: true, label: 'Next reflections', addLabel: 'Add a picture', visibleIf: (p) => p.perLine === true, hint: 'The pictures for the next word, such as the Next output of a Media Switcher. They fade in while the letters change.' },
    shape: { type: 'image', label: 'Shape picture', hint: 'A logo or drawing to inflate instead of the text: its transparency (or what differs from its corner) is the shape.' },
    pointerX: { type: 'number', label: 'Pointer X', lazy: true, visibleIf: (p) => p.poke === true, hint: '-1 left to 1 right.' },
    pointerY: { type: 'number', label: 'Pointer Y', lazy: true, visibleIf: (p) => p.poke === true, hint: '-1 bottom to 1 top.' },
    press: { type: 'number', label: 'Press', lazy: true, visibleIf: (p) => p.poke === true, hint: 'Above 0 pushes a dent in at the pointer.' },
    fingerX: { type: 'number', label: 'Finger X', lazy: true, visibleIf: (p) => p.poke === true && p.hands === true, hint: 'Where the finger really is, -1 to 1, such as Finger X of a Page Input. Unwired, Pointer X is used.' },
    fingerY: { type: 'number', label: 'Finger Y', lazy: true, visibleIf: (p) => p.poke === true && p.hands === true, hint: 'Where the finger really is, -1 bottom to 1 top.' },
  },
  outputs: { image: { type: 'image', label: 'Image' } },
  params: {
    text: { type: 'string', multiline: true, default: 'HELLO', label: 'Text' },
    perLine: { type: 'bool', default: false, label: 'One word per line', hint: `Each line of Text is shown on its own, chosen by Word number. A line such as :heart: is a symbol: ${SYMBOL_NAMES.join(', ')}.` },
    index: { type: 'number', default: 0, min: -100000, max: 100000, softMin: 0, softMax: 8, step: 0.01, label: 'Word number', visibleIf: (p) => p.perLine === true, hint: '0 is the first line. In between, the letters melt and come out as the next word.' },
    stack: { type: 'bool', default: true, label: 'Stack when tall', visibleIf: (p) => p.perLine === true, hint: 'In an upright picture the letters stand under each other.' },
    colors: { type: 'string', multiline: true, default: '', label: 'Colors per word', group: 'Scene', visibleIf: (p) => p.perLine === true, hint: 'One line per word: two colors such as #ff2a10 #1d5cff, then 0 to 1 for Color walls. A missing line uses the settings below.' },
    lettering: {
      type: 'enum',
      default: 'balloon',
      label: 'Lettering',
      options: [
        { value: 'balloon', label: 'Round balloon' },
        { value: 'font', label: 'A font' },
      ],
    },
    font: { type: 'string', kind: 'font', default: 'sans-serif', label: 'Font', visibleIf: (p) => p.lettering === 'font' },
    weight: { type: 'number', default: 800, min: 100, max: 900, step: 100, integer: true, label: 'Weight', visibleIf: (p) => p.lettering === 'font' },
    italic: { type: 'bool', default: false, label: 'Italic', visibleIf: (p) => p.lettering === 'font' },
    scale: { type: 'number', default: 1, min: 0.2, max: 2, step: 0.01, label: 'Size' },
    tallScale: { type: 'number', default: 1, min: 0.2, max: 2, step: 0.01, label: 'Tall: size', advanced: true, hint: 'Multiplies Size in upright pictures, such as on a phone.' },
    shift: { type: 'number', default: 0, min: -1, max: 1, step: 0.01, label: 'Up or down', hint: 'Moves everything up (above 0) or down, in half picture heights.' },
    tallShift: { type: 'number', default: 0, min: -1, max: 1, step: 0.01, label: 'Tall: up or down', advanced: true, hint: 'Added to Up or down in upright pictures, such as on a phone.' },
    thickness: { type: 'number', default: 1, min: 0.6, max: 1.5, step: 0.01, label: 'Thickness' },
    melt: { type: 'number', default: 0, min: 0, max: 1, step: 0.01, label: 'Melt', hint: '0 = letters, 1 = a pool. With Springy letters: rising, they pour into a puddle along the bottom; falling, they spring back up.' },
    motion: { type: 'number', default: 0, min: 0, max: 8, step: 1, unit: 'cycles', label: 'Motion', hint: 'Letters sway and drops circle, this many times. 0 = still.' },
    tint: { type: 'color', default: [1, 1, 1, 1], label: 'Tint', group: 'Material', hint: 'White is plain chrome. Gold, pink or blue make coloured foil.' },
    roughness: { type: 'number', default: 0, min: 0, max: 1, step: 0.01, label: 'Roughness', group: 'Material', hint: '0 = mirror, higher = brushed.' },
    rainbow: { type: 'number', default: 1, min: 0, max: 2, step: 0.01, label: 'Rainbow rim', group: 'Material', advanced: true },
    seam: { type: 'number', default: 1, min: 0, max: 2, step: 0.01, label: 'Foil seam', group: 'Material', advanced: true },
    droplets: { type: 'bool', default: true, label: 'Droplets', group: 'Scene' },
    floor: { type: 'bool', default: true, label: 'Floor', group: 'Scene', hint: 'Soft shadow, coloured bounce and a faint reflection.' },
    transparent: { type: 'bool', default: false, label: 'Transparent', group: 'Scene', hint: 'No background: lay the letters over another picture.' },
    background: { type: 'color', default: [1, 1, 1, 1], label: 'Background', group: 'Scene', visibleIf: (p) => p.transparent !== true },
    panelA: { type: 'color', default: [1, 0.165, 0.063, 1], label: 'Panel color 1', group: 'Scene' },
    panelB: { type: 'color', default: [0.114, 0.361, 1, 1], label: 'Panel color 2', group: 'Scene' },
    wash: { type: 'number', default: 0, min: 0, max: 1, step: 0.01, label: 'Color walls', group: 'Scene', hint: 'Paints the studio walls in the two panel colors, which tints the whole object.' },
    poke: { type: 'bool', default: false, label: 'Poke', group: 'Pointer', hint: 'Shows the Pointer X, Pointer Y and Press inputs.' },
    hands: { type: 'bool', default: false, label: 'Springy letters', group: 'Pointer', visibleIf: (p) => p.poke === true, hint: 'Balloons on springs: poke, grab and pull them apart, throw off drops, and words change with a spin through one blob. Moves by itself while time runs.' },
    dent: { type: 'number', default: 1, min: 0, max: 2, step: 0.01, label: 'Dent depth', group: 'Pointer', visibleIf: (p) => p.poke === true },
    quality: {
      type: 'enum',
      default: 'auto',
      label: 'Quality',
      group: 'Quality',
      advanced: true,
      options: [
        { value: 'auto', label: 'Automatic' },
        { value: 'high', label: 'High' },
        { value: 'medium', label: 'Medium' },
        { value: 'low', label: 'Low' },
      ],
    },
  },
  summary: (p, wired) => {
    if (wired?.has('shape')) return wired.has('reflections') ? 'Picture inflated · your reflections' : 'Picture inflated · colour panels';
    const lines = String(p.text).split('\n').filter((l) => l.trim());
    if (p.perLine && lines.length) return `${lines.length} words · ${wired?.has('reflections') ? 'your reflections' : 'colour panels'}`;
    const first = String(p.text).split('\n')[0].trim();
    if (!String(p.text).trim()) return 'Type some text';
    return `${first.length > 20 ? `${first.slice(0, 20)}…` : first} · ${wired?.has('reflections') ? 'your reflections' : 'colour panels'}`;
  },
  async render(ctx) {
    const p = ctx.params;
    const gpu = ctx.gpu;
    const frame = ctx.in.size ?? ctx.canvas;
    const W = frame.width, H = frame.height;
    const perLine = p.perLine === true && !ctx.in.shape;
    // one word per line can keep its row in an upright picture
    const portrait = W / H < 0.8 && !(perLine && !p.stack);
    const thick = p.thickness;
    const shapePic = ctx.in.shape as ImageValue | null;
    const transparent = p.transparent;
    const bg = p.background as ColorValue;
    const back: [number, number, number, number] = transparent ? [0, 0, 0, 0] : [bg[0] * bg[3], bg[1] * bg[3], bg[2] * bg[3], bg[3]];
    const blank = () => ({ image: gpu.pass({ label: 'inflate-blank', size: frame, uniforms: { back }, wgsl: 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return u.back; }' }) });

    // ---- what is inflated
    const words = perLine ? String(p.text).split('\n').map((l) => l.trim()).filter(Boolean) : [];
    const at = wordAt(p.index, Math.max(1, words.length));
    const swap = perLine && at.f > 0 ? swapCurve(at.f) : null;
    const lettersOf = (text: string): Lettered => {
      if (p.lettering === 'font') {
        const made = fontLetters(ctx.host, text, p.font, p.weight, p.italic, thick);
        if (made) return made;
        ctx.note('Fonts need the app: showing the round balloon lettering');
      }
      return balloonLetters(text, thick);
    };
    const sceneOfLines = (made: Lettered, one: boolean): Scene => {
      const flat = made.lines[0] ?? [];
      const layout = one && flat.length && flat.every(Boolean) ? arrangeWord(flat as LetterSpec[], portrait) : arrange(made.lines, portrait);
      return {
        letters: layout.letters.map((l) => ({ x: l.x, y: l.y, size: l.size, rz: l.rz, id: l.letter.id, field: l.letter.field })),
        floor: layout.floor,
        halfWidth: layout.halfWidth,
        unit: layout.unit,
        chubby: layout.letters.length > 4 ? (one ? 1.08 : 1.06) : 1,
        tileCentre: 0.5 + (50 - TILE_Y) / TILE,
        symbol: false,
      };
    };
    /** One line of the list as a scene, or null when nothing of it can be inflated. */
    const sceneOfWord = (word: string): Scene | null => {
      const name = symbolName(word);
      if (name) {
        const field = symbolField(name, thick)!;
        const size = portrait ? 3.05 : 2.72;
        return {
          letters: [{ x: 0, y: portrait ? 0.05 : 0.02, size, rz: 0, id: `:${name}`, field }],
          floor: portrait ? -1.7 : -1.3,
          halfWidth: field.box[0] * size,
          unit: 0.0134,
          chubby: 1,
          tileCentre: 0.5,
          symbol: true,
        };
      }
      const made = lettersOf(word);
      if (!made.lines.some((l) => l.some(Boolean))) return null;
      return sceneOfLines(made, true);
    };

    const hands = p.poke === true && p.hands === true && !ctx.in.shape;
    let scene: Scene | null = null;
    /** The sizes of the other end of a change of words. */
    let other: Scene | null = null;
    if (!shapePic) {
      if (!String(p.text).trim()) {
        ctx.note('Type some text, or wire a Shape picture');
        return blank();
      }
      if (perLine && !hands) {
        const here = sceneOfWord(words[at.word]);
        // the next word's fields are made ahead of time, so the change never waits for them
        const there = sceneOfWord(words[at.next]);
        scene = swap?.second ? there : here;
        other = swap ? (swap.second ? here : there) : null;
      } else if (!hands) {
        const letters = lettersOf(p.text);
        if (letters.lines.some((l) => l.some(Boolean))) scene = sceneOfLines(letters, false);
        if (letters.cut) ctx.note(`Only the first ${MAX_LETTERS} letters are shown`);
        else if (letters.skipped.length) ctx.note(`No balloon shape for: ${[...new Set(letters.skipped)].join(' ')}`);
      }
      if (!scene && !hands) {
        ctx.note('None of these characters can be inflated: try letters or numbers');
        return blank();
      }
    }

    // ---- time: everything that moves comes round with the loop
    let turn = 0, turns = 0;
    if (p.motion !== 0) {
      const c = rateClock(ctx.time, p, 'motion');
      turns = c.loop ? Math.max(1, Math.round(c.cycles)) : c.cycles;
      turn = c.phase * turns * Math.PI * 2;
    }
    const moving = p.motion !== 0 ? 1 : 0;

    // ---- the pointer
    let px = 0, py = 0, dents: Dent[] = [];
    if (p.poke) {
      const num = async (name: 'pointerX' | 'pointerY' | 'press', seconds?: number): Promise<number> => {
        const v = await ctx.pull(name, seconds === undefined ? undefined : { seconds });
        return typeof v === 'number' && Number.isFinite(v) ? v : 0;
      };
      px = await num('pointerX');
      py = await num('pointerY');
      if (!hands && ctx.inputSignature('press')) {
        const now = await num('press');
        const t = ctx.time;
        const samples: { press: number; x: number; y: number }[] = [];
        const count = Math.round(DENT_SECONDS * DENT_RATE);
        const varies = ctx.inputVaries('press');
        if (!varies) {
          const held = { press: now, x: px, y: py };
          for (let k = 0; k < count; k++) samples.push(held);
        } else {
          for (let k = count - 1; k >= 0; k--) {
            let at = t.seconds - k / DENT_RATE;
            if (at < 0) at = t.loop ? ((at % t.loopSeconds) + t.loopSeconds) % t.loopSeconds : 0;
            const press = await num('press', at);
            samples.push({ press, x: press > 0.05 ? await num('pointerX', at) : 0, y: press > 0.05 ? await num('pointerY', at) : 0 });
          }
        }
        dents = dentsFrom(samples, p.dent);
      }
    }

    // ---- where everything stands
    // words set one per line leave a little more room under them in an upright picture. Springy letters in a phone's tall
    // picture leave the room of the words under them, which is as wide as the phone, not as tall
    const roomy = perLine && p.poke === true && p.hands === true && W / H < 0.6 ? H - 0.641 * W : H * (perLine ? 0.71 : 0.8);
    const ppu = (portrait ? Math.min(W / 2.75, roomy / 4.7) : Math.min(W / 5.7, H / 3.55)) * p.scale * (W / H < 0.8 ? p.tallScale : 1);
    // everything that stands, floats or lies in the picture is placed from this height
    const cy = H * ((portrait ? 0.46 : 0.47) - (p.shift + (W / H < 0.8 ? p.tallShift : 0)) / 2);

    // ---- springy letters: the finger, the change of words and everything that swings, kept from picture to picture
    let sim: BalloonSim | null = null;
    let kept: Hands | null = null;
    const m01 = Math.min(1, Math.max(0, p.melt));
    if (hands) {
      const list = perLine ? words : [String(p.text)];
      const made = new Map<number, Scene | null>();
      const sceneOf = (film: number): Scene | null => {
        const k = ((film % list.length) + list.length) % list.length;
        if (!made.has(k)) {
          if (perLine) made.set(k, sceneOfWord(list[k]));
          else {
            const letters = lettersOf(list[k]);
            made.set(k, letters.lines.some((l) => l.some(Boolean)) ? sceneOfLines(letters, false) : null);
          }
        }
        return made.get(k)!;
      };
      const homesOf = (film: number): { homes: Home[]; floor: number } => {
        const s = sceneOf(film);
        const homes = (s?.letters ?? []).map((l): Home => {
          const R = l.field.r * l.size * s!.chubby;
          return { x: l.x, y: l.y, size: l.size, rz: l.rz, R, field: l.field, half: [l.field.box[0] * l.size + 0.05, l.field.box[1] * l.size + 0.05, R * 1.12 + (s!.symbol ? 0.46 : p.lettering === 'font' ? 0.3 : 0.08)] };
        });
        return { homes, floor: s?.floor ?? -1.2 };
      };
      const value = async (name: 'press' | 'pointerX' | 'pointerY' | 'fingerX' | 'fingerY', or = 0): Promise<number> => {
        const v = ctx.inputSignature(name) ? await ctx.pull(name) : null;
        return typeof v === 'number' && Number.isFinite(v) ? v : or;
      };
      const press = await value('press');
      const fx = await value('fingerX', px), fy = await value('fingerY', py);
      const state = once<Hands>(ctx.gpu, `balloon hands ${ctx.nodeId}`, () => ({ sim: null, key: '', at: 0, press: 0, down: false, tap: false, index: 0, rest: '', baked: 0, bakeAt: 0 }));
      const key = `${p.text}|${p.lettering}|${p.font}|${p.thickness}|${portrait}|${perLine}`;
      const now = ctx.time.seconds;
      let dt = now - state.at;
      // on a live page the clock never takes the visitor back: one picture's time passes
      if (dt < 0 && livePage(ctx.gpu.device)) dt = 1 / 60;
      const index = perLine ? p.index : 0;
      const bottom = -(H - cy) / ppu;
      const old = state.sim;
      // time went back or jumped (a scrub, another picture on its own): everything stands at rest again. The same moment asked
      // again changes nothing, unless the word has jumped; a picture that never moved in time shows the word it is asked for.
      const jumped = !!old && dt === 0 && (old.time === 0 ? old.film !== Math.round(unwound(index, old.film, list.length)) : Math.abs(unwound(index, state.index, list.length) - state.index) >= 0.999);
      if (!old || state.key !== key || dt < 0 || dt > 2 || jumped) {
        const first = homesOf(Math.round(index));
        state.sim = new BalloonSim(index, first.homes, first.floor);
        state.sim.rest(m01, bottom);
        Object.assign(state, { key, press: 0, down: false, tap: false, rest: '', baked: 0, bakeAt: 0 });
      } else if (old.time === 0 && dt === 0 && old.paged !== m01 >= 0.5) old.rest(m01, bottom);
      // the page's Press is eased: while it rises the finger is down, while it falls it has lifted
      if (press > state.press + 1e-4) {
        state.down = true;
        state.tap = true;
      } else if (press < state.press - 1e-4 || press <= 0.05) state.down = false;
      state.press = press;
      state.at = now;
      state.index = index;
      sim = state.sim!;
      kept = state;
      if (dt > 0 && dt <= 2) {
        // a press shorter than the time between two steps is still felt once
        const finger = { x: (fx * W) / 2 / ppu, y: (cy - ((1 - fy) / 2) * H) / ppu, down: state.down || state.tap };
        state.tap = false;
        sim.step({ dt, index, count: list.length, finger, tiltX: px, tiltY: py, halfW: W / 2 / ppu, portrait, melt: m01, bottom, greet: true }, homesOf);
        // the shapes of the other words are made ahead, one now and then, the neighbours first
        if (perLine && sim.time > 2.5 && sim.time >= state.bakeAt && sim.settled && !state.down && state.baked < list.length - 1) {
          const k = ++state.baked;
          const next = sceneOf(sim.film + (k % 2 ? (k + 1) / 2 : -k / 2));
          if (next && k <= 2) {
            const unique = new Map(next.letters.map((l) => [l.id, l.field]));
            atlasOf(ctx.gpu, `${p.lettering}|${thick}|${[...unique.keys()].join(' ')}`, [...unique.values()]);
          }
          state.bakeAt = sim.time + 0.12;
        }
      }
      scene = sceneOf(sim.shown);
      if (!scene) {
        ctx.note('None of these characters can be inflated: try letters or numbers');
        return blank();
      }
    }

    interface Body { x: number; y: number; size: number; rz: number; tile: number; R: number; half: [number, number, number] }
    const bodies: Body[] = [];
    let floorY = -1.2, halfWidth = 1, unit = 0.0134;
    let atlasTex: { texture: GPUTexture }, cols = 1, tileCentre = 0.5 + (50 - TILE_Y) / TILE;
    let shapeImage: ImageValue | null = null;

    if (shapePic) {
      const aspect = shapePic.width / shapePic.height;
      const [mw, mh] = portrait ? [2.3, 3.6] : [4.6, 2.5];
      const wide = Math.min(mw, mh * aspect);
      const tall = wide / aspect;
      const size = Math.max(wide, tall) / 0.78;
      const fit: [number, number] = [wide / size, tall / size];
      const r = 0.05 * thick;
      shapeImage = shapeField(gpu, shapePic, fit, r);
      atlasTex = shapeImage;
      tileCentre = 0.5;
      const R = r * size;
      bodies.push({ x: 0, y: 0, size, rz: 0, tile: 0, R, half: [wide / 2 + 0.03, tall / 2 + 0.03, R * 1.12 + 0.46] });
      floorY = -tall / 2 - 0.3;
      halfWidth = wide / 2;
    } else {
      const shown = scene!;
      const unique = new Map<string, Field>();
      for (const l of shown.letters) unique.set(l.id, l.field);
      const ids = [...unique.keys()];
      const atlas = atlasOf(gpu, `${p.lettering}|${thick}|${ids.join(' ')}`, ids.map((id) => unique.get(id)!));
      atlasTex = atlas;
      cols = atlas.cols;
      tileCentre = shown.tileCentre;
      for (const l of shown.letters) {
        const f = l.field;
        const R = f.r * l.size * shown.chubby;
        bodies.push({
          x: l.x, y: l.y, size: l.size, rz: l.rz, tile: ids.indexOf(l.id), R,
          half: [f.box[0] * l.size + 0.05, f.box[1] * l.size + 0.05, R * 1.12 + (shown.symbol ? 0.46 : p.lettering === 'font' ? 0.3 : 0.08)],
        });
      }
      floorY = shown.floor;
      halfWidth = shown.halfWidth;
      unit = shown.unit;
      if (sim) floorY = sim.floor;
      if (swap && other) {
        // floor, droplets and shadow glide from one word to the other
        const t = swap.second ? 1 - swap.mix : swap.mix;
        floorY += (other.floor - floorY) * t;
        halfWidth += (other.halfWidth - halfWidth) * t;
        unit += (other.unit - unit) * t;
      }
    }

    // ---- melting: letters turn into drops, fall, and become a pool
    const m = sim ? 0 : Math.min(1, Math.max(0, p.melt));
    let morph = smoothstep(0, 0.75, m);
    const fall = smoothstep(0.2, 1, m);
    const pool = smoothstep(0.4, 1, m);
    let meltR = Math.min(0.62, Math.max(0.18, unit * 40)) * (1 - 0.4 * pool);
    const change = swap && m === 0 && !sim ? swap : null;
    if (change) {
      // all drops come together into one ball, the same size whatever the number of letters
      meltR = ballRadius(bodies.length, portrait ? 0.8 : 0.82);
      morph = change.melt;
    }

    const puddle = sim ? Math.min(1, sim.pool) : 0;
    if (sim) {
      morph = sim.melt;
      meltR = (portrait ? 0.62 : 0.6) * (1 - 0.45 * puddle);
    }
    // the springy letters' puddle: its height, a band along the bottom (about 46 screen pixels on a phone, 58 on a computer)
    const poolTop = sim ? -(H - cy) / ppu - 0.5 + puddle * (0.5 + (H * (portrait ? 0.055 : 0.072)) / ppu - 0.17) : 0;

    const data = new Float32Array(5 * DATA_ROWS * 4);
    const put = (row: number, col: number, ...v: number[]) => data.set(v, (row * 5 + col) * 4);
    const poses = sim?.poses();
    bodies.forEach((b, i) => {
      const pose = poses?.[i];
      if (pose) {
        const [c0, c1, c2] = axes(pose.rx, pose.ry, pose.rz);
        put(i, 0, pose.x, pose.y, pose.z, b.size);
        put(i, 1, ...c0, b.tile);
        put(i, 2, ...c1, b.R);
        put(i, 3, ...c2, b.R * 1.12);
        put(i, 4, ...b.half, Math.hypot(...b.half));
        return;
      }
      const bob = moving;
      let x = b.x * (1 + 0.04 * fall) + bob * Math.sin(turn + i * 1.9) * 0.025;
      let y = b.y + bob * Math.sin(turn * 2 + i * 2.3) * 0.045;
      y += (floorY + meltR * (0.45 + 0.3 * hash(i + 3)) - y) * fall;
      let z = bob * Math.sin(turn + i) * 0.04;
      // a fixed small turn per letter keeps the reflections from repeating even when nothing moves
      const rx = Math.sin(i * 1.7 + 0.4) * 0.05 + bob * Math.sin(turn + i) * 0.07 - py * 0.2;
      let ry = Math.sin(i * 2.6 + 1.1) * 0.1 + bob * Math.sin(turn + i * 2.6) * 0.16 + px * 0.34;
      let rz = b.rz + bob * Math.sin(turn * 2 + i * 3.1) * 0.03;
      let half = b.half;
      if (change) {
        const a = change.spin * 0.5 + (i * Math.PI * 2) / bodies.length;
        const keep = 1 - change.gather;
        x = x * keep + Math.cos(a) * 0.28 * change.spread;
        y = y * keep + Math.sin(a * 1.3) * 0.2 * change.spread;
        z = z * keep + Math.sin(a) * 0.18 * change.spread;
        rz *= keep;
        ry += change.spin;
        half = half.map((h) => h + (meltR - h) * change.gather) as [number, number, number];
      }
      const cx = Math.cos(rx), sx = Math.sin(rx), cyy = Math.cos(ry), sy = Math.sin(ry), cz = Math.cos(rz), sz = Math.sin(rz);
      // body -> world = Ry * Rx * Rz; its columns are the body's axes
      const col0 = [cyy * cz + sy * sx * sz, cx * sz, -sy * cz + cyy * sx * sz];
      const col1 = [-cyy * sz + sy * sx * cz, cx * cz, sy * sz + cyy * sx * cz];
      const col2 = [sy * cx, -sx, cyy * cx];
      put(i, 0, x, y, z, b.size);
      put(i, 1, ...col0, b.tile);
      put(i, 2, ...col1, b.R);
      put(i, 3, ...col2, b.R * 1.12);
      put(i, 4, ...half, Math.hypot(...half));
    });

    // drops: two small satellites that never quite leave, and while melting the drips
    let drops = 0;
    const drop = (x: number, y: number, z: number, r: number) => {
      if (drops < MAX_DROPS && r > 0.012) put(ROW_DROPS + drops++, 0, x, y, z, r);
    };
    const textHalf = Math.max(0.5, -floorY - 0.3);
    if (sim) {
      if (puddle > 0.001) {
        // swells in the puddle
        for (let k = 0; k < 6; k++) {
          const x = (((k + 0.5) / 6 - 0.5) * W) / ppu + Math.sin(sim.time * 0.5 + k * 2.2) * 0.2;
          drop(x, poolTop + 0.02 + Math.sin(sim.time * 1.3 + k * 1.7) * 0.1, 0, 0.07 + (0.06 * (k % 3)) / 2);
        }
      }
      for (const d of sim.balls(portrait)) if (p.droplets) drop(d.x, d.y, d.z, d.r);
    } else if (p.droplets && pool < 0.05) {
      // with words that change, the two droplets stay small: they are company, not letters
      const scale = Math.min(1.2, Math.max(0.5, unit / 0.0134)) * (perLine ? 0.7 : 1);
      for (const d of sideDroplets(turn, halfWidth, textHalf, W / 2 / ppu, scale)) {
        // placed as seen on screen: undo the perspective, so depth never carries one in over the letters
        const persp = (CAMERA - d.z) / CAMERA;
        drop(d.x * persp, d.y * persp, d.z, d.r * persp);
      }
    }
    if (m > 0.02 && m < 0.999) {
      const swell = Math.sin(Math.PI * Math.min(1, m * 1.05));
      for (let k = 0; k < 11; k++) {
        const b = bodies[k % bodies.length];
        const t = turns ? (((turn / (Math.PI * 2)) + hash(k)) % 1 + 1) % 1 : hash(k);
        const from = b.y - b.half[1] * 0.6 - (b.y - floorY - meltR) * fall;
        drop(b.x + (hash(k + 11) - 0.5) * b.half[0] * 1.6, from + (floorY + 0.05 - from) * t * t, (hash(k + 29) - 0.5) * 0.4, (0.05 + 0.09 * hash(k + 41)) * swell * (1 - t * 0.35));
      }
    }
    if (pool > 0.01) {
      for (let k = 0; k < 5; k++) {
        drop(((k + 0.5) / 5 - 0.5) * halfWidth * 2 + Math.sin(turn + k * 2.2) * 0.2, floorY + 0.12 + Math.sin(turn * 2 + k * 1.7) * 0.07 * moving, 0, (0.08 + 0.05 * (k % 3)) * pool);
      }
    }

    dents.forEach((d, i) => {
      const z = bodies[0].R;
      const persp = (9 - z) / 9;
      const sxp = (d.x * W) / 2;
      const syp = cy - ((1 - d.y) / 2) * H;
      put(ROW_DENTS + i, 0, (sxp / ppu) * persp, (syp / ppu) * persp, z, d.depth);
      put(ROW_DENTS + i, 1, d.phase);
    });
    const pushed = sim?.pushed() ?? [];
    pushed.forEach((d, i) => {
      put(ROW_DENTS + i, 0, d.x, d.y, d.z, d.depth);
      put(ROW_DENTS + i, 1, sim!.time * 24);
    });

    // ---- the stills around the studio
    const wiredPictures = (list: unknown) => ((list ?? []) as (ImageValue | null)[]).filter((x): x is ImageValue => !!x).slice(0, MAX_STILLS);
    const pictures = wiredPictures(ctx.in.reflections);
    const coming = perLine ? wiredPictures(ctx.in.reflectionsNext) : [];
    // one height for both ends of a change, so they can be faded into each other
    const tall = STILL_H * stillCells(Math.max(pictures.length, coming.length));
    let stills: ImageValue, spare: boolean;
    if (sim && kept && perLine) {
      // the change of the springy letters runs on its own clock, not on the word number: each end's pictures are found by
      // where the number stands now, and the old word's are the ones kept from when it stood still
      const count = words.length;
      const round = (n: number) => ((n % count) + count) % count;
      const setOf = (film: number) => (round(film) === at.word ? pictures : round(film) === at.next && coming.length ? coming : null);
      const to = stillsOf(gpu, setOf(sim.film) ?? pictures, tall);
      const t = sim.mix;
      const before = setOf(sim.from);
      const from = t >= 1 ? null : before ? stillsOf(gpu, before, tall) : keptStills(gpu).has(kept.rest) ? { image: keptStills(gpu).get(kept.rest)!, own: false } : null;
      if (from && from.image.height === tall) {
        stills = gpu.pass({ label: 'inflate-stills-fade', size: { width: PYRAMID_W, height: tall, unit: 1 }, textures: { a: from.image, b: to.image }, uniforms: { t }, wgsl: FADE_WGSL });
        spare = true;
        if (from.own) gpu.recycle(from.image);
        if (to.own) gpu.recycle(to.image);
      } else {
        stills = to.image;
        spare = to.own;
      }
      if (t >= 1) {
        kept.rest = stillsName(setOf(sim.film) ?? pictures, tall);
        // the next word's pictures are ready before it is asked for
        if (coming.length && sim.settled && sim.time > 1 && at.f === 0) {
          const ahead = stillsOf(gpu, coming, tall);
          if (ahead.own) gpu.recycle(ahead.image);
        }
      }
    } else {
      const fade = swap && coming.length ? swap.mix : 0;
      const a = stillsOf(gpu, fade >= 1 ? coming : pictures, tall);
      stills = a.image;
      spare = a.own;
      if (fade > 0 && fade < 1) {
        const b = stillsOf(gpu, coming, tall);
        stills = gpu.pass({ label: 'inflate-stills-fade', size: { width: PYRAMID_W, height: tall, unit: 1 }, textures: { a: a.image, b: b.image }, uniforms: { t: fade }, wgsl: FADE_WGSL });
        spare = true;
        if (a.own) gpu.recycle(a.image);
        if (b.own) gpu.recycle(b.image);
      }
    }

    // ---- the picture
    // Automatic: shapes at half size, smoothed between (see the shaders); a phone goes without the bounce between balloons and the reflection in the floor
    const light = p.quality === 'auto' && lightDevice();
    const quality = p.quality === 'auto' ? (light ? 'auto-light' : 'auto') : p.quality;
    const scaleDown = quality === 'low' ? 0.66 : 1;
    const target = scaleDown === 1 ? frame : { width: Math.max(2, Math.round(W * scaleDown)), height: Math.max(2, Math.round(H * scaleDown)), unit: (frame.unit ?? 1) * scaleDown };
    const k = target.width / W;
    const tint = p.tint as ColorValue;
    const panelA = p.panelA as ColorValue;
    const panelB = p.panelB as ColorValue;
    let gelA = [panelA[0], panelA[1], panelA[2]], gelB = [panelB[0], panelB[1], panelB[2]], wash = p.wash;
    if (perLine && String(p.colors).trim()) {
      const of = (word: number) => {
        const c = wordColors(String(p.colors), word);
        return { a: c?.a ?? gelA, b: c?.b ?? gelB, wash: c?.wash ?? p.wash };
      };
      const own = (film: number) => ((film % words.length) + words.length) % words.length;
      const from = of(sim ? own(sim.from) : at.word), to = of(sim ? own(sim.film) : swap ? at.next : at.word), t = sim ? sim.mix : swap ? swap.mix : 0;
      const blend = (x: number[], y: number[]) => x.map((v, i) => v + (y[i] - v) * t);
      [gelA, gelB, wash] = [blend(from.a, to.a), blend(from.b, to.b), from.wash + (to.wash - from.wash) * t];
    }
    const wave = turns ? turn : 0;
    const letters = { atlas: atlasTex, data: gpu.dataTexture(data, 5, DATA_ROWS) };
    const uniforms = {
      centre: [target.width / 2, cy * k],
      focal: ppu * 9 * k,
      // under the whole puddle the letters are gone
      counts: [sim?.paged && puddle > 0.9 ? 0 : bodies.length, drops, sim ? pushed.length : dents.length],
      wob: sim ? [sim.wob, sim.time] : [0, 0],
      grid: [cols, 1],
      tileCentre,
      melt: morph,
      meltR,
      seam: p.seam,
      rough: p.roughness,
      rainbow: p.rainbow,
      wash,
      tint: [tint[0], tint[1], tint[2]],
      gelA,
      gelB,
      // the screens travel round with springy letters; otherwise they rock with the loop
      drift: sim ? [sim.time * 0.01, sim.time * -0.016, sim.time * 0.022].map((v) => v % 1) : [1, -1.4, 1.9].map((k) => k * Math.sin(turn) * 0.05 * moving),
      sway: sim ? Math.sin(sim.time * 0.23) * 0.05 : Math.sin(turn) * 0.1 * moving,
      pool: sim ? [poolTop, puddle, -1] : [floorY + 0.14, pool, halfWidth + 0.2],
      wave: sim ? [sim.time, 0] : [wave * 2, wave * 3],
      floorY,
      floorA: p.floor ? 1 - Math.min(1, sim ? puddle * 2 : pool * 1.6) : 0,
      quality: quality === 'high' ? [76, 1, 1] : quality === 'medium' ? [60, 1, 0] : quality === 'low' ? [48, 0, 0] : light ? [72, 0, 0] : [72, 1, 1],
      back,
    };
    // Automatic: hits and normals at half size first
    const geo = p.quality === 'auto' ? gpu.pass({ label: 'inflate-shapes', size: { width: Math.ceil(target.width / 2), height: Math.ceil(target.height / 2), unit: (target.unit ?? 1) / 2 }, format: 'rgba16float', textures: letters, uniforms, wgsl: INFLATE_GEOMETRY_WGSL }) : null;
    let image = gpu.pass({
      label: 'inflate',
      size: target,
      textures: geo ? { ...letters, stills, geo } : { ...letters, stills },
      uniforms,
      wgsl: geo ? INFLATE_SHADE_WGSL : INFLATE_WGSL,
    });
    if (geo) gpu.recycle(geo);
    if (spare) gpu.recycle(stills);
    if (shapeImage) gpu.recycle(shapeImage);
    // outlines are one hit or miss a pixel: soften only the pixels on them
    if (geo) {
      const hard = image;
      image = gpu.pass({ label: 'inflate-rim', size: target, textures: { src: hard }, wgsl: RIM_WGSL });
      gpu.recycle(hard);
    }
    if (target !== frame) {
      const small = image;
      image = gpu.pass({ label: 'inflate-up', size: frame, textures: { src: small }, wgsl: 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return textureSampleLevel(src, smp, uv, 0.0); }' });
      gpu.recycle(small);
    }
    // on a live page the balloons turn the pointer into a hand (an item no page belongs to: a tap on one opens nothing)
    if (sim && !sim.paged && livePage(ctx.gpu.device)) {
      image.spots = poses!.slice(0, bodies.length).map((pose, i) => {
        const persp = CAMERA / (CAMERA - pose.z);
        const [hx, hy] = bodies[i].half;
        const x = (W / 2 + pose.x * persp * ppu) / W, y = (cy - pose.y * persp * ppu) / H;
        const w = (hx * 0.9 * ppu) / W, h = (hy * 0.9 * ppu) / H;
        return { item: NO_ITEM, hold: true, quad: [x - w, y - h, x + w, y - h, x + w, y + h, x - w, y + h] };
      });
    }
    return { image };
  },
});
