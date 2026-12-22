import { defineNode } from '../../define';
import { BRAILLE, CHARSETS, GLYPH_H, GLYPH_W, ASCII_PRINTABLE, builtinGlyph, coverage, descriptor, uniqueChars, type Glyph } from '../../lib/fx-ascii-font';
import { colorSources } from '../../lib/color-source';
import { paletteTexture } from '../../lib/fx-util';
import { snapNote, wholeCycles } from '../../lib/loop-snap';
import type { Host, ImageValue, NodeGpu } from '../../types';
import { gaussianBlur } from '../filter/blur.node';
import { isPerSecond, rateClock } from '../../lib/rate-clock';

const MAX_GLYPHS = 256;
const HOST_W = 8;
const HOST_H = 12;
const TERMINAL: Record<string, [number, number, number, number]> = { green: [0.3, 1, 0.4, 1], amber: [1, 0.68, 0.15, 1], white: [0.92, 0.95, 1, 1] };

interface GlyphSet {
  w: number;
  h: number;
  chars: string[];
  glyphs: Glyph[];
}

/** Rasterise characters through the host (system font) into the same cell format as the built-in font. */
function hostGlyph(host: Host, font: string, ch: string): Glyph | null {
  const raster = host.rasterizeText?.bind(host);
  if (!raster) return null;
  const bmp = raster({ text: ch, font, sizePx: 32, weight: 400, italic: false, align: 'left', lineHeight: 1, maxWidthPx: 128 });
  if (!bmp || bmp.width <= 0 || bmp.height <= 0) return null;
  const out = new Float32Array(HOST_W * HOST_H);
  const s = HOST_H / bmp.height;
  const tw = Math.min(HOST_W, bmp.width * s);
  const x0 = (HOST_W - tw) / 2;
  for (let y = 0; y < HOST_H; y++)
    for (let x = 0; x < HOST_W; x++) {
      // area average of the source pixels covered by this cell pixel
      const sx0 = ((x - x0) / tw) * bmp.width;
      const sx1 = ((x + 1 - x0) / tw) * bmp.width;
      const sy0 = (y / HOST_H) * bmp.height;
      const sy1 = ((y + 1) / HOST_H) * bmp.height;
      if (sx1 <= 0 || sx0 >= bmp.width) continue;
      let sum = 0;
      let n = 0;
      for (let yy = Math.floor(sy0); yy < Math.min(bmp.height, Math.ceil(sy1)); yy++)
        for (let xx = Math.max(0, Math.floor(sx0)); xx < Math.min(bmp.width, Math.ceil(sx1)); xx++) { sum += bmp.data[(yy * bmp.width + xx) * 4 + 3] / 255; n++; }
      out[y * HOST_W + x] = n ? sum / n : 0;
    }
  return out;
}

function buildGlyphSet(chars: string[], host: Host, font: string): GlyphSet {
  const useHost = font.trim() !== '' && !!host.rasterizeText;
  const w = useHost ? HOST_W : GLYPH_W;
  const h = useHost ? HOST_H : GLYPH_H;
  const list: { ch: string; g: Glyph; c: number }[] = [];
  for (const ch of chars) {
    const glyph = useHost ? hostGlyph(host, font, ch) ?? (ch === ' ' ? new Float32Array(w * h) : null) : builtinGlyph(ch);
    if (glyph) list.push({ ch, g: glyph, c: coverage(glyph) });
  }
  if (useHost && list.length === 0) return buildGlyphSet(chars, host, '');
  list.sort((a, b) => a.c - b.c);
  let pick = list;
  if (list.length > MAX_GLYPHS) pick = Array.from({ length: MAX_GLYPHS }, (_, i) => list[Math.round((i * (list.length - 1)) / (MAX_GLYPHS - 1))]);
  if (pick.length === 0) {
    const sp = new Float32Array(w * h);
    pick = [{ ch: ' ', g: sp, c: 0 }];
  }
  return { w, h, chars: pick.map((p) => p.ch), glyphs: pick.map((p) => p.g) };
}

/** Characters of the chosen charset, restricted to what the built-in font can draw. */
export function charsetChars(charset: string, custom: string, hostFont: boolean): string[] {
  const src = charset === 'custom' ? custom || CHARSETS.classic : CHARSETS[charset] ?? CHARSETS.classic;
  const chars = uniqueChars(src, (ch) => (hostFont ? true : !!builtinGlyph(ch)));
  if (!chars.includes(' ') && charset !== 'custom' && charset !== 'braille' && charset !== 'binary' && charset !== 'digits' && charset !== 'letters') chars.unshift(' ');
  return chars;
}

