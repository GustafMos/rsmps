/**
 * Turning Discs: two pictures in one cloud of discs. The discs sit on rows; in one row, disc k has depth slot k and column
 * order[k], a shuffle of the columns. Seen from the front you read the columns (picture A), from the side the depth slots
 * (picture B), so the same discs cover both pictures completely. Turning the cloud a quarter turn goes from one to the other.
 * At each end the real picture lies over the discs, exact to the pixel.
 *
 * Drawing uses render pipelines only, textureLoad in the vertex stage and no storage, so a live web page runs it (WebGL2).
 */
import type { ImageValue, NodeGpu, Spot } from '../types';
import { Frame, depthBuffer, kept, keptTexture, pipe, type Tex } from './fall/gpu';

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
export const smooth = (a: number, b: number, x: number): number => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

const wrap1 = (v: number): number => v - Math.floor(v);

export interface Cloud {
  cols: number;
  rows: number;
  /** order[j * cols + k]: the column of the disc in depth slot k of row j. Each row is a shuffle of 0..cols-1. */
  order: Int32Array;
  /** Column (16 bits), jitter x, jitter y per disc. */
  place: Uint8Array;
  /** Four random numbers per disc. */
  random: Uint8Array;
}

/** The discs, the same on every machine. Each row is shuffled, leaning into a slow twist so the cloud keeps the hint of a ribbon. Pure. */
export function makeCloud(cols: number, rows: number): Cloud {
  let seed = 7;
  const rnd = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const order = new Int32Array(cols * rows);
  const place = new Uint8Array(cols * rows * 4);
  const random = new Uint8Array(cols * rows * 4);
  const key = new Float64Array(cols);
  const list = Array.from({ length: cols }, (_, i) => i);
  for (let j = 0; j < rows; j++) {
    const twist = (j / rows) * 1.35;
    for (let i = 0; i < cols; i++) key[i] = wrap1(i / cols + twist) + (rnd() - 0.5) * 1.1;
    const sorted = list.slice().sort((a, b) => key[a] - key[b]);
    for (let k = 0; k < cols; k++) {
      const n = j * cols + k;
      order[n] = sorted[k];
      place[n * 4] = sorted[k] >> 8;
      place[n * 4 + 1] = sorted[k] & 255;
      place[n * 4 + 2] = rnd() * 255;
      place[n * 4 + 3] = rnd() * 255;
      for (let c = 0; c < 4; c++) random[n * 4 + c] = rnd() * 255;
    }
  }
  return { cols, rows, order, place, random };
}

export interface Layout {
  /** Middle of the pictures in pixels. */
  cx: number;
  cy: number;
  /** Side of the square the cloud fills, for A and B; a picture is contained in it. */
  sideA: number;
  sideB: number;
  /** Size of each picture as a share of its square. */
  a: [number, number];
  b: [number, number];
}

export interface Placing {
  size: number;
  center: [number, number];
  tallSize: number;
  tallCenter: [number, number];
}

/** Where the pictures sit on a canvas: contained in `size` of a wide canvas, or in `tallSize` of the width of a tall one. Pure. */
export function layoutOf(W: number, H: number, aspectA: number, aspectB: number, s: Placing): Layout {
  const tall = W < H * 0.85;
  const share = tall ? (s.tallSize > 0 ? s.tallSize : s.size) : s.size;
  const bw = share * W;
  const bh = share * H;
  const face = (a: number): { side: number; box: [number, number] } => {
    const w = Math.min(bw, bh * a);
    const h = w / a;
    const side = Math.max(w, h, 1);
    return { side, box: [w / side, h / side] };
  };
  const A = face(aspectA);
  const B = face(aspectB);
  const [x, y] = tall ? s.tallCenter : s.center;
  return { cx: x * W, cy: y * H, sideA: A.side, sideB: B.side, a: A.box, b: B.box };
}

