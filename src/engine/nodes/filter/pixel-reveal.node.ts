import { defineNode } from '../../define';
import { colorSources } from '../../lib/color-source';
import { snapNote, wholeCycles } from '../../lib/loop-snap';

/**
 * Pixel Reveal: a picture appears (or disappears) as a staircase of rectangular blocks of mixed sizes. Along the moving edge the blocks
 * are half dissolved: drawn as checker / line / dot dither patterns (or the picture itself through a dither mask) before they turn into
 * the picture. Loose clusters of square dots sit around the picture's border. Pixels where nothing is revealed are transparent, so the
 * result lays over anything with a normal Merge / Stack.
 *
 * All of it is one fragment pass with a hash per block and per dot cell (no CPU work per frame):
 *  - Blocks: a quadtree-style split. The grid of "Block size" cells is split up to three times (halving) where a hash is below the split
 *    chance. Mixed sizes 0 = one regular grid.
 *  - Each block has a front value g (how far along the Direction it sits, plus a per-block raggedness jitter, mostly shared by the big
 *    cell around it so the edge stays a staircase of big steps). With A the amount, x = (A * (T + W) - g) / W: x <= 0 hidden, x >= 1 fully
 *    shown, in between the block is in the half-dissolved band, and x says how far.
 *  - Dots live on a regular dot grid in whole-frame pixels. A coarse cell of dots holds at most one cluster (a lump or a short row or
 *    column); clusters are likelier near the picture's border and appear once the front has passed their place.
 */

export const REVEAL_DIRECTIONS = [
  ['left', 'From left'],
  ['right', 'From right'],
  ['top', 'From top'],
  ['bottom', 'From bottom'],
  ['tl', 'From top left'],
  ['tr', 'From top right'],
  ['bl', 'From bottom left'],
  ['br', 'From bottom right'],
  ['center', 'From center'],
  ['tocenter', 'To center'],
  ['random', 'Random'],
] as const;

const PLAYS = ['hand', 'in', 'out', 'inout', 'outin'] as const;
type Play = (typeof PLAYS)[number];

/** Share of a cycle spent holding the finished state (fully shown for In, fully hidden for Out). */
export const DEFAULT_HOLD = 0.2;

/** Cycles per loop actually used: whole with Loop on, as typed otherwise. Pure. */
export function revealRepeats(repeats: number, loop: boolean): number {
  return loop ? wholeCycles(repeats, true) : repeats;
}

/** The amount (0..1) a Play mode gives at a point of the project clock. `hand` returns `amount` unchanged. Pure. */
export function revealAmount(
  p: { play: string; amount: number; repeats: number; hold: number },
  t: { loop: boolean; phase: number; seconds: number; duration: number },
): number {
  if (p.play === 'hand') return p.amount;
  const r = revealRepeats(p.repeats, t.loop);
  const raw = t.loop ? t.phase * r : (t.seconds / Math.max(1e-6, t.duration)) * r;
  let c = raw - Math.floor(raw);
  if (!t.loop && raw >= r && r === Math.round(r)) c = 1; // the end of a non-looping clip holds its final state
  const span = Math.max(0.05, 1 - Math.min(0.9, Math.max(0, p.hold)));
  const ramp = (v: number) => Math.min(1, Math.max(0, v / span));
  const tri = 1 - Math.abs(2 * c - 1);
  switch (p.play as Play) {
    case 'in':
      return ramp(c);
    case 'out':
      return 1 - ramp(c);
    case 'inout':
      return ramp(tri);
    case 'outin':
      return 1 - ramp(tri);
    default:
      return p.amount;
  }
}

const dirLabel = (d: string) => (REVEAL_DIRECTIONS.find(([v]) => v === d)?.[1] ?? d).toLowerCase();
const f2 = (n: number) => String(Math.round(n * 100) / 100);