function buildTextures(gpu: NodeGpu, set: GlyphSet) {
  const G = set.glyphs.length;
  const atlas = new Float32Array(G * set.w * set.h * 4);
  set.glyphs.forEach((g, i) => {
    for (let y = 0; y < set.h; y++) for (let x = 0; x < set.w; x++) atlas[(y * G * set.w + i * set.w + x) * 4] = g[y * set.w + x];
  });
  let mx = 0.0001;
  const descs = set.glyphs.map((g) => descriptor(g, set.w, set.h, 3));
  for (const d of descs) mx = Math.max(mx, d.reduce((a, b) => a + b, 0) / 9);
  const desc = new Float32Array(G * 3 * 4);
  descs.forEach((d, i) => {
    const n = Array.from(d, (v) => Math.min(1, v / mx));
    const mean = n.reduce((a, b) => a + b, 0) / 9;
    const base = i * 12;
    for (let k = 0; k < 8; k++) desc[base + k] = n[k];
    desc[base + 8] = n[8];
    desc[base + 9] = mean;
  });
  return { atlas: gpu.dataTexture(atlas, G * set.w, set.h), desc: gpu.dataTexture(desc, G * 3, 1) };
}

const MOTIONS = ['still', 'rain', 'scroll', 'type', 'shuffle', 'wave'] as const;
const MOVES = (p: Record<string, unknown>) => p.motion !== 'still' && p.motion !== undefined;
const DIRS: Record<string, [number, number]> = { up: [0, 1], down: [0, -1], left: [1, 0], right: [-1, 0] };

/** The motion's loop-snapped speed and the words for the summary line. Pure (no clock reads), shared by render and summary. */
export function asciiMotionSpeed(speed: number, loop: boolean): number {
  return loop ? wholeCycles(speed, true) : speed;
}

function motionSummary(p: { motion: string; speed: number; direction: string }, clock?: { loop: boolean }): string {
  const loop = !!clock?.loop && !isPerSecond(p, 'speed');
  const eff = asciiMotionSpeed(p.speed, loop);
  const f = (n: number) => String(Math.round(n * 100) / 100);
  const note = loop ? snapNote('speed', p.speed, eff) : '';
  const per = isPerSecond(p, 'speed') ? '/s' : '/loop';
  const what =
    p.motion === 'rain' ? `rain · falling ${f(eff)}${per}`
    : p.motion === 'scroll' ? `scroll ${p.direction} · ${f(eff)} screens${per}`
    : p.motion === 'type' ? `typing on · ${f(eff)}${per}`
    : p.motion === 'shuffle' ? `shuffle · decoding ${f(eff)}${per}`
    : `wave ${p.direction} · ${f(eff)}${per}`;
  return note ? `${what} (${note})` : what;
}