/** The layout `amount` of the way into a box: each picture as large as fits it. Pure. */
export function staged(home: Layout, aspectA: number, aspectB: number, to: NonNullable<DiscSettings['stage']>): Layout {
  const t = clamp01(to.amount);
  const e = t * t * (3 - 2 * t);
  const face = (aspect: number): { side: number; box: [number, number] } => {
    const w = Math.min(to.w, to.h * aspect);
    const h = w / aspect;
    const side = Math.max(w, h, 1);
    return { side, box: [w / side, h / side] };
  };
  const mix = (a: number, b: number) => a + (b - a) * e;
  const A = face(aspectA);
  const B = face(aspectB);
  return { cx: mix(home.cx, to.x + to.w / 2), cy: mix(home.cy, to.y + to.h / 2), sideA: mix(home.sideA, A.side), sideB: mix(home.sideB, B.side), a: e < 0.5 ? home.a : A.box, b: e < 0.5 ? home.b : B.box };
}

export interface Moment {
  /** How far the cloud has turned, 0 (A in front) to 1 (B in front). */
  turn: number;
  /** How loose the discs are: 0 flat and still, 1 a cloud. */
  mess: number;
  /** How much of the real picture A or B lies over the discs. */
  sharpA: number;
  sharpB: number;
}

/** Where the sharp picture stands, as a clickable thing; null while it is mostly discs. Pure. */
export function spotOf(layout: Layout, m: Moment, W: number, H: number, item: number): Spot | null {
  const front = m.sharpA >= 0.5 ? { side: layout.sideA, box: layout.a } : m.sharpB >= 0.5 ? { side: layout.sideB, box: layout.b } : null;
  if (!front) return null;
  const w = (front.side * front.box[0]) / 2;
  const h = (front.side * front.box[1]) / 2;
  const [x0, y0, x1, y1] = [(layout.cx - w) / W, (layout.cy - h) / H, (layout.cx + w) / W, (layout.cy + h) / H];
  return { item, quad: [x0, y0, x1, y0, x1, y1, x0, y1] };
}

/** The whole pixels a settled picture and its floor shadow touch: left, top, width, height. Pure. */
export function partOf(layout: Layout, m: Moment, W: number, H: number, shadow: number): [number, number, number, number] {
  const front = m.sharpA >= 1 ? { side: layout.sideA, box: layout.a } : { side: layout.sideB, box: layout.b };
  const under = shadow > 0.001 ? layout.sideA + (layout.sideB - layout.sideA) * m.turn : 0;
  const half = Math.max(front.side * front.box[0] * 0.5, under * 0.575) + 2;
  const up = Math.max(front.side * front.box[1] * 0.5, 0) + 2;
  const down = Math.max(up, under * 0.585 + 2);
  const clip = (v: number, most: number) => Math.min(most, Math.max(0, v));
  const x = clip(Math.floor(layout.cx - half), W - 1);
  const y = clip(Math.floor(layout.cy - up), H - 1);
  return [x, y, Math.max(1, clip(Math.ceil(layout.cx + half), W) - x), Math.max(1, clip(Math.ceil(layout.cy + down), H) - y)];
}

/** Everything that happens at progress `p`. Pure. */
export function momentOf(p: number, fly: number, mess: number): Moment {
  const t = clamp01(p);
  const turn = t * t * (3 - 2 * t);
  const loose = smooth(0, 1, clamp01((Math.min(turn, 1 - turn) - 0.006) / 0.2));
  const sharp = 1 - smooth(0, 0.05, fly);
  return { turn, mess: loose * mess, sharpA: (1 - smooth(0, 0.09, t)) * sharp, sharpB: smooth(0.91, 1, t) * sharp };
}

export interface DiscSettings extends Placing {
  /** The item a click on the sharp picture opens; below 0 it cannot be clicked. */
  opens?: number;
  progress: number;
  discs: number;
  discSize: number;
  depth: number;
  mess: number;
  fly: number;
  background: [number, number, number, number];
  shadow: number;
  /** Turn of the cloud towards the pointer, -1..1. */
  lookX: number;
  lookY: number;
  /** How fast the page is being thrown, 0..1: the discs stretch into flat streaks and stream past the sides. */
  streak?: number;
  /** 0 = shaded discs, 1 = plain flat ones. */
  flat?: number;
  /** 0..1: the whole cloud shrinks away. */
  away?: number;
  /** A finger in the picture that pushes the loose discs apart: canvas pixels, and how hard (0..1). */
  finger?: { x: number; y: number; push: number };
  /** The cloud moves `amount` of the way into this box (canvas pixels): the stage beside an open project's words. */
  stage?: { amount: number; x: number; y: number; w: number; h: number };
  phase: number;
  loopSeconds: number;
}