/** Length of the whole travel of the front, in picture pixels (for the width of the half-dissolved band). */
function travelPx(dir: string, w: number, h: number): number {
  switch (dir) {
    case 'left':
    case 'right':
      return w;
    case 'top':
    case 'bottom':
      return h;
    case 'center':
    case 'tocenter':
      return (w + h) * 0.35;
    default:
      return (w + h) * 0.5;
  }
}

const WGSL = /* wgsl */ `
struct Blk { lo: vec2f, s: f32, cell: vec2i, lvl: u32 };

fn hsh(p: vec2i, k: u32) -> f32 {
  var h = bitcast<u32>(p.x) * 374761393u + bitcast<u32>(p.y) * 668265263u + k * 2246822519u + u32(u.seed) * 3266489917u;
  h = (h ^ (h >> 13u)) * 1274126177u;
  h = (h ^ (h >> 16u)) * 2654435761u;
  h = h ^ (h >> 15u);
  return f32(h >> 8u) / 16777216.0;
}
fn m2(x: u32, y: u32) -> u32 { return ((x ^ y) & 1u) * 2u + (y & 1u); }
fn bayer4(c: vec2i) -> f32 {
  let x = bitcast<u32>(c.x) & 3u;
  let y = bitcast<u32>(c.y) & 3u;
  let v = m2(x & 1u, y & 1u) * 4u + m2(x >> 1u, y >> 1u);
  return (f32(v) + 0.5) / 16.0;
}

// Everything below works in ART PIXELS: pa = which art pixel (a square of u.ps frame pixels, grid anchored at the picture's top left).
fn blockAt(pa: vec2i) -> Blk {
  var s = i32(u.block);
  var cell = pa / s;
  var lvl = 0u;
  for (var l = 0u; l < 3u; l++) {
    if ((s % 2) != 0 || s < 2) { break; }
    if (hsh(cell, 20u + l) >= u.split) { break; }
    s = s / 2;
    cell = pa / s;
    lvl = l + 1u;
  }
  return Blk(vec2f(cell * s), f32(s), cell, lvl);
}

/** Where along the direction (0..1) a point of the picture sits. */
fn frontOf(nc: vec2f, blk: Blk) -> f32 {
  let d = i32(u.dir + 0.5);
  switch (d) {
    case 0: { return nc.x; }
    case 1: { return 1.0 - nc.x; }
    case 2: { return nc.y; }
    case 3: { return 1.0 - nc.y; }
    case 4: { return (nc.x + nc.y) * 0.5; }
    case 5: { return (1.0 - nc.x + nc.y) * 0.5; }
    case 6: { return (nc.x + 1.0 - nc.y) * 0.5; }
    case 7: { return (2.0 - nc.x - nc.y) * 0.5; }
    case 8: { return min(1.0, length((nc - 0.5) * 2.0) * 0.70710678); }
    case 9: { return 1.0 - min(1.0, length((nc - 0.5) * 2.0) * 0.70710678); }
    default: { return hsh(blk.cell, 70u + blk.lvl); }
  }
}

fn pictureAt(pp: vec2f, pa: vec2i, rs: vec2f) -> vec4f {
  var c: vec4f;
  if (u.exact > 0.5) { c = textureLoad(src, vec2i(pp), 0); }
  else { c = textureSampleLevel(src, smp, pp / rs, 0.0); }
  if (u.mosaic > 0.0) {
    let lo = vec2f(pa) * u.ps;
    let hi = min(lo + vec2f(u.ps), rs);
    let n = i32(clamp(ceil(u.ps / 2.0), 1.0, 8.0));
    var acc = vec4f(0.0);
    for (var j = 0; j < n; j++) {
      for (var i = 0; i < n; i++) {
        let q = lo + (vec2f(f32(i), f32(j)) + 0.5) / f32(n) * (hi - lo);
        acc += textureSampleLevel(src, smp, q / rs, 0.0);
      }
    }
    c = mix(c, acc / f32(n * n), u.mosaic);
  }
  if (u.hatch > 0.0) {
    let per = u.hatchPer;
    let l1 = select(0.0, 1.0, fract((pp.x + pp.y) / per) < 0.3);
    let l2 = select(0.0, 1.0, fract((pp.x - pp.y) / per) < 0.3);
    let shade = 1.0 - u.hatch * 0.5 * max(l1, l2 * 0.8);
    c = vec4f(c.rgb * shade, c.a);
  }
  return c;
}

fn patternPx(cell: vec2i, kind: u32) -> bool {
  // true = the light colour
  switch (kind) {
    case 0u: { return ((cell.x + cell.y) & 1) == 0; }
    case 1u: { return (cell.y & 1) == 0; }
    case 2u: { return bayer4(cell + vec2i(5, 3)) < 0.5; }
    default: { return (cell.x & 1) == 0 && (cell.y & 1) == 0; }
  }
}

fn blockColour(pp: vec2f, pa: vec2i, rs: vec2f, blk: Blk, x: f32) -> vec4f {
  if (x <= 0.0) { return vec4f(0.0); }
  if (x >= 0.9999 || u.style < 0.5) { return pictureAt(pp, pa, rs); }
  let hb = hsh(blk.cell, 40u + blk.lvl);
  let style = i32(u.style + 0.5);
  if (style == 2) { return pictureAt(pp, pa, rs) * x; }
  if (style == 3) {
    let cs = max(1, i32(blk.s) / 8);
    let cell = pa / cs + vec2i(i32(hb * 16.0), i32(hb * 7.0));
    if (bayer4(cell) < x) { return pictureAt(pp, pa, rs); }
    return vec4f(0.0);
  }
  // style 1: ink patterns, cells of one or more whole art pixels
  let cs = max(1, i32(blk.s) / select(4, 8, hb < 0.5));
  let cell = pa / cs;
  let kind = u32(hb * 4.0) & 3u;
  let thr = bayer4(cell + vec2i(i32(hb * 13.0), i32(hb * 29.0)) + vec2i(2, 1));
  let fuv = (pp + u.rect.xy) / u.size;
  var ink = select(inkDark_at(fuv), inkLight_at(fuv), patternPx(cell, kind));
  ink = vec4f(ink.rgb * ink.a, ink.a);
  if (x < 0.5) {
    if (thr < x * 2.0) { return ink; }
    return vec4f(0.0);
  }
  if (thr < (x - 0.5) * 2.0) { return pictureAt(pp, pa, rs); }
  return ink;
}

/** How far into the reveal this block is: <= 0 hidden, >= 1 fully shown, between = half dissolved. */
fn depthOf(pa: vec2i, rsA: vec2f, blk: Blk) -> f32 {
  let nc = clamp((blk.lo + vec2f(blk.s * 0.5)) / rsA, vec2f(0.0), vec2f(1.0));
  var g = frontOf(nc, blk);
  let rootCell = pa / i32(u.block);
  let jit = (hsh(rootCell, 60u) * 0.65 + hsh(blk.cell, 41u + blk.lvl) * 0.35) * 2.0 - 1.0;
  let J = select(u.rag, 0.0, i32(u.dir + 0.5) == 10);
  g = g + J + jit * J;
  let total = 1.0 + 2.0 * J;
  return (u.amount * (total + u.band) * 1.001 - g) / u.band;
}

/** Dots: 1 where a dot of a cluster is drawn at this frame pixel. A dot is Dot size art pixels wide, on a pitch of twice that. */
fn dotAlpha(px: vec2f) -> f32 {
  let d = i32(u.dotPx);
  let pitch = 2 * d;
  let ai = vec2i(floor((px - u.rect.xy) / u.ps));
  let dc = vec2i(floor(vec2f(ai) / f32(pitch)));
  let inCell = ai - dc * pitch;
  if (inCell.x >= d || inCell.y >= d) { return 0.0; }
  let K = 7;
  let cc = vec2i(floor(vec2f(dc) / f32(K)));
  let lc = dc - cc * K;
  let sp = f32(pitch) * u.ps;
  let cpx = u.rect.xy + (vec2f(cc) + 0.5) * f32(K) * sp;
  // distance of the cluster place to the picture (negative inside)
  let rc = u.rect.xy + u.rect.zw * 0.5;
  let q = abs(cpx - rc) - u.rect.zw * 0.5;
  let dB = length(max(q, vec2f(0.0))) + min(max(q.x, q.y), 0.0);
  if (dB > u.past) { return 0.0; }
  var wB = 1.0;
  if (dB < 0.0) { wB = exp(-pow(-dB / (f32(K) * sp * 1.1), 2.0)); }
  let h0 = hsh(cc, 101u);
  if (h0 >= u.dotAmount * (0.08 + 0.92 * wB)) { return 0.0; }
  // when has the front passed this place?
  let blk = Blk(vec2f(0.0), 1.0, cc, 0u);
  let nc = clamp((cpx - u.rect.xy) / u.rect.zw, vec2f(0.0), vec2f(1.0));
  let g0 = frontOf(nc, blk) + (hsh(cc, 108u) * 2.0 - 1.0) * 0.06 * select(1.0, 0.0, u.dotRand > 0.5);
  let xc = (u.amount * (1.0 + 2.0 * u.rag + u.band) * 1.001 - g0 - u.rag) / u.band;
  if (xc <= 0.0) { return 0.0; }
  if (u.keep < 0.5) {
    if (u.amount > 0.985) { return 0.0; }
    if (xc > 2.0 + hsh(cc, 109u) * 2.0) { return 0.0; }
  }
  if (hsh(dc, 107u) * 0.7 > xc) { return 0.0; }
  // shape of the cluster
  let kind = hsh(cc, 102u);
  var on = false;
  let fl = vec2f(lc);
  if (kind < 0.62) {
    let c0 = vec2f(hsh(cc, 103u), hsh(cc, 104u)) * f32(K - 3) + 1.5;
    let r = 1.5 + 1.8 * hsh(cc, 105u);
    on = length(fl - c0) < r * (0.7 + 0.6 * hsh(dc, 106u));
  } else if (kind < 0.82) {
    let y0 = i32(hsh(cc, 103u) * f32(K));
    let a0 = i32(hsh(cc, 104u) * 3.0);
    let len = 3 + i32(hsh(cc, 105u) * 3.0);
    on = lc.y == y0 && lc.x >= a0 && lc.x < a0 + len && hsh(dc, 106u) < 0.9;
  } else {
    let x0 = i32(hsh(cc, 103u) * f32(K));
    let a0 = i32(hsh(cc, 104u) * 3.0);
    let len = 3 + i32(hsh(cc, 105u) * 3.0);
    on = lc.x == x0 && lc.y >= a0 && lc.y < a0 + len && hsh(dc, 106u) < 0.9;
  }
  return select(0.0, 1.0, on);
}

fn fx(uv: vec2f, px: vec2f) -> vec4f {
  var col = vec4f(0.0);
  let pp = px - u.rect.xy;
  let rs = u.rect.zw;
  if (pp.x >= 0.0 && pp.y >= 0.0 && pp.x < rs.x && pp.y < rs.y) {
    let pa = vec2i(floor(pp / u.ps));
    let rsA = ceil(rs / u.ps);
    let blk = blockAt(pa);
    let x = depthOf(pa, rsA, blk);
    col = blockColour(pp, pa, rs, blk, x);
  }
  if (u.dotsOn > 0.5) {
    let a = dotAlpha(px);
    if (a > 0.0) {
      let dc = dotColor_at(uv);
      col = vec4f(dc.rgb * dc.a, dc.a) * a + col * (1.0 - a * dc.a);
    }
  }
  let bgc = bgColor_at(uv);
  col = col + vec4f(bgc.rgb * bgc.a, bgc.a) * (1.0 - col.a);
  return col;
}`;