const MOTION_WGSL = /* wgsl */ `
fn h1(a: u32) -> u32 {
  var x = a * 747796405u + 2891336453u;
  x = ((x >> ((x >> 28u) + 4u)) ^ x) * 277803737u;
  return (x >> 22u) ^ x;
}
fn hr(a: u32, b: u32, c: u32) -> f32 {
  return f32(h1(a * 1664525u + h1(b * 22695477u + h1(c + 12345u))) >> 8u) / 16777216.0;
}
// 0 -> 1 over the first 70 percent of a cycle, held, then back to 0 over the last 10 percent (so a loop closes); without Loop it rises once and holds
fn envelope(c: f32) -> f32 {
  if (u.lp > 0.5) {
    let f = fract(c);
    if (f < 0.7) { return f / 0.7; }
    if (f < 0.9) { return 1.0; }
    return 1.0 - (f - 0.9) / 0.1;
  }
  return clamp(c / 0.7, 0.0, 1.0);
}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let ci = vec2i(floor(uv * u.size));
  let s = textureLoad(slot, ci, 0);
  let pic = clamp(s.g, 0.0, 1.0);
  let c = u32(ci.x);
  let r = u32(ci.y);
  let G = u.G;
  var oslot = s.r;
  var bright = 1.0;
  var head = 0.0;
  var cur = 0.0;
  // a random character for this cell that changes now and then (u.nChange times per loop, each cell on its own beat)
  let beat = floor(u.tp * u.nChange + hr(c, r, 11u));
  let idx = select(beat, beat - u.nChange * floor(beat / u.nChange), u.lp > 0.5);
  let rnd = hr(c, r, u32(max(idx, 0.0)) + 100u);
  let rslot = select(0.0, 1.0 + floor(rnd * (G - 1.0)), G > 1.0);
  if (u.kind < 1.5) {
    // rain: one stream per period in every column, with its own speed, gap and offset
    let hc = hr(c, 1u, 7u);
    let hd = hr(c, 2u, 7u);
    let ho = hr(c, 3u, 7u);
    let raw = u.speed * (0.5 + hc);
    let cyc = select(raw, max(1.0, floor(raw + 0.5)), u.lp > 0.5);
    let gap = max(2.0, floor(u.rows * mix(1.4, 0.1, u.density) * (0.4 + 1.2 * hd) + 0.5));
    let L = u.trail + gap;
    let hp = floor(fract(u.tp * cyc + ho) * L);
    let dd = hp - f32(ci.y);
    let d = dd - L * floor(dd / L);
    var R = 0.0;
    if (d < u.trail) {
      R = pow(1.0 - d / u.trail, 1.6);
      if (d < 0.5) { R = 1.0; head = 1.0; }
    }
    let ghost = u.pic * 0.22 * pic;
    if (R > 0.0) {
      oslot = rslot;
      bright = max(R * mix(1.0, 0.2 + 0.8 * pic, u.pic), ghost);
      if (head > 0.5) { bright = max(bright, 0.7); }
    } else {
      bright = ghost;
    }
  } else if (u.kind < 3.5) {
    // type on: cells appear in reading order, a block cursor leads
    let f = envelope(u.tp * u.speed);
    let total = u.cols * u.rows;
    let i = f32(ci.y) * u.cols + f32(ci.x);
    let n = floor(f * total);
    bright = select(0.0, 1.0, i < n);
    if (i == n && f < 0.999) { cur = 1.0; bright = 1.0; head = 1.0; }
  } else if (u.kind < 4.5) {
    // shuffle: random characters that settle on the right one cell by cell
    let f = envelope(u.tp * u.speed) * u.settle;
    if (hr(c, r, 5u) >= f) {
      oslot = rslot;
      bright = 0.25 + 0.75 * pic;
    }
  } else {
    // wave: brightness ripples across the cells
    let coord = dot(vec2f(ci), u.dir) / u.wl;
    bright = 0.15 + 0.85 * (0.5 + 0.5 * sin(TAU * (u.tp * u.speed - coord)));
  }
  return vec4f(oslot, bright, head, cur);
}`;