const HEAD = /* wgsl */ `
struct U {
  view: vec4f,  // canvas width, height, middle x, y
  cloud: vec4f, // side in pixels, columns, rows, looseness
  turn: vec4f,  // cos, sin of the turn, cos, sin of the tip
  more: vec4f,  // turn 0..1, loop angle, fly, lens depth
  box: vec4f,   // picture A width, height, picture B width, height (shares of the square)
  opt: vec4f,   // disc size, drift cycles per loop, mirrored B, floor shadow
  sharp: vec4f, // sharp A, sharp B, side A, side B (pixels)
  bg: vec4f,    // premultiplied
  fast: vec4f,  // streaking 0..1, flat discs, shrunk away, unused
  hand: vec4f,  // finger x, y in pixels, how hard it pushes, its reach in pixels
}
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var smp: sampler;
@group(0) @binding(2) var rep: sampler;
`;

/** One cell per disc: the mean colour (premultiplied) of the part of the picture that disc stands on. */
const CELLS = /* wgsl */ `
struct U { a: vec4f, b: vec4f } // columns, rows, picture width, height; mirrored
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var smp: sampler;
@group(0) @binding(2) var rep: sampler;
@group(0) @binding(3) var src: texture_2d<f32>;
@vertex fn vs(@builtin(vertex_index) vi: u32) -> @builtin(position) vec4f {
  let p = vec2f(f32((vi << 1u) & 2u), f32(vi & 2u));
  return vec4f(p * 2.0 - 1.0, 0.0, 1.0);
}
@fragment fn fs(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let x = pos.x / u.a.x - 0.5;
  let y = (u.a.y * 0.5 - pos.y) / u.a.x;
  var uv = vec2f(x / u.a.z + 0.5, 0.5 - y / u.a.w);
  let step = vec2f(1.0 / (u.a.x * u.a.z), 1.0 / (u.a.x * u.a.w)) * 0.25;
  var sum = vec4f(0.0);
  for (var j = 0; j < 4; j += 1) {
    for (var i = 0; i < 4; i += 1) {
      let q = uv + (vec2f(f32(i), f32(j)) - 1.5) * step;
      if (all(q >= vec2f(0.0)) && all(q <= vec2f(1.0))) {
        sum += textureSampleLevel(src, smp, vec2f(select(q.x, 1.0 - q.x, u.b.x > 0.5), q.y), 0.0);
      }
    }
  }
  return sum / 16.0;
}
`;

