import { defineNode } from '../../define';
import { TEX_SEED_PARAM, TEX_SIZE_PARAM, TEX_WGSL, texSize } from '../../lib/gen-texture';

const LAYOUTS = ['brick', 'stack', 'planks', 'herringbone', 'hexagon', 'roof', 'cobbles'] as const;
const is = (...v: string[]) => (p: Record<string, unknown>) => v.includes(p.layout as string);

/**
 * Every layout answers for one point: which tile (a whole, wrapped number), where inside it (`at`, -1..1 about), and how far from its
 * edge (`d`, in uv units, positive inside, the gap already taken off). Ids and shifts come from WRAPPED rows, so the picture repeats.
 */
const TILES_WGSL = /* wgsl */ `
struct Tile { d: f32, id: f32, id2: f32, at: vec2f, low: f32 }
/** A rounded box: distance to the edge from inside. */
fn boxIn(p: vec2f, half: vec2f, r: f32) -> f32 {
  let q = abs(p) - half + vec2f(r);
  return r - length(max(q, vec2f(0.0))) - min(max(q.x, q.y), 0.0);
}
fn boxTile(p: vec2f, size: vec2f, cx: i32, cy: i32, s: i32) -> Tile {
  let m = min(size.x, size.y);
  let gap = u.gap * m;
  let half = max(size * 0.5 - vec2f(gap * 0.5), vec2f(1e-4));
  return Tile(boxIn(p, half, u.round * min(half.x, half.y)), th(cx, cy, s), th(cx, cy, s + 1), p / half, 1.0);
}
fn smin(a: f32, b: f32, k: f32) -> f32 { let h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0); return mix(b, a, h) - k * h * (1.0 - h); }

fn tileAt(uv0: vec2f, s: i32) -> Tile {
  let plan = i32(u.plan + 0.5);
  let cols = i32(u.cols + 0.5);
  var rows = i32(u.rows + 0.5);
  // the picture's edges run through the middle of tiles, not along a gap
  var half = 0.5 / vec2f(f32(cols), f32(rows + (rows & 1) * i32(plan == 4)));
  if (plan == 3) { half = vec2f(0.25 / f32(i32(u.len + 0.5) * max(cols, 1))); }
  if (plan == 6) { half = vec2f(0.0); }
  let uv = fract(uv0 + half);
  if (plan == 0 || plan == 1 || plan == 2) {
    let row = tw(i32(floor(uv.y * f32(rows))), rows);
    var shift = 0.0;
    if (plan == 0) { shift = fract(u.offset * f32(row)); }
    if (plan == 2) { shift = th(row, 3, s + 9); }
    let x = uv.x * f32(cols) + shift;
    let col = tw(i32(floor(x)), cols);
    let size = vec2f(1.0 / f32(cols), 1.0 / f32(rows));
    let p = (vec2f(fract(x), fract(uv.y * f32(rows))) - 0.5) * size;
    return boxTile(p, size, col, row, s);
  }
  if (plan == 3) {
    // herringbone: squares of one brick width; a brick is len squares long, the pattern repeats every 2 x len squares
    let len = i32(u.len + 0.5);
    let n = 2 * len * max(cols, 1);
    let g = uv * f32(n);
    let c = vec2i(floor(g));
    let k = tw(c.x - c.y, 2 * len);
    var org: vec2i;
    var ext: vec2f;
    if (k < len) { org = vec2i(c.x - k, c.y); ext = vec2f(f32(len), 1.0); }
    else { org = vec2i(c.x, c.y - (2 * len - 1 - k)); ext = vec2f(1.0, f32(len)); }
    let size = ext / f32(n);
    let p = (g - vec2f(org) - ext * 0.5) / f32(n);
    var t = boxTile(p, size, tw(org.x, n), tw(org.y, n), s);
    // the grain of a board runs along it
    if (k >= len) { t.at = t.at.yx; }
    return t;
  }
  if (plan == 4) {
    rows = rows + (rows & 1);
    // a hexagonal lattice: cells 1 wide, rows 0.866 apart
    let q = uv * vec2f(f32(cols), f32(rows));
    let j = i32(floor(q.y));
    var best = vec2f(9.0, 9.0);
    var bid = vec2i(0);
    for (var y = j - 1; y <= j + 1; y++) {
      let shift = 0.5 * f32(tw(y, rows) & 1);
      let x0 = i32(floor(q.x - shift));
      for (var x = x0 - 1; x <= x0 + 1; x++) {
        let d = vec2f(q.x - (f32(x) + shift + 0.5), (q.y - (f32(y) + 0.5)) * 0.8660254);
        if (dot(d, d) < dot(best, best)) { best = d; bid = vec2i(tw(x, cols), tw(y, rows)); }
      }
    }
    let a = abs(best);
    let inr = 0.5 - u.gap * 0.5;
    var h = vec3f(inr - a.x, inr - (a.x * 0.5 + a.y * 0.8660254), 0.0);
    let r = u.round * 0.25;
    let d = select(min(h.x, h.y), smin(h.x, h.y, r), r > 0.001);
    return Tile(d / f32(max(cols, 1)), th(bid.x, bid.y, s), th(bid.x, bid.y, s + 1), best * 2.0, 1.0);
  }
  if (plan == 5) {
    // roof: each row laps over the one below it with a rounded lower edge
    let g = uv * vec2f(f32(cols), f32(rows));
    let j = i32(floor(g.y));
    let bulge = 0.1 + u.round * 0.5;
    var row = j - 1;
    var x = g.x + 0.5 * f32(tw(row, rows) & 1);
    var lx = fract(x) - 0.5;
    var reach = bulge * (1.0 - sqrt(max(1.0 - 4.0 * lx * lx, 0.0)));
    var bottom = f32(j) + bulge - reach;
    if (g.y >= bottom) {
      row = j;
      x = g.x + 0.5 * f32(tw(row, rows) & 1);
      lx = fract(x) - 0.5;
      reach = bulge * (1.0 - sqrt(max(1.0 - 4.0 * lx * lx, 0.0)));
      bottom = f32(j + 1) + bulge - reach;
    }
    let col = tw(i32(floor(x)), cols);
    let ry = tw(row, rows);
    let w = 1.0 / f32(cols);
    let hh = 1.0 / f32(rows);
    let side = (0.5 - abs(lx) - u.gap * 0.5) * w;
    let low = (bottom - g.y) * hh;
    // how far down its own tile: the lower end stands higher
    let down = clamp(g.y - f32(row), 0.0, 1.5);
    return Tile(min(side, low), th(col, ry, s), th(col, ry, s + 1), vec2f(lx * 2.0, down * 2.0 - 1.0), 0.42 + 0.58 * clamp(down / (1.0 + bulge), 0.0, 1.0));
  }
  // cobbles: cells around jittered points; the distance to the borders, its corners rounded
  let g = uv * vec2f(f32(cols), f32(rows));
  let i = vec2i(floor(g));
  let sc = vec2f(1.0 / f32(cols), 1.0 / f32(rows));
  let jit = 0.5 + 0.4 * u.uneven;
  var near = vec2f(0.0);
  var nd = 1e9;
  var cell = vec2i(0);
  for (var y = -1; y <= 1; y++) {
    for (var x = -1; x <= 1; x++) {
      let c = i + vec2i(x, y);
      let w = vec2i(tw(c.x, cols), tw(c.y, rows));
      let pt = (vec2f(c) + 0.5 + (vec2f(th(w.x, w.y, s + 20), th(w.x, w.y, s + 21)) - 0.5) * jit) * sc;
      let r = pt - uv;
      if (dot(r, r) < nd) { nd = dot(r, r); near = r; cell = c; }
    }
  }
  let m = min(sc.x, sc.y);
  var d = 1.0;
  let k = m * (0.02 + u.round * 0.5);
  for (var y = -2; y <= 2; y++) {
    for (var x = -2; x <= 2; x++) {
      if (x == 0 && y == 0) { continue; }
      let c = cell + vec2i(x, y);
      let w = vec2i(tw(c.x, cols), tw(c.y, rows));
      let r = (vec2f(c) + 0.5 + (vec2f(th(w.x, w.y, s + 20), th(w.x, w.y, s + 21)) - 0.5) * jit) * sc - uv;
      let diff = r - near;
      let l = length(diff);
      if (l > 1e-6) { d = smin(d, dot(0.5 * (near + r), diff / l), k); }
    }
  }
  let w = vec2i(tw(cell.x, cols), tw(cell.y, rows));
  return Tile(d - u.gap * m * 0.5, th(w.x, w.y, s), th(w.x, w.y, s + 1), -near / (sc * 0.6), 1.0);
}
`;