export default defineNode({
  id: 'ascii-art',
  title: 'ASCII Art',
  category: 'stylize',
  description:
    'Redraws the picture as a grid of text characters. Pick a character set (classic ramp, blocks, braille dots, digits, your own text), match by brightness or by the shape of each cell so edges become / \\ | and _, and color it like the source, one ink, a palette or a green terminal. Also outputs the glyphs as a mask.',
  keywords: ['ascii', 'text', 'characters', 'terminal', 'matrix', 'console', 'braille', 'typewriter', 'letters', 'code', 'hacker', 'monospace', 'glyph'],
  inputs: { image: { type: 'image', required: true, label: 'Image' } },
  outputs: { image: { type: 'image', label: 'Image' }, mask: { type: 'mask', label: 'Glyph mask' } },
  maskable: true,
  params: {
    charset: {
      type: 'enum',
      default: 'classic',
      label: 'Characters',
      options: [
        { value: 'classic', label: 'Classic ramp' },
        { value: 'long', label: 'Long ramp' },
        { value: 'blocks', label: 'Blocks  ░▒▓█' },
        { value: 'braille', label: 'Braille dots' },
        { value: 'lines', label: 'Line pieces' },
        { value: 'binary', label: 'Binary 0 1' },
        { value: 'digits', label: 'Digits' },
        { value: 'letters', label: 'Letters only' },
        { value: 'all', label: 'All printable' },
        { value: 'custom', label: 'My own characters' },
      ],
    },
    custom: { advanced: true, type: 'string', default: ' .oO@', label: 'My characters', visibleIf: (p) => p.charset === 'custom', hint: 'Any text. The characters are sorted by how much ink they use, so it works as a light-to-dark ramp whatever you type.' },
    font: { advanced: true, type: 'string', kind: 'font', default: '', label: 'Font', hint: 'Empty = the built-in bitmap font (works everywhere, identical every time). Choose a system font to use its glyphs when the app can draw text.' },
    cellSize: { type: 'number', default: 8, min: 3, max: 120, softMax: 48, step: 0.5, unit: 'px', label: 'Character width', group: 'Grid', hint: 'Width of one character cell. The height follows the font shape.', visibleIf: (p) => p.align !== true },
    align: { advanced: true,
      type: 'bool',
      default: false,
      label: 'On the pixel grid',
      group: 'Grid',
      hint: 'On: the size is set by a Pixel size and a whole number of pixels per letter, so every letter covers whole art pixels, edge to edge with Pixelate at the same size. Off: Character width, as before.',
    },
    pixelSize: { advanced: true,
      type: 'number',
      default: 4,
      min: 1,
      max: 64,
      softMax: 32,
      step: 0.5,
      unit: 'px',
      artPixel: { set: { align: true } },
      label: 'Pixel size',
      group: 'Grid',
      hint: 'Size of one art pixel. Wire Pixelate\'s Pixel size in, or pick it under Same pixel size as..., to line effects up.',
      visibleIf: (p) => p.align === true,
    },
    charPixels: { advanced: true, type: 'number', default: 2, min: 1, max: 16, step: 1, integer: true, label: 'Pixels per letter', group: 'Grid', hint: 'How many art pixels wide one letter is. The height follows the font shape, in whole pixels.', visibleIf: (p) => p.align === true },
    output: { advanced: true,
      type: 'enum',
      default: 'same',
      label: 'Output size',
      group: 'Grid',
      options: [
        { value: 'same', label: 'Same as the picture' },
        { value: 'native', label: 'Exact grid' },
      ],
    },
    scale: { advanced: true, type: 'number', default: 2, min: 1, max: 16, softMax: 8, step: 1, integer: true, label: 'Font pixel size', group: 'Grid', visibleIf: (p) => p.output === 'native' },
    match: { advanced: true,
      type: 'enum',
      default: 'brightness',
      label: 'Match by',
      group: 'Matching',
      options: [
        { value: 'brightness', label: 'Brightness' },
        { value: 'shape', label: 'Shape' },
      ],
    },
    edgeBoost: { advanced: true, type: 'number', default: 0.6, min: 0, max: 1, step: 0.01, label: 'Favor edges', group: 'Matching', visibleIf: (p) => p.match === 'shape', hint: 'Higher = in busy cells the line shape matters more than the average brightness.' },
    contrast: { advanced: true, type: 'number', default: 1.2, min: 0.2, max: 4, step: 0.01, label: 'Contrast', group: 'Matching' },
    gamma: { advanced: true, type: 'number', default: 1, min: 0.2, max: 3, step: 0.01, label: 'Gamma', group: 'Matching', hint: 'Above 1 uses fewer dense characters.' },
    brightness: { advanced: true, type: 'number', default: 0, min: -1, max: 1, step: 0.01, label: 'Brightness', group: 'Matching' },
    invert: { advanced: true, type: 'bool', default: false, label: 'Invert', hint: 'Dark picture parts get dense characters.', group: 'Matching' },
    colorMode: {
      type: 'enum',
      default: 'source',
      label: 'Color',
      group: 'Color',
      options: [
        { value: 'source', label: 'From the picture' },
        { value: 'ink', label: 'One ink color' },
        { value: 'palette', label: 'Nearest palette color' },
        { value: 'terminal', label: 'Terminal' },
      ],
    },
    terminal: { advanced: true,
      type: 'enum',
      default: 'green',
      label: 'Terminal color',
      group: 'Color',
      options: [
        { value: 'green', label: 'Green phosphor' },
        { value: 'amber', label: 'Amber' },
        { value: 'white', label: 'White' },
      ],
      visibleIf: (p) => p.colorMode === 'terminal',
    },
    ink: { advanced: true, type: 'color', default: [0.95, 0.95, 0.95, 1], label: 'Ink color', group: 'Color', perPixel: true, visibleIf: (p) => p.colorMode === 'ink' },
    palette: { advanced: true,
      type: 'palette',
      default: [[0.04, 0.04, 0.1], [0.9, 0.2, 0.4], [0.25, 0.75, 0.9], [0.98, 0.9, 0.5], [1, 1, 1]],
      label: 'Palette',
      group: 'Color',
      visibleIf: (p) => p.colorMode === 'palette',
    },
    inkGain: { advanced: true, type: 'number', default: 1.5, min: 0.5, max: 3, step: 0.01, label: 'Color boost', group: 'Color', visibleIf: (p) => p.colorMode === 'source' || p.colorMode === 'palette' },
    background: { advanced: true,
      type: 'enum',
      default: 'black',
      label: 'Background',
      group: 'Color',
      options: [
        { value: 'black', label: 'Black' },
        { value: 'color', label: 'A color' },
        { value: 'blurred', label: 'Blurred picture' },
        { value: 'transparent', label: 'Transparent' },
      ],
    },
    backgroundColor: { advanced: true, type: 'color', default: [0.02, 0.03, 0.05, 1], label: 'Background color', group: 'Color', perPixel: true, visibleIf: (p) => p.background === 'color' },
    glow: { type: 'number', default: 0, min: 0, max: 3, step: 0.01, label: 'Glow', group: 'Color', hint: 'Soft light around the characters, like a monitor.' },
    motion: {
      type: 'enum',
      default: 'still',
      label: 'Motion',
      group: 'Motion',
      options: [
        { value: 'still', label: 'Still' },
        { value: 'rain', label: 'Rain' },
        { value: 'scroll', label: 'Scroll' },
        { value: 'type', label: 'Type on' },
        { value: 'shuffle', label: 'Shuffle' },
        { value: 'wave', label: 'Wave' },
      ],
      optionHints: {
        still: 'The picture as text, not moving.',
        rain: 'Streams of characters fall down the picture like green digital rain. Your picture shows through the rain.',
        scroll: 'The whole grid of characters slides and wraps around, like a news ticker.',
        type: 'The characters appear one by one in reading order, with a block cursor, then stay.',
        shuffle: 'Every cell flips through random characters, then settles on the right one, like a decoding screen.',
        wave: 'Brightness ripples across the characters.',
      },
    },
    speed: { type: 'number', default: 2, min: 0, max: 32, softMax: 12, step: 0.1, unit: 'cycles', label: 'Speed', group: 'Motion', visibleIf: (p) => MOVES(p), hint: 'How many times it happens in one loop (falls, screens, typings, decodings or waves). With Loop on it is rounded to a whole number so the loop is seamless.' },
    direction: { advanced: true,
      type: 'enum',
      default: 'up',
      label: 'Direction',
      group: 'Motion',
      options: [
        { value: 'up', label: 'Up' },
        { value: 'down', label: 'Down' },
        { value: 'left', label: 'Left' },
        { value: 'right', label: 'Right' },
      ],
      visibleIf: (p) => p.motion === 'scroll' || p.motion === 'wave',
    },
    smooth: { advanced: true, type: 'bool', default: false, label: 'Smooth', group: 'Motion', visibleIf: (p) => p.motion === 'scroll', hint: 'Off = the grid jumps one whole character at a time, like a terminal. On = it glides.' },
    trail: { advanced: true, type: 'number', default: 14, min: 2, max: 80, softMax: 40, step: 1, integer: true, label: 'Trail length', group: 'Motion', visibleIf: (p) => p.motion === 'rain', hint: 'How many characters of fading tail follow each bright head.' },
    density: { advanced: true, type: 'number', default: 0.6, min: 0, max: 1, step: 0.01, label: 'Density', group: 'Motion', visibleIf: (p) => p.motion === 'rain', hint: 'How crowded each column is. Low = a few lonely streams.' },
    picture: { type: 'number', default: 0.6, min: 0, max: 1, step: 0.01, label: 'Picture shows', group: 'Motion', visibleIf: (p) => p.motion === 'rain', hint: '0 = pure rain. Higher = the rain is brighter where your picture is bright, and a faint picture shows between the streams.' },
    change: { advanced: true, type: 'number', default: 3, min: 0, max: 30, softMax: 12, step: 0.1, unit: 'hz', label: 'Change rate', group: 'Motion', visibleIf: (p) => p.motion === 'rain' || p.motion === 'shuffle', hint: 'How often each character swaps for another, per second.' },
    settle: { advanced: true, type: 'number', default: 0.8, min: 0, max: 1, step: 0.01, label: 'Settle', group: 'Motion', visibleIf: (p) => p.motion === 'shuffle', hint: '0 = the characters never settle. 1 = every cell ends on the right character.' },
    headColor: { advanced: true, type: 'color', default: [0.85, 1, 0.88, 1], label: 'Head color', group: 'Motion', perPixel: true, visibleIf: (p) => p.motion === 'rain' || p.motion === 'type', hint: 'The color of the bright head of each stream (and the typing cursor).' },
  },
  defaultPins: ['charset', 'cellSize', 'colorMode', 'motion', 'speed'],
  guide: {
    does: 'Redraws the picture as text. With Motion on, the text moves: falling digital rain, a scrolling ticker, typing, a decoding screen or a ripple of light.',
    steps: [
      'Wire a picture or clip into Image.',
      'Open Motion and choose Rain. The characters start to fall right away.',
      'Set Color to Terminal for the classic green, and turn Glow up a little.',
      'Use Picture shows to decide how much of your picture is visible in the rain (0 = pure rain), and Speed for how fast.',
    ],
    needs: [{ input: 'image', hint: 'The picture or clip to turn into text.' }],
    seeAlso: ['scanlines', 'pixelate'],
  },
  summary: (p, _wired, clock) => `${p.charset} · ${p.match} · ${p.align ? `${p.pixelSize} px pixel grid` : `${p.cellSize} px`}${p.motion !== 'still' ? ' · ' + motionSummary(p, clock) : ''}`,
  async render(ctx) {
    const p = ctx.params;
    const src = ctx.in.image;
    const gpu = ctx.gpu;
    const hostFont = p.font.trim() !== '' && !!ctx.host.rasterizeText;
    const chars = charsetChars(p.charset, p.custom, hostFont);
    const set = buildGlyphSet(chars, ctx.host, p.font);
    const G = set.glyphs.length;
    const { atlas, desc } = buildTextures(gpu, set);

    // grid
    // On the pixel grid: a letter is a whole number of art pixels (wide and tall), counted from the top left like Pixelate's grid.
    const aligned = p.align === true;
    const cellW = aligned ? Math.max(1, p.pixelSize) * Math.max(1, Math.round(p.charPixels)) : Math.max(2, p.cellSize);
    const cellH = aligned ? Math.max(1, p.pixelSize) * Math.max(1, Math.round((Math.max(1, Math.round(p.charPixels)) * set.h) / set.w)) : (cellW * set.h) / set.w;
    const gridCount = aligned ? Math.round : Math.floor;
    const cols = Math.max(1, gridCount(src.width / cellW));
    const rows = Math.max(1, gridCount(src.height / cellH));
    const native = p.output === 'native';
    const outW = native ? cols * set.w * Math.round(p.scale) : src.width;
    const outH = native ? rows * set.h * Math.round(p.scale) : src.height;
    const out = { width: outW, height: outH, unit: src.unit * (outW / src.width) };
    const cellPx = [outW / cols, outH / rows];
    const grid = { width: cols, height: rows, unit: 1 };

    // 1. per-cell colour (mean of a 4x4 grid of taps) and character slot
    const cellCol = gpu.pass({
      label: 'ascii-color',
      size: grid,
      format: 'rgba16float',
      textures: { src },
      uniforms: {},
      wgsl: /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let cell = vec2f(1.0) / u.size;
  var acc = vec4f(0.0);
  for (var j = 0; j < 4; j++) { for (var i = 0; i < 4; i++) {
    acc += textureSampleLevel(src, smp, uv + (vec2f(f32(i), f32(j)) / 4.0 + 0.125 - 0.5) * cell, 0.0);
  } }
  return acc / 16.0;
}`,
    });
    const slot = gpu.pass({
      label: 'ascii-match',
      size: grid,
      format: 'rgba16float',
      textures: { src, desc },
      uniforms: {
        G,
        shape: p.match === 'shape',
        contrast: p.contrast,
        gamma: p.gamma,
        bright: p.brightness,
        invert: p.invert,
        edge: p.edgeBoost,
      },
      wgsl: /* wgsl */ `
fn tone(l: f32) -> f32 {
  var v = clamp((l - 0.5) * u.contrast + 0.5 + u.bright, 0.0, 1.0);
  v = pow(v, u.gamma);
  return select(v, 1.0 - v, u.invert > 0.5);
}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let cell = vec2f(1.0) / u.size;
  var t: array<f32, 9>;
  var mean = 0.0;
  var lo = 1.0; var hi = 0.0;
  for (var j = 0; j < 3; j++) { for (var i = 0; i < 3; i++) {
    var acc = 0.0;
    for (var b = 0; b < 2; b++) { for (var a = 0; a < 2; a++) {
      let q = uv + ((vec2f(f32(i), f32(j)) + (vec2f(f32(a), f32(b)) + 0.5) * 0.5) / 3.0 - 0.5) * cell;
      let s = textureSampleLevel(src, smp, q, 0.0);
      acc += luma(s.rgb) + (1.0 - s.a) * 0.0;
    } }
    let v = tone(acc / 4.0);
    t[j * 3 + i] = v;
    mean += v / 9.0;
    lo = min(lo, v); hi = max(hi, v);
  } }
  var best = 0;
  if (u.shape < 0.5) {
    best = clamp(i32(floor(mean * (u.G - 1.0) + 0.5)), 0, i32(u.G) - 1);
  } else {
    let n = i32(u.G);
    let ws = 1.0 + u.edge * 6.0 * (hi - lo);
    var bestCost = 1e9;
    for (var g = 0; g < n; g++) {
      let d0 = textureLoad(desc, vec2i(g * 3, 0), 0);
      let d1 = textureLoad(desc, vec2i(g * 3 + 1, 0), 0);
      let d2 = textureLoad(desc, vec2i(g * 3 + 2, 0), 0);
      let e = vec4f(t[0] - d0.x, t[1] - d0.y, t[2] - d0.z, t[3] - d0.w);
      let f = vec4f(t[4] - d1.x, t[5] - d1.y, t[6] - d1.z, t[7] - d1.w);
      let h = t[8] - d2.x;
      let structure = dot(e, e) + dot(f, f) + h * h;
      let md = mean - d2.y;
      let cost = ws * structure + 9.0 * md * md * 2.0;
      if (cost < bestCost) { bestCost = cost; best = g; }
    }
  }
  return vec4f(f32(best), mean, 0.0, 1.0);
}`,
    });

    // 1b. motion: per-cell character / brightness / head / cursor (a grid-sized pass, no CPU work per cell)
    const kind = MOTIONS.indexOf(p.motion as (typeof MOTIONS)[number]);
    const moving = kind > 0;
    const time = moving ? ctx.time : null;
    // per second the motion (and what changes with it) runs on: nothing is rounded to the loop
    const c = time ? rateClock(time, p, 'speed') : null;
    const loopOn = !!c?.loop;
    const speed = c ? asciiMotionSpeed(c.cycles, loopOn) : 0;
    const tp = time ? (loopOn ? time.phase : time.seconds / Math.max(1e-6, time.loopSeconds)) : 0;
    const dir = DIRS[p.direction] ?? DIRS.up;
    let motionTex = slot;
    if (moving && p.motion !== 'scroll') {
      const nChange = Math.max(1, loopOn ? Math.round(p.change * (time?.loopSeconds ?? 1)) : p.change * (time?.loopSeconds ?? 1));
      motionTex = gpu.pass({
        label: 'ascii-motion',
        size: grid,
        format: 'rgba16float',
        textures: { slot },
        uniforms: {
          kind,
          speed,
          tp,
          lp: loopOn,
          cols,
          rows,
          G,
          trail: Math.max(2, Math.round(p.trail)),
          density: p.density,
          pic: p.picture,
          nChange,
          settle: p.settle,
          dir: [-dir[0], -dir[1]],
          wl: 12,
        },
        wgsl: MOTION_WGSL,
      });
    }
    // scroll: the whole grid slides by a (fractional) number of cells and wraps; whole-cell steps unless Smooth
    const scrolling = p.motion === 'scroll';
    let shift = [0, 0];
    if (scrolling) {
      const along = dir[0] !== 0 ? cols : rows;
      const total = speed * along * tp;
      const amount = p.smooth ? total : Math.floor(total + 1e-4);
      shift = [dir[0] * amount, dir[1] * amount];
    }

    // 2. draw the glyphs
    const colorMode = p.colorMode === 'source' ? 0 : p.colorMode === 'palette' ? 2 : 1;
    const inkColor = p.colorMode === 'terminal' ? TERMINAL[p.terminal] : p.ink;
    const bgMode = p.colorMode === 'terminal' ? 0 : ['black', 'color', 'blurred', 'transparent'].indexOf(p.background);
    const bgColor = p.colorMode === 'terminal' && p.background === 'transparent' ? [0, 0, 0, 0] : p.background === 'color' ? p.backgroundColor : p.background === 'transparent' ? [0, 0, 0, 0] : [0, 0, 0, 1];
    const blurred = p.background === 'blurred' && p.colorMode !== 'terminal' ? gaussianBlur(gpu, src, cellW * 1.2) : null;
    const pal = p.colorMode === 'palette' && p.palette.length > 0 ? paletteTexture(gpu, p.palette) : null;
    // a wired picture counts only where the setting is in use (the terminal looks have their own ink; 'bg' stands for the Background color setting)
    const maps: Record<string, ImageValue> = {};
    if (p.colorMode === 'ink' && ctx.colorMaps.ink) maps.ink = ctx.colorMaps.ink;
    if (p.colorMode !== 'terminal' && p.background === 'color' && ctx.colorMaps.backgroundColor) maps.bg = ctx.colorMaps.backgroundColor;
    if (moving && !scrolling && ctx.colorMaps.headColor) maps.headColor = ctx.colorMaps.headColor;
    const cs = colorSources({ params: { ink: inkColor, bg: bgColor, headColor: p.headColor }, colorMaps: maps }, ['ink', 'bg', 'headColor']);
    const render = (asMask: boolean) => ({
      size: out,
      textures: { atlas, slot: motionTex, cellCol, blurred, pal, ...cs.textures },
      uniforms: {
        ...cs.uniforms,
        cols,
        rows,
        gw: set.w,
        gh: set.h,
        cellPx,
        colorMode: pal || colorMode !== 2 ? colorMode : 0,
        bgMode,
        gain: p.inkGain,
        sharp: Math.max(1, cellPx[0] / set.w),
        palN: Math.max(1, p.palette.length),
        G,
        shift,
      },
      wgsl: cs.wgsl + /* wgsl */ `
fn atlasAt(slot: i32, x: i32, y: i32) -> f32 {
  return textureLoad(atlas, vec2i(slot * i32(u.gw) + clamp(x, 0, i32(u.gw) - 1), clamp(y, 0, i32(u.gh) - 1)), 0).r;
}
fn cover(slot: i32, g: vec2f) -> f32 {
  let f = g - 0.5;
  let i0 = vec2i(floor(f));
  let w = fract(f);
  let a = mix(atlasAt(slot, i0.x, i0.y), atlasAt(slot, i0.x + 1, i0.y), w.x);
  let b = mix(atlasAt(slot, i0.x, i0.y + 1), atlasAt(slot, i0.x + 1, i0.y + 1), w.x);
  return clamp((mix(a, b, w.y) - 0.5) * u.sharp + 0.5, 0.0, 1.0);
}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
${scrolling ? `
  let dims = vec2f(u.cols, u.rows);
  let cellF = clamp(px / u.cellPx, vec2f(0.0), dims - 0.0001) + u.shift;
  let cf = floor(cellF);
  let ci = vec2i(cf - dims * floor(cf / dims));
  let local = clamp(cellF - cf, vec2f(0.0), vec2f(0.9999));` : `
  let cellF = px / u.cellPx;
  let ci = vec2i(clamp(floor(cellF), vec2f(0.0), vec2f(u.cols - 1.0, u.rows - 1.0)));
  let local = clamp(cellF - vec2f(ci), vec2f(0.0), vec2f(0.9999));`}
  let s = textureLoad(slot, ci, 0);
  let cc = textureLoad(cellCol, ci, 0);
  let sl = i32(s.r + 0.5);
  var cov = cover(sl, local * vec2f(u.gw, u.gh)) * cc.a;
  ${moving && !scrolling ? 'if (s.a > 0.5) { cov = 1.0; } cov = cov * s.g;' : ''}
  ${asMask ? 'return vec4f(cov, cov, cov, 1.0);' : ''}
  var inkc = ink_at(uv).rgb;
  if (u.colorMode < 0.5) {
    let c = select(vec3f(0.0), cc.rgb / cc.a, cc.a > 0.001);
    inkc = clamp(c * u.gain, vec3f(0.0), vec3f(1.0));
  } else if (u.colorMode > 1.5) {
    ${pal ? `
    let c = select(vec3f(0.0), cc.rgb / cc.a, cc.a > 0.001);
    var best = 1e9;
    var pick = vec3f(0.0);
    for (var i = 0; i < i32(u.palN); i++) {
      let pc = textureLoad(pal, vec2i(i, 0), 0).rgb;
      let d = dot(pc - c, pc - c);
      if (d < best) { best = d; pick = pc; }
    }
    inkc = pick;
    ` : ''}
  }
  ${moving && !scrolling ? 'inkc = mix(inkc, headColor_at(uv).rgb, s.b);' : ''}
  let bgp = bg_at(uv);
  var bgc = vec4f(bgp.rgb * bgp.a, bgp.a);
  ${blurred ? 'if (u.bgMode > 1.5 && u.bgMode < 2.5) { bgc = textureSampleLevel(blurred, smp, uv, 0.0) * 0.35; }' : ''}
  let ia = cov * ink_at(uv).a;
  return vec4f(inkc * ia + bgc.rgb * (1.0 - ia), ia + bgc.a * (1.0 - ia));
}`,
    });
    let image = gpu.pass({ label: 'ascii-draw', ...render(false) }) as ImageValue;
    const mask = gpu.passMask({ label: 'ascii-mask', ...render(true) });
    if (p.glow > 0) {
      const halo = gaussianBlur(gpu, image, cellPx[1] * 1.1);
      image = gpu.pass({
        label: 'ascii-glow',
        size: out,
        textures: { image, halo },
        uniforms: { glow: p.glow },
        wgsl: /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let a = textureSampleLevel(image, smpNearest, uv, 0.0);
  let h = textureSampleLevel(halo, smp, uv, 0.0);
  let o = a + h * u.glow * 0.8;
  return vec4f(min(o.rgb, vec3f(1.0)), min(max(o.a, a.a), 1.0));
}`,
      });
    }
    void BRAILLE;
    void ASCII_PRINTABLE;
    return { image, mask };
  },
});