const DISC = HEAD + /* wgsl */ `
@group(0) @binding(3) var place: texture_2d<f32>;
@group(0) @binding(4) var chance: texture_2d<f32>;
@group(0) @binding(5) var cellsA: texture_2d<f32>;
@group(0) @binding(6) var cellsB: texture_2d<f32>;

struct V {
  @builtin(position) pos: vec4f,
  @location(0) p: vec2f,
  @location(1) col: vec3f,
  @location(2) spin: vec4f, // angle, squash, softness, radius in pixels
  @location(3) fade: vec2f, // alpha, looseness
}

fn face(q: f32, front: vec2i, side: vec2i) -> vec4f {
  if (q < 0.5) { return textureLoad(cellsA, front, 0); }
  return textureLoad(cellsB, side, 0);
}

@vertex fn vs(@builtin(vertex_index) vi: u32, @builtin(instance_index) n: u32) -> V {
  var o: V;
  let G = u.cloud.y;
  let cols = u32(G);
  let k = n % cols;
  let j = n / cols;
  let at = vec2i(i32(k), i32(j));
  let pl = textureLoad(place, at, 0);
  let r = textureLoad(chance, at, 0);
  let col = floor(pl.r * 255.0 + 0.5) * 256.0 + floor(pl.g * 255.0 + 0.5);
  let shift = f32(j & 1u) * 0.5 - 0.25;
  let jit = vec2f(pl.b, pl.a) - 0.5;
  var p = vec3f((col + 0.5 + shift + jit.x * 0.22) / G - 0.5, (u.cloud.z * 0.5 - f32(j) - 0.5 - jit.y * 0.24) / G, (f32(k) + 0.5 + shift + jit.y * 0.22) / G - 0.5);
  // the cell of each picture this disc carries: the column in front, the depth slot seen from the side
  let front = vec2i(i32(col), i32(j));
  let side = vec2i(i32(clamp(floor((-p.z + 0.5) * G), 0.0, G - 1.0)), i32(j));
  let mess = u.cloud.w;
  let t = u.more.y * u.opt.y;
  let q = u.more.x + (r.x - 0.5) * 0.95 * mess;
  var c = face(q, front, side);
  // air in this picture: while loose, some discs borrow the other picture instead
  if (c.a < 0.2 && mess > 0.12 && r.w < mess * 1.3) { c = face(1.0 - step(0.5, q), front, side); }
  let lum = dot(c.rgb, vec3f(0.3, 0.6, 0.1)) / max(c.a, 0.001);
  var rgb = c.rgb / max(c.a, 0.001);
  var air = c.a < 0.43;
  let edge = abs(fract(q) - 0.5) * 2.0; // 0 while a disc turns over
  let flip = mix(1.0, 0.12 + 0.88 * smoothstep(0.0, 0.55, edge), smoothstep(0.0, 0.3, mess));
  p += vec3f(sin(t + r.y * 6.28 + p.y * 9.0), sin(t + r.x * 6.28 + p.x * 7.0), cos(t * 2.0 + r.z * 6.28 + p.y * 8.0)) * (0.012 + 0.03 * r.w * r.w) * mess;
  let cs = u.turn.x; let sn = u.turn.y; let cp = u.turn.z; let sp = u.turn.w;
  let X = p.x * cs - p.z * sn;
  var D = p.x * sn + p.z * cs;
  let Y = p.y * cp - D * sp;
  D = p.y * sp + D * cp;
  let fly = u.more.z;
  let lens = mess * 0.42 * u.more.w + fly * 1.45; // orthographic at each end, long in between, wide when flying in
  let w = 1.0 - D * lens;
  let S = u.cloud.x * (1.0 + fly * 1.5);
  let s = u.view.zw + vec2f(X, -Y) * S / max(w, 0.05);
  let dust = mix(1.0, 0.8 + 0.45 * r.w + 3.6 * pow(r.z, 12.0), min(mess, 1.0));
  let blur = fly * max(0.0, abs(D - 0.1) - 0.06) * 1.6;
  var size = (1.66 - 0.12 * lum) / G * S * u.opt.x * dust / max(w, 0.05);
  if (mess > 0.5 && air) { size = S / G * 0.8 * u.opt.x; air = c.a < 0.05; if (air) { size = 0.0; } }
  size += blur * u.cloud.x * 0.045;
  size = min(size, u.cloud.x * 0.2);
  // a touch more colour and contrast while loose, none at the ends so the real picture matches
  let rich = clamp((mix(vec3f(lum), rgb, 1.28) - 0.478) * 1.12 + 0.463, vec3f(0.016), vec3f(0.97));
  rgb = mix(rgb, rich, smoothstep(0.0, 0.25, mess));
  rgb = mix(rgb, mix(vec3f(0.85, 0.83, 0.8), u.bg.rgb / max(u.bg.a, 0.001), u.bg.a), min(mess, 1.0) * clamp(-D * 0.75, 0.0, 0.45)); // far discs fade into the air
  rgb *= 1.0 - mess * 0.16 * (1.0 - smoothstep(-0.1, 0.4, D));
  o.col = clamp(mix(vec3f(dot(rgb, vec3f(0.3, 0.6, 0.1))), rgb, 1.0 + 0.55 * mess), vec3f(0.0), vec3f(1.0));
  let angle = r.y * 6.283 + sin(t + r.z * 6.283) * (r.z - 0.5) * 6.0 * mess;
  let squash = mix(1.0, 0.28 + 0.72 * abs(cos(t * (1.0 + floor(r.w * 2.0)) + r.x * 6.283)), min(mess, 1.0) * (1.0 - fly * 0.4)) * flip;
  // thrown: the cloud spreads past the sides of the picture and every disc draws out into a flat streak
  let fast = u.fast.x;
  var at2 = s;
  var stretch = 1.0;
  // a finger among the loose discs pushes them out of its way
  if (u.hand.z > 0.001) {
    let away = s - u.hand.xy;
    let far = length(away) + 0.001;
    let by = u.hand.z * clamp(mess * 8.0, 0.0, 1.0) * exp(-far * far / (u.hand.w * u.hand.w));
    at2 += away / far * by * u.hand.w * (0.75 + 0.5 * r.y);
    size *= 1.0 + by * 0.4;
  }
  if (fast > 0.0) {
    at2 = u.view.zw + (at2 - u.view.zw) * (1.0 + fast * vec2f(0.8 + 1.8 * r.w * r.w, 0.12 * r.z));
    size *= 1.0 + fast * 0.35;
    stretch = 1.0 + fast * 5.0 * (0.35 + r.z);
    if (r.w < fast * 0.45) { size = 0.0; }
  }
  size *= 1.0 - u.fast.z;
  let R = max(size * 0.5, 0.5);
  o.spin = vec4f(angle, squash, clamp(blur * 1.7, 0.0, 0.9), R);
  o.fade = vec2f(1.0 / (1.0 + blur * blur * 3.0), mess);
  // one triangle round the disc (circle of radius 1 inside it): three corners to work out, not four
  let corner = vec2f(select(0.0, select(1.7320508, -1.7320508, vi == 1u), vi > 0u), select(-2.0, 1.0, vi > 0u));
  var half = R + 0.5;
  o.p = corner * (1.0 + 0.5 / R);
  var px = at2 + corner * half;
  if (stretch > 1.02) {
    // a longer and a taller triangle, so the whole streak fits inside it
    let big = corner * 1.8 * vec2f(stretch, 1.0);
    o.p = big * (1.0 + 0.5 / R);
    px = at2 + big * half;
  }
  o.fade.y = select(mess, -stretch, stretch > 1.02);
  o.pos = vec4f(px.x / u.view.x * 2.0 - 1.0, 1.0 - px.y / u.view.y * 2.0, clamp(0.5 - D * 0.45, 0.0, 1.0), 1.0);
  if (w < 0.12 || air || size <= 0.0) { o.pos = vec4f(9.0, 9.0, 0.5, 1.0); }
  return o;
}

@fragment fn fs(v: V) -> @location(0) vec4f {
  let c = cos(v.spin.x); let s = sin(v.spin.x);
  let sq = v.spin.y; let soft = v.spin.z; let R = v.spin.w; let mess = v.fade.y;
  let p = v.p;
  if (mess < 0.0) { // a streak: flat colour, round ends
    let e = 1.0 - smoothstep(0.6, 1.1, length(vec2f(max(abs(p.x) + mess + 1.0, 0.0), p.y)));
    if (e < 0.25) { discard; }
    return vec4f(v.col * e * 0.92, e * 0.92);
  }
  let q = vec2f(c * p.x + s * p.y, (c * p.y - s * p.x) / max(sq, 0.1));
  let d = length(q);
  let aa = min(0.65 / R + soft, 1.0);
  let al = (1.0 - smoothstep(1.0 - aa * mix(0.6, 1.0, soft), 1.0 + aa * 0.6 * (1.0 - soft), d)) * v.fade.x;
  if (al < mix(0.04, 0.4, step(0.15, mess)) + 0.1 * soft) { discard; } // in the cloud only solid pixels claim depth
  let big = smoothstep(1.1, 3.5, R) * smoothstep(0.0, 0.3, mess); // flat at the ends, so the discs match the picture
  let tilt = dot(vec2f(-s, c), vec2f(0.5, 0.8)) * (1.0 - sq); // a tipped disc catches the light differently
  let light = 1.0 + (-p.x * 0.07 - p.y * 0.11) * big + tilt * 0.45 * smoothstep(0.0, 0.2, mess);
  let rim = 1.0 - smoothstep(0.5, 1.0, d) * (0.2 + 0.15 * mess) * big * (1.0 - soft);
  let h = p - vec2f(-0.33, -0.42);
  let spec = exp(-dot(h, h) * 11.0) * (0.1 + 0.16 * mess) * big * (1.0 - soft);
  return vec4f((v.col * mix(light * rim, 1.0, u.fast.y) + spec * (1.0 - u.fast.y)) * al, al);
}
`;