export default defineNode({
  id: 'pixel-reveal',
  title: 'Pixel Reveal',
  category: 'filter',
  description:
    'Reveals a picture as a staircase of blocks of mixed sizes, half-dissolved into dither patterns along the edge, with clusters of square dots around the border. Everything not revealed is transparent, so it lays over other things. Plays by itself: In, Out, In then out, or by hand with Amount.',
  keywords: ['reveal', 'dissolve', 'pixel', 'dither', 'blocks', 'transition', 'wipe', 'mosaic', 'appear', 'half dissolve', 'dots', 'intro', 'quadtree', 'fade in', 'transparent'],
  guide: {
    does: 'Makes a picture appear (or vanish) as a staircase of blocks, half-dissolved into checker dither and dots. Transparent where nothing shows.',
    steps: [
      'Wire your picture into Image. It starts playing right away: it reveals over the project loop.',
      'Play chooses In, Out, In then out or Out then in. Pick By hand to control it with the Amount slider or a wire.',
      'Direction sets where it starts. Pixel size sets how chunky it is. Wire Pixelate\'s Pixel size into Pixel size to match.',
      'Lay it over anything: put it above another picture in a Merge or Stack.',
    ],
    needs: [{ input: 'image', hint: 'Wire the picture that should be revealed.' }],
    seeAlso: ['pixelate', 'transition', 'dither', 'merge'],
  },
  inputs: { image: { type: 'image', required: true, label: 'Image' } },
  outputs: { image: { type: 'image', label: 'Image' } },
  maskable: true,
  defaultPins: ['amount', 'play', 'direction', 'pixelSize'],
  params: {
    amount: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.001, label: 'Amount', visibleIf: (p) => p.play === 'hand', hint: 'How much of the picture is shown. Used when Play is By hand; wire a number or keyframes here.' },
    play: {
      type: 'enum',
      default: 'in',
      label: 'Play',
      options: [
        { value: 'hand', label: 'By hand' },
        { value: 'in', label: 'In' },
        { value: 'out', label: 'Out' },
        { value: 'inout', label: 'In then out' },
        { value: 'outin', label: 'Out then in' },
      ],
      optionHints: {
        hand: 'You set it: Amount 0 is nothing, 1 is the whole picture.',
        in: 'The picture appears over the project loop, then holds.',
        out: 'The picture starts shown and dissolves away.',
        inout: 'Appears in the first half, goes away in the second.',
        outin: 'Goes away first, then comes back.',
      },
    },
    direction: {
      type: 'enum',
      default: 'tl',
      label: 'Direction',
      options: REVEAL_DIRECTIONS.map(([value, label]) => ({ value, label })),
    },
    pixelSize: { type: 'number', default: 12, min: 1, max: 100, softMax: 48, step: 1, unit: 'px', artPixel: true, label: 'Pixel size', hint: 'The size of one art pixel. Every block, dither check and dot is made of whole art pixels on a grid from the top left. Wire the Pixel size of Pixelate here to match.' },
    block: { type: 'number', default: 6, min: 1, max: 64, softMax: 24, step: 1, integer: true, label: 'Largest block', group: 'Shape', hint: 'The biggest block, counted in art pixels. Mixed sizes split it in halves.' },
    repeats: { advanced: true, type: 'number', default: 1, min: 0.1, max: 12, softMax: 6, step: 0.1, label: 'Repeats', group: 'Timing', visibleIf: (p) => p.play !== 'hand', hint: 'How many times it plays per loop. With Loop on this snaps to a whole number.' },
    hold: { advanced: true, type: 'number', default: DEFAULT_HOLD, min: 0, max: 0.8, step: 0.01, label: 'Hold', group: 'Timing', visibleIf: (p) => p.play !== 'hand', hint: 'Share of each play spent resting at the end.' },
    mixed: { advanced: true, type: 'number', default: 0.8, min: 0, max: 1, step: 0.01, label: 'Mixed sizes', group: 'Shape', hint: '0 = one regular grid of blocks. Higher = more big blocks split into smaller ones.' },
    ragged: { advanced: true, type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Raggedness', group: 'Shape', hint: 'How far the staircase edge strays from a straight front.' },
    seed: { advanced: true, type: 'number', default: 1, min: 0, max: 9999, step: 1, integer: true, label: 'Seed', group: 'Shape', hint: 'Another seed gives another arrangement of blocks and dots.' },
    edgeStyle: {
      type: 'enum',
      default: 'dither',
      label: 'Style',
      group: 'Edge',
      options: [
        { value: 'dither', label: 'Dither checks' },
        { value: 'picdither', label: 'Picture dither' },
        { value: 'fade', label: 'Fade' },
        { value: 'none', label: 'None, hard blocks' },
      ],
      optionHints: {
        dither: 'Blocks on the edge first show black and white checks, lines or dots.',
        picdither: 'The picture itself shows through a dither, so it stays see-through between the dots.',
        fade: 'Each block fades in on its own.',
        none: 'Blocks pop in whole.',
      },
    },
    edgeWidth: { advanced: true, type: 'number', default: 1.5, min: 0.5, max: 20, softMax: 10, step: 0.5, label: 'Width', group: 'Edge', visibleIf: (p) => p.edgeStyle !== 'none', hint: 'How wide the half-dissolved band is, counted in blocks.' },
    inkDark: { advanced: true, type: 'color', default: [0, 0, 0, 1], label: 'Dark check', group: 'Edge', perPixel: true, visibleIf: (p) => p.edgeStyle === 'dither' },
    inkLight: { advanced: true, type: 'color', default: [1, 1, 1, 1], label: 'Light check', group: 'Edge', perPixel: true, visibleIf: (p) => p.edgeStyle === 'dither' },
    dots: { type: 'bool', default: true, label: 'Dots', group: 'Dots', hint: 'Clusters of small square dots around the picture.' },
    dotAmount: { advanced: true, type: 'number', default: 0.8, min: 0, max: 1, step: 0.01, label: 'Dot amount', group: 'Dots', visibleIf: (p) => p.dots !== false },
    dotSize: { advanced: true, type: 'number', default: 1, min: 1, max: 4, step: 1, integer: true, label: 'Dot size', group: 'Dots', hint: 'Width of a dot in art pixels. Dots sit two dot widths apart.', visibleIf: (p) => p.dots !== false },
    dotColor: { advanced: true, type: 'color', default: [1, 1, 1, 1], label: 'Dot color', group: 'Dots', perPixel: true, visibleIf: (p) => p.dots !== false },
    dotPast: { advanced: true, type: 'number', default: 28, min: 0, max: 300, softMax: 120, step: 1, unit: 'px', label: 'Past the edge', group: 'Dots', visibleIf: (p) => p.dots !== false, hint: 'How far outside the picture clusters may sit. Needs room: see Margin.' },
    margin: { advanced: true, type: 'number', default: 6, min: 0, max: 30, step: 0.5, unit: '%', label: 'Margin', group: 'Dots', visibleIf: (p) => p.dots !== false, hint: 'Shrinks the picture inside the frame so dots can sit outside it. Only used while Dots are on.' },
    keep: { advanced: true, type: 'bool', default: true, label: 'Keep at the end', group: 'Dots', visibleIf: (p) => p.dots !== false, hint: 'On: the dots stay when the picture is fully shown. Off: they go with the edge.' },
    mosaic: { advanced: true, type: 'number', default: 0.6, min: 0, max: 1, step: 0.01, label: 'Mosaic', group: 'Look', hint: '0 = the plain picture. Higher = the shown picture is averaged inside each art pixel.' },
    texture: { advanced: true, type: 'number', default: 0.3, min: 0, max: 1, step: 0.01, label: 'Crosshatch', group: 'Look', hint: 'Fine diagonal lines over the picture. 0 = none.' },
    background: {
      type: 'enum',
      default: 'transparent',
      label: 'Background',
      group: 'Background',
      options: [
        { value: 'transparent', label: 'Transparent' },
        { value: 'color', label: 'A color' },
      ],
    },
    bgColor: { advanced: true, type: 'color', default: [0.04, 0.05, 0.09, 1], label: 'Color', group: 'Background', perPixel: true, visibleIf: (p) => p.background === 'color' },
  },
  summary: (p, wired, clock) => {
    const dir = dirLabel(p.direction);
    let how: string;
    if (p.play === 'hand') how = `${Math.round(p.amount * 100)}% shown`;
    else {
      const r = revealRepeats(p.repeats, !!clock?.loop);
      const word = p.play === 'in' ? 'in' : p.play === 'out' ? 'out' : p.play === 'inout' ? 'in then out' : 'out then in';
      const note = clock?.loop ? snapNote('repeats', p.repeats, r) : '';
      how = `${word} ${r === 1 ? 'over the loop' : f2(r) + 'x per loop'}${note ? ` (${note})` : ''}`;
    }
    const warn = wired?.has('amount') && p.play !== 'hand' ? ' · Amount is wired: set Play to By hand' : '';
    return `revealing ${dir} · ${how}${warn}`;
  },
  render(ctx) {
    const p = ctx.params;
    const src = ctx.in.image;
    const w = src.width;
    const h = src.height;
    const amount = p.play === 'hand' ? p.amount : revealAmount(p, ctx.time);
    const dotsOn = p.dots !== false && p.dotAmount > 0;
    const ps = Math.max(1, ctx.px(p.pixelSize, src));
    // Margin: the picture is inset (in whole art pixels) so dots can sit past its edge. The simpler option: the frame keeps its size.
    const m = p.dots !== false ? Math.round((((p.margin ?? 0) / 100) * Math.min(w, h)) / ps) * ps : 0;
    const rw = Math.max(2, w - 2 * m);
    const rh = Math.max(2, h - 2 * m);
    const dirIdx = Math.max(0, REVEAL_DIRECTIONS.findIndex(([v]) => v === p.direction));
    const block = Math.max(1, Math.round(p.block));
    const style = p.edgeStyle === 'none' ? 0 : p.edgeStyle === 'dither' ? 1 : p.edgeStyle === 'fade' ? 2 : 3;
    const travel = dirIdx === 10 ? 1 : travelPx(p.direction, rw, rh);
    const band = style === 0 ? 1e-4 : dirIdx === 10 ? Math.min(0.6, p.edgeWidth * 0.12) : Math.max(0.01, (p.edgeWidth * block * ps) / Math.max(1, travel));
    const bgOn = p.background === 'color';
    const cs = colorSources(ctx, bgOn ? ['inkDark', 'inkLight', 'dotColor', 'bgColor'] : ['inkDark', 'inkLight', 'dotColor']);
    const image = ctx.gpu.pass({
      label: 'pixel-reveal',
      size: src,
      textures: { src, ...cs.textures },
      uniforms: {
        ...cs.uniforms,
        amount,
        dir: dirIdx,
        block,
        ps,
        split: p.mixed * 0.62,
        rag: p.ragged * 0.25,
        seed: Math.round(p.seed),
        band,
        style,
        dotsOn,
        dotAmount: p.dotAmount,
        dotPx: Math.max(1, Math.round(p.dotSize)),
        past: ctx.px(p.dotPast, src),
        keep: p.keep !== false,
        dotRand: dirIdx === 10,
        rect: [m, m, rw, rh],
        mosaic: p.mosaic,
        hatch: p.texture,
        hatchPer: Math.max(2, Math.round(h / 160)),
        exact: m === 0 && rw === w && rh === h,
      },
      wgsl: cs.wgsl + (bgOn ? '' : 'fn bgColor_at(uv: vec2f) -> vec4f { return vec4f(0.0); }\n') + WGSL,
    });
    return { image };
  },
});