export default defineNode({
  id: 'texture-tiles',
  title: 'Texture Tiles',
  category: 'generate',
  description: 'Tiles that repeat without a seam: brick, stacked, planks, herringbone, hexagon, roof tiles or cobbles. Gives a height picture, a mask of the tiles and a grey value per tile.',
  guide: {
    does: 'Seamless tiles. Image is their height (tiles high, gaps low), Tiles is white on the tiles, Random is one grey per tile.',
    steps: [
      'Pick a Layout, then Columns, Rows and Gap.',
      'Wire Image into a Material Height map.',
      'For colors: Random into Gradient Map, then Merge it over the gap color with Tiles as the mask, into the Color map.',
    ],
    seeAlso: ['texture-noise', 'gradient-map', 'normal-map'],
  },
  keywords: ['seamless', 'tileable', 'tiling', 'brick', 'wall', 'floor', 'planks', 'parquet', 'herringbone', 'hexagon', 'honeycomb', 'shingles', 'roof', 'cobblestone', 'stones', 'paving', 'mortar', 'material', 'pbr', 'texture'],
  inputs: {},
  optionalOutputs: ['mask', 'random'],
  outputs: {
    image: { type: 'image', label: 'Image' },
    mask: { type: 'mask', label: 'Tiles' },
    random: { type: 'image', label: 'Random' },
  },
  params: {
    layout: {
      type: 'enum',
      default: 'brick',
      label: 'Layout',
      options: [
        { value: 'brick', label: 'Brick' },
        { value: 'stack', label: 'Stack' },
        { value: 'planks', label: 'Planks' },
        { value: 'herringbone', label: 'Herringbone' },
        { value: 'hexagon', label: 'Hexagon' },
        { value: 'roof', label: 'Roof tiles' },
        { value: 'cobbles', label: 'Cobbles' },
      ],
    },
    columns: { type: 'number', default: 4, min: 1, max: 64, softMax: 32, step: 1, integer: true, label: 'Columns', hint: 'Tiles across. Herringbone: how often the pattern repeats.' },
    rows: { type: 'number', default: 8, min: 1, max: 64, softMax: 32, step: 1, integer: true, label: 'Rows', visibleIf: (p) => p.layout !== 'herringbone' },
    length: { type: 'number', default: 4, min: 2, max: 8, step: 1, integer: true, label: 'Brick length', hint: 'How many times as long as wide.', visibleIf: is('herringbone') },
    offset: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Offset', hint: 'How far each row is pushed along.', visibleIf: is('brick') },
    gap: { type: 'number', default: 0.08, min: 0, max: 0.5, step: 0.005, label: 'Gap', aka: ['mortar', 'grout'] },
    bevel: { type: 'number', default: 0.12, min: 0, max: 1, step: 0.01, label: 'Bevel', hint: 'How wide the sloped edge of a tile is.' },
    rounded: { type: 'number', default: 0.15, min: 0, max: 1, step: 0.01, label: 'Rounded corners' },
    chips: { type: 'number', default: 0.2, min: 0, max: 1, step: 0.01, label: 'Chipped edges' },
    uneven: { type: 'number', default: 0.3, min: 0, max: 1, step: 0.01, label: 'Unevenness', hint: 'Tiles of different height and tilt, and rougher faces.' },
    seed: TEX_SEED_PARAM,
    size: TEX_SIZE_PARAM,
  },
  summary: (p) => `${p.layout} · ${p.size} px`,
  render(ctx) {
    const p = ctx.params;
    const size = texSize(p.size);
    const uniforms = {
      plan: LAYOUTS.indexOf(p.layout), cols: p.columns, rows: p.rows, len: p.length, offset: p.offset, gap: p.gap, bevel: p.bevel,
      round: p.rounded, chips: p.chips, uneven: p.uneven, seed: p.seed,
    };
    const shader = (out: string) => TEX_WGSL + TILES_WGSL + /* wgsl */ `
fn fx(uv0: vec2f, px: vec2f) -> vec4f {
  let s = i32(u.seed) * 7919 + 37;
  var uv = uv0;
  // chips and wear: the edge is read from a slightly bent place
  if (u.chips > 0.0) { uv = twarp(uv0, vec2i(24, 24), u.chips * 0.012, 4, s + 3, 0.0); }
  let cob = i32(u.plan + 0.5) == 6;
  if (cob) { uv = twarp(uv, vec2i(i32(u.cols), i32(u.rows)) * 2, 0.22 * u.uneven / max(u.cols, u.rows), 3, s + 61, 0.0); }
  var t = tileAt(uv, s);
  // about one tile's short side
  let unit = 1.0 / select(max(u.cols, u.rows), 2.0 * u.len * u.cols, i32(u.plan + 0.5) == 3);
  if (u.chips > 0.0) {
    let bite = tfbm(uv0, vec2i(16, 16), 5, 0.6, s + 5, 0.0);
    t.d -= u.chips * unit * 0.3 * smoothstep(0.1, 0.55, bite);
  }
  let aa = 1.0 / u.size.x;
  let inside = smoothstep(-aa, aa, t.d);
${out}
}`;
    const image = ctx.gpu.pass({
      label: 'texture-tiles height',
      size,
      uniforms,
      wgsl: shader(`  let b = max(u.bevel * unit * 0.5, aa);
  let e = clamp(t.d / b, 0.0, 1.0);
  // a rounded shoulder
  var h = sqrt(max(e * (2.0 - e), 0.0));
  // stones are domes
  if (cob) { h = mix(h, pow(clamp(t.d / (unit * 0.42), 0.0, 1.0), 0.45), 0.7); }
  let dir = (t.id2 - 0.5) * TAU;
  let level = 0.78 - u.uneven * 0.3 * t.id + u.uneven * 0.14 * dot(t.at, vec2f(cos(dir), sin(dir)));
  let face = tfbm(uv0, vec2i(8, 8), 6, 0.6, s + 11, 0.0) * u.uneven * 0.16;
  let ground = 0.12 + tfbm(uv0, vec2i(48, 48), 3, 0.6, s + 13, 0.0) * 0.08;
  let lumps = select(0.0, tfbm(uv0, vec2i(i32(u.cols), i32(u.rows)) * 3, 4, 0.55, s + 17, 0.0) * u.uneven * 0.22, cob);
  let v = mix(ground, clamp((level + face + lumps) * t.low, 0.0, 1.0), h * inside);
  return vec4f(vec3f(clamp(v, 0.0, 1.0)), 1.0);`),
    });
    const mask = ctx.wants('mask') ? ctx.gpu.passMask({ label: 'texture-tiles mask', size, uniforms, wgsl: shader('  return vec4f(inside);') }) : undefined;
    const random = ctx.wants('random') ? ctx.gpu.pass({ label: 'texture-tiles random', size, uniforms, wgsl: shader('  return vec4f(vec3f(t.id), 1.0);') }) : undefined;
    return { image, ...(mask ? { mask } : {}), ...(random ? { random } : {}) };
  },
});