const COMPOSE = HEAD + /* wgsl */ `
@group(0) @binding(3) var discs: texture_2d<f32>;
@group(0) @binding(4) var picA: texture_2d<f32>;
@group(0) @binding(5) var picB: texture_2d<f32>;
@group(0) @binding(6) var softA: texture_2d<f32>;
@group(0) @binding(7) var softB: texture_2d<f32>;
@group(0) @binding(8) var behind: texture_2d<f32>;

@vertex fn vs(@builtin(vertex_index) vi: u32) -> @builtin(position) vec4f {
  let p = vec2f(f32((vi << 1u) & 2u), f32(vi & 2u));
  return vec4f(p * 2.0 - 1.0, 0.0, 1.0);
}

/** The picture itself in its box; four taps when it is much larger than the box. */
fn sharp(tex: texture_2d<f32>, at: vec2f, side: f32, box: vec2f, mirrored: bool) -> vec4f {
  let size = box * side;
  var uv = (at - u.view.zw) / size + 0.5;
  let cover = clamp(min(uv, 1.0 - uv) * size + 0.5, vec2f(0.0), vec2f(1.0));
  uv = clamp(uv, vec2f(0.0), vec2f(1.0));
  if (mirrored) { uv.x = 1.0 - uv.x; }
  let dim = vec2f(textureDimensions(tex));
  var c = textureSampleLevel(tex, smp, uv, 0.0);
  if (max(dim.x / size.x, dim.y / size.y) > 1.5) {
    let e = 0.25 / size;
    c = (textureSampleLevel(tex, smp, uv + e, 0.0) + textureSampleLevel(tex, smp, uv - e, 0.0)
      + textureSampleLevel(tex, smp, uv + vec2f(e.x, -e.y), 0.0) + textureSampleLevel(tex, smp, uv - vec2f(e.x, -e.y), 0.0)) * 0.25;
  }
  return c * cover.x * cover.y;
}

@fragment fn fs(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let at = pos.xy;
  var base = u.bg;
  let under = textureSampleLevel(behind, smp, at / u.view.xy, 0.0);
  base = under + base * (1.0 - under.a);
  // a soft shadow on the floor under the picture
  if (u.opt.w > 0.001) {
    let side = mix(u.sharp.z, u.sharp.w, u.more.x);
    let d = length((at - u.view.zw - vec2f(0.0, side * 0.53)) / vec2f(side * 0.575, side * 0.055));
    let k = select(mix(0.14, 0.0, clamp((d - 0.55) / 0.45, 0.0, 1.0)), mix(0.34, 0.14, d / 0.55), d < 0.55) * u.opt.w * 1.6;
    base = vec4f(vec3f(0.2, 0.165, 0.125) * k, k) + base * (1.0 - k);
  }
  var out = base;
  // a blurred copy under the discs, so no gaps show while they are still close together
  let mess = u.cloud.w;
  let first = u.more.x < 0.5;
  let squeeze = max(select(u.turn.y, u.turn.x, first), 0.05);
  let weight = (1.0 - u.fast.z) * (1.0 - smoothstep(0.02, 0.35, mess)) * (1.0 - smoothstep(0.0, 0.15, u.more.z)) * 0.9 * step(0.0005, 1.0 - select(u.sharp.y, u.sharp.x, first));
  if (weight > 0.001) {
    let side = select(u.sharp.w, u.sharp.z, first);
    let box = select(u.box.zw, u.box.xy, first);
    let cols = u.cloud.y;
    var rel = (at - u.view.zw) / side;
    rel.x /= squeeze;
    let rows = u.cloud.z;
    let uv = vec2f(rel.x + 0.5, rel.y * cols / rows + 0.5);
    if (all(uv >= vec2f(0.0)) && all(uv <= vec2f(1.0)) && all(abs(rel) <= box * 0.5)) {
      var c = vec4f(0.0);
      if (first) { c = textureSampleLevel(softA, smp, uv, 0.0); } else { c = textureSampleLevel(softB, smp, uv, 0.0); }
      out = c * weight + out * (1.0 - c.a * weight);
    }
  }
  let d = textureLoad(discs, vec2i(at), 0);
  out = d + out * (1.0 - d.a);
  // the real picture, exact, at the two ends
  if (u.sharp.x > 0.0005) {
    let c = sharp(picA, at, u.sharp.z, u.box.xy, false);
    out = mix(out, c + base * (1.0 - c.a), u.sharp.x);
  }
  if (u.sharp.y > 0.0005) {
    let c = sharp(picB, at, u.sharp.w, u.box.zw, u.opt.z > 0.5);
    out = mix(out, c + base * (1.0 - c.a), u.sharp.y);
  }
  return out;
}
`;

function cells(gpu: NodeGpu, key: string, pic: ImageValue, cols: number, rows: number, box: [number, number], mirrored: boolean): Tex {
  return kept(gpu, key && `discs cells|${key}|${cols}x${rows}|${box.join()}|${mirrored}`, (own) => {
    const t = own(keptTexture(gpu, cols, rows));
    const p = pipe(gpu, { key: 'discs cells', code: CELLS, vs: 'vs', fs: 'fs', format: 'rgba8unorm', textures: 1 });
    const f = new Frame(gpu);
    f.pass({ texture: t }, [{ pipe: p, uniforms: new Float32Array([cols, rows, box[0], box[1], mirrored ? 1 : 0, 0, 0, 0]), textures: [pic.texture], verts: 3 }]);
    f.submit();
    return t;
  });
}

export function cloudTextures(gpu: NodeGpu, cols: number, rows: number): { place: Tex; chance: Tex } {
  return kept(gpu, `discs cloud|${cols}x${rows}`, (own) => {
    const c = makeCloud(cols, rows);
    const upload = (data: Uint8Array): Tex => {
      const t = own(keptTexture(gpu, cols, rows));
      gpu.device.queue.writeTexture({ texture: t }, data as unknown as BufferSource, { bytesPerRow: cols * 4 }, [cols, rows]);
      return t;
    };
    return { place: upload(c.place), chance: upload(c.random) };
  });
}

/** One see-through texel, for when nothing is wired behind. */
const nothing = (gpu: NodeGpu): Tex => kept(gpu, 'discs nothing', (own) => own(keptTexture(gpu, 1, 1)));

/** Draw one moment. `b` null: A mirrored stands on the other side. Keys name the pictures so work on them is done once. */
export function drawDiscs(
  gpu: NodeGpu,
  size: { width: number; height: number; unit: number },
  a: ImageValue,
  b: ImageValue | null,
  keys: { a: string; b: string },
  s: DiscSettings,
  behind: ImageValue | null = null,
): ImageValue {
  const W = size.width;
  const H = size.height;
  const mirrored = !b;
  const picB = b ?? a;
  const home = layoutOf(W, H, a.width / a.height, picB.width / picB.height, s);
  const layout = s.stage && s.stage.amount > 0 ? staged(home, a.width / a.height, picB.width / picB.height, s.stage) : home;
  const fly = clamp01(s.fly);
  const m = momentOf(s.progress, fly, s.mess);
  const streak = clamp01(s.streak ?? 0);
  if (streak > 0) {
    m.mess = Math.max(m.mess, Math.min(1, streak * 3));
    const still = 1 - Math.min(1, streak * 8);
    m.sharpA *= still;
    m.sharpB *= still;
  }
  const away = clamp01(s.away ?? 0);
  m.sharpA *= 1 - away;
  m.sharpB *= 1 - away;
  // discs finer than the screen can show cost and add nothing: a small picture takes fewer
  const cols = Math.max(8, Math.min(400, Math.round(s.discs), Math.ceil(Math.max(layout.sideA, layout.sideB) / 1.6)));
  const rows = Math.max(1, Math.ceil(cols * Math.max(layout.a[1], layout.b[1]) - 1e-6));
  const theta = (m.turn * Math.PI) / 2;
  const tip = -s.lookY * 0.22;
  const yaw = theta + s.lookX * 0.28;
  const side = layout.sideA + (layout.sideB - layout.sideA) * m.turn;
  const bgA = clamp01(s.background[3]);
  const uniforms = new Float32Array([
    W, H, layout.cx, layout.cy,
    side, cols, rows, m.mess,
    Math.cos(yaw), Math.sin(yaw), Math.cos(tip), Math.sin(tip),
    m.turn, s.phase * Math.PI * 2, fly, s.depth,
    layout.a[0], layout.a[1], layout.b[0], layout.b[1],
    s.discSize, Math.max(1, Math.round((0.45 * s.loopSeconds) / (Math.PI * 2))), mirrored ? 1 : 0, s.shadow,
    m.sharpA, m.sharpB, layout.sideA, layout.sideB,
    s.background[0] * bgA, s.background[1] * bgA, s.background[2] * bgA, bgA,
    streak, clamp01(s.flat ?? 0), away, 0,
    s.finger?.x ?? 0, s.finger?.y ?? 0, clamp01(s.finger?.push ?? 0), Math.max(1, layout.sideA * 0.11),
  ]);
  const ca = cells(gpu, keys.a, a, cols, rows, layout.a, false);
  const cb = cells(gpu, mirrored ? keys.a : keys.b, picB, cols, rows, layout.b, mirrored);
  // the soft copies cover the same rows with far fewer columns
  const few = 40;
  const fewRows = Math.max(1, Math.round((few * rows) / cols));
  const sa = cells(gpu, keys.a, a, few, fewRows, layout.a, false);
  const sb = cells(gpu, mirrored ? keys.a : keys.b, picB, few, fewRows, layout.b, mirrored);
  const { place, chance } = cloudTextures(gpu, cols, rows);

  const image = gpu.alloc(W, H, size.unit);
  const frame = new Frame(gpu);
  // at an end the real picture covers everything: no need to draw the discs
  const covered = m.sharpA >= 1 || m.sharpB >= 1;
  const deep = (m.mess >= 0.15 || fly >= 0.05) && streak === 0;
  const disc = pipe(gpu, { key: deep ? 'discs deep' : 'discs flat', code: DISC, vs: 'vs', fs: 'fs', format: image.texture.format, textures: 4, blend: true, depth: deep ? { write: true } : null });
  const z = deep ? depthBuffer(gpu, W, H) : null;
  const discs = covered ? [] : [{ pipe: disc, uniforms, textures: [place, chance, ca, cb], verts: 3, instances: cols * rows }];
  const compose = pipe(gpu, { key: 'discs compose', code: COMPOSE, vs: 'vs', fs: 'fs', format: image.texture.format, textures: 6 });
  const composing = (discLayer: Tex) => ({ pipe: compose, uniforms, textures: [discLayer, a.texture, picB.texture, sa, sb, behind?.texture ?? nothing(gpu)], verts: 3 });
  let layer: Tex | null = null;
  if (m.sharpA > 0 || m.sharpB > 0) {
    const part = covered && bgA === 0 && behind && behind.width === W && behind.height === H && behind.texture.format === image.texture.format ? partOf(layout, m, W, H, s.shadow) : null;
    if (part) {
      // at rest only the picture's own part (and its shadow) differs from what is behind: the rest is a copy
      frame.copy(behind!.texture, image.texture);
      frame.pass({ texture: image.texture }, [{ ...composing(nothing(gpu)), box: part }], { clear: false });
      frame.submit();
      return withSpot(image, layout, m, W, H, s.opens);
    }
    // the real picture lies over the discs: they go on their own sheet first
    layer = gpu.scratchTexture({ width: W, height: H, format: image.texture.format, usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING, label: 'discs layer' });
    frame.pass({ texture: layer }, discs, { depth: z });
    frame.pass({ texture: image.texture }, [composing(layer)]);
  } else {
    // no picture on top: what lies under the discs first, then the discs straight onto it. With nothing of its own under them
    // (no background, shadow or soft copy) that is just what is behind, copied, which costs far less than a pass.
    const soft = (1 - smooth(0.02, 0.35, m.mess)) * (1 - smooth(0, 0.15, fly)) > 0.001;
    const plain = bgA === 0 && s.shadow <= 0.001 && !soft && behind !== null && behind.width === W && behind.height === H && behind.texture.format === image.texture.format;
    if (plain) frame.copy(behind.texture, image.texture);
    else frame.pass({ texture: image.texture }, [composing(nothing(gpu))]);
    if (discs.length) frame.pass({ texture: image.texture }, discs, { clear: false, depth: z });
  }
  frame.submit();
  if (layer) gpu.releaseScratchTexture(layer);
  if (z) gpu.releaseScratchTexture(z);
  return withSpot(image, layout, m, W, H, s.opens);
}

/** The sharp picture can be clicked; a cloud of discs cannot. */
function withSpot(image: ImageValue, layout: Layout, m: Moment, W: number, H: number, opens: number | undefined): ImageValue {
  const spot = opens !== undefined && opens >= 0 ? spotOf(layout, m, W, H, opens) : null;
  return spot ? { ...image, spots: [spot] } : image;
}
