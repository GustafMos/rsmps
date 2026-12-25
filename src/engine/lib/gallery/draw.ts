/**
 * Disc Gallery, drawn: every panel is a sharp picture at rest and a field of soft discs that streams and melts when it moves.
 * One cloud of discs per grid size, shared by all panels. Render pipelines only, textureSampleLevel in the vertex stage, no
 * storage and no vertex buffers, so a live web page runs it (WebGL2).
 */
import type { ImageValue, NodeGpu } from '../../types';
import { Frame, depthBuffer, pipe, type Draw, type Tex } from '../fall/gpu';
import { cloudTextures } from '../turning-discs';
import { CAMERA, corners, unitOf, type GalleryScene, type Panel } from './layout';

/** One picture ready to draw: a texture (with its smaller copies) and its shape. */
export interface Pic {
  tex: Tex;
  aspect: number;
  /** Where its subject is, from the left and the top: a crop keeps it in view. */
  at?: readonly [number, number];
}

export interface PanelPics {
  a: Pic;
  b: Pic;
}

export interface DrawSettings {
  discSize: number;
  background: [number, number, number];
  /** A soft room round the colour: a light middle, a floor and shaded side walls. */
  room: boolean;
  backdrop: ImageValue | null;
  tile: [number, number, number];
  shadow: number;
  /** Turns once per loop, for the slow sway of loose discs. */
  angle: number;
  light: boolean;
}

const HEAD = /* wgsl */ `
struct U {
  view: vec4f,   // canvas width, height, panel middle x, y
  size: vec4f,   // panel width, height, disc columns, rows
  flow: vec4f,   // stream x, y, turn about the upright axis, quarter turns of the cloud
  more: vec4f,   // whole turn below, looseness, gathering, loop angle
  look: vec4f,   // alpha, pale, disc size, one screen pixel in canvas pixels
  uvA: vec4f, uvB: vec4f, uvT: vec4f,
  goal: vec4f, // where gathering discs go: x, y, width, height
  bg: vec4f,     // behind see-through parts, premultiplied
  air: vec4f,    // the pale of the far side, and 1 = only where the picture has dissolved
}
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var smp: sampler;
@group(0) @binding(2) var rep: sampler;

fn thr(uv: vec2f) -> f32 {
  let g = u.size.zw;
  let c = floor(clamp(uv, vec2f(0.0), vec2f(0.9999)) * g);
  let h = fract(sin(dot(c, vec2f(12.9898, 78.233))) * 43758.5453);
  let m = min(c + 0.5, g - c - 0.5) / g;
  return 0.05 + h * 0.62 + smoothstep(0.0, 0.2, min(m.x, m.y)) * 0.33;
}
`;

const DISC = HEAD + /* wgsl */ `
@group(0) @binding(3) var place: texture_2d<f32>;
@group(0) @binding(4) var chance: texture_2d<f32>;
@group(0) @binding(5) var picA: texture_2d<f32>;
@group(0) @binding(6) var picB: texture_2d<f32>;
@group(0) @binding(7) var picT: texture_2d<f32>;

struct V {
  @builtin(position) pos: vec4f,
  @location(0) p: vec2f,
  @location(1) col: vec3f,
  @location(2) shape: vec4f, // half length of the streak, radius, squash, alpha
  @location(3) mess: f32,
}

fn inside(q: vec2f) -> f32 { return select(0.0, 1.0, all(q >= vec2f(0.0)) && all(q <= vec2f(1.0))); }

/** The colour of a picture under a disc: from the copy as small as the discs are apart. */
fn sampled(t: texture_2d<f32>, fitted: vec4f, uv: vec2f, cells: f32) -> vec4f {
  let q = (uv - 0.5) * fitted.xy + 0.5 + fitted.zw;
  let lod = log2(max(1.0, f32(textureDimensions(t, 0).x) * fitted.x / cells));
  return textureSampleLevel(t, smp, q, lod) * inside(q);
}

@vertex fn vs(@builtin(vertex_index) vi: u32, @builtin(instance_index) n: u32) -> V {
  var o: V;
  let C = u.size.z; let R = u.size.w;
  let cols = u32(C);
  let k = n % cols;
  let j = n / cols;
  let at = vec2i(i32(k), i32(j));
  let pl = textureLoad(place, at, 0);
  let r = textureLoad(chance, at, 0);
  let column = floor(pl.r * 255.0 + 0.5) * 256.0 + floor(pl.g * 255.0 + 0.5);
  let shift = (f32(j & 1u) * 0.5 - 0.25) * 0.6;
  let jit = vec2f(pl.b, pl.a) - 0.5;
  let home = vec3f((column + 0.5 + shift + jit.x * 0.2) / C - 0.5, 0.5 - (f32(j) + 0.5 + jit.y * 0.22) / R, (f32(k) + 0.5 + shift + jit.y * 0.2) / C - 0.5);
  let px = u.look.w;
  let m = u.more.y;
  let t = u.more.w;
  var p = home;
  p += vec3f(sin(t + r.y * 6.28 + home.y * 9.0), sin(t + r.x * 6.28 + home.x * 7.0), cos(2.0 * t + r.z * 6.28 + home.y * 8.0)) * (0.012 + 0.04 * r.w * r.w) * m;
  let theta = u.flow.w;
  let q = theta / 1.5707963 + (r.x - 0.5) * 0.95 * m;
  let face = clamp(floor(q + 0.5), u.more.x, u.more.x + 1.0);
  let m4 = face - floor(face / 4.0) * 4.0;
  var across = p.x;
  if (m4 > 2.5) { across = p.z; } else if (m4 > 1.5) { across = -p.x; } else if (m4 > 0.5) { across = -p.z; }
  let uv = vec2f(across + 0.5, 0.5 - p.y);
  let isA = face < u.more.x + 0.5;
  let ca = sampled(picA, u.uvA, uv, C);
  let cb = sampled(picB, u.uvB, uv, C);
  var c = select(cb, ca, isA);
  // air in this picture: while loose, some discs borrow the other one instead
  if (c.a < 0.2 && m > 0.12 && r.w < m * 1.3) { c = select(ca, cb, isA); }
  c += u.bg * (1.0 - c.a);
  let edge = abs(fract(q) - 0.5) * 2.0;
  let flip = mix(1.0, 0.15 + 0.85 * smoothstep(0.0, 0.55, edge), smoothstep(0.0, 0.3, m));
  let cs = cos(theta); let sn = sin(theta);
  let X = p.x * cs - p.z * sn;
  let D = p.x * sn + p.z * cs;
  let zs = smoothstep(0.0, 0.25, m);
  var l = vec3f(X * u.size.x, -p.y * u.size.y, D * u.size.x * zs * 0.8);
  let near = max(0.35, 1.0 - D * m * 0.35);
  l = vec3f(l.x / near, l.y / near, l.z);
  let cr = cos(u.flow.z); let sr = sin(u.flow.z);
  let w = vec3f(l.x * cr + l.z * sr, l.y, -l.x * sr + l.z * cr);
  let cam = ${CAMERA}.0 * px;
  let f = cam / max(500.0 * px, cam - w.z);
  var s = u.view.zw + w.xy * f;
  let cell = sqrt(u.size.x / C * u.size.y / R);
  var size = 1.8 * cell * mix(1.0, 0.72 + 0.45 * r.w + 2.6 * pow(r.z, 12.0), m) * f * u.look.z;
  var col = c.rgb / max(c.a, 0.001);
  var show = smoothstep(0.15, 0.6, c.a);
  if (u.air.w > 0.5 && m * 1.12 < thr(uv)) { show = 0.0; }
  let G = u.more.z;
  if (G > 0.0) {
    let tt = clamp((G - r.x * 0.36) / 0.64, 0.0, 1.0);
    let back = tt - 1.0;
    let e = 1.0 + 2.2 * back * back * back + 1.2 * back * back;
    let uvT = vec2f(home.x + 0.5, 0.5 - home.y);
    let to = u.goal.xy + uvT * u.goal.zw;
    let d = to - s;
    s = s + d * e + vec2f(-d.y, d.x) * sin(3.14159 * tt) * (r.y - 0.5) * 0.5;
    let ct = sampled(picT, u.uvT, uvT, C);
    let mt = smoothstep(0.2, 0.7, tt);
    col = mix(col, ct.rgb / max(ct.a, 0.001), mt);
    show = mix(show, smoothstep(0.15, 0.6, ct.a), mt);
    let cellT = sqrt(u.goal.z / C * u.goal.w / R);
    size = mix(size, 1.8 * cellT * u.look.z, tt) * (1.0 + 0.5 * sin(3.14159 * tt) * r.w);
  }
  size *= show;
  col = mix(col, col * mix(1.0, 1.0 - 0.16 * (1.0 - smoothstep(-0.1, 0.4, D)), m), m);
  col = clamp(mix(vec3f(dot(col, vec3f(0.3, 0.6, 0.1))), col, 1.0 + 0.4 * m), vec3f(0.0), vec3f(1.0));
  col = mix(col, u.air.rgb, u.look.y);
  let len = length(u.flow.xy);
  var half = size * 0.5;
  var hl = 0.0;
  let ang = r.y * 6.283 + sin(t + r.z * 6.283) * (r.z - 0.5) * 6.0 * m;
  var dir = vec2f(cos(ang), sin(ang));
  var sq = mix(1.0, 0.3 + 0.7 * abs(cos(t * (1.0 + floor(r.w * 2.0)) + r.x * 6.283)), m) * flip;
  if (len > px) {
    let sd = u.flow.xy / len;
    s += sd * (r.w - 0.5) * len * 1.7 + vec2f(-sd.y, sd.x) * (r.z - 0.5) * cell * 4.0 * min(1.0, len / (120.0 * px));
    let k2 = clamp(len / (30.0 * px), 0.0, 1.0);
    hl = len * (0.08 + 0.3 * r.y) * show;
    half *= mix(1.0, 0.62, k2);
    dir = normalize(mix(dir, sd, k2) + vec2f(0.0001));
    sq = mix(sq, 1.0, k2);
  }
  let side = vec2f(-dir.y, dir.x);
  let corner = vec2f(f32(vi & 1u) * 2.0 - 1.0, f32(vi >> 1u) * 2.0 - 1.0);
  let reach = vec2f(hl + half + 1.0, half + 1.0);
  o.p = corner * reach;
  let at2 = s + dir * o.p.x + side * o.p.y;
  o.col = col;
  o.mess = m;
  let dim = select(1.0, clamp((half * 2.0 + 3.0 * px) / (half * 2.0 + hl * 0.5), 0.45, 1.0), len > px);
  o.shape = vec4f(hl, max(half, 0.5), sq, dim * u.look.x);
  o.pos = vec4f(at2.x / u.view.x * 2.0 - 1.0, 1.0 - at2.y / u.view.y * 2.0, 0.5 - clamp(w.z / (8000.0 * px), -0.45, 0.45), 1.0);
  if (size < 0.4) { o.pos = vec4f(9.0, 9.0, 0.5, 1.0); }
  return o;
}

@fragment fn fs(v: V) -> @location(0) vec4f {
  let hl = v.shape.x; let R = v.shape.y;
  let p = vec2f(max(abs(v.p.x) - hl, 0.0), v.p.y / max(v.shape.z, 0.1)) / R;
  let d = length(p);
  let aa = min(0.75 / R, 1.0);
  let al = (1.0 - smoothstep(1.0 - aa, 1.0 + aa * 0.5, d)) * v.shape.w;
  if (al < 0.06) { discard; }
  let px = u.look.w;
  let big = smoothstep(1.1 * px, 3.5 * px, R) * (0.2 + 0.8 * v.mess);
  let n = v.p / R;
  let still = 1.0 - step(0.5, hl);
  let light = 1.0 + (-n.x * 0.06 - n.y * 0.1) * big * still;
  let rim = 1.0 - smoothstep(0.5, 1.0, d) * 0.3 * big;
  let h = p - vec2f(-0.33, -0.42);
  let spec = exp(-dot(h, h) * 11.0) * 0.24 * big * still;
  return vec4f((v.col * light * rim + spec) * al, al);
}
`;

const QUAD = HEAD + /* wgsl */ `
@group(0) @binding(3) var pic: texture_2d<f32>;

struct V { @builtin(position) pos: vec4f, @location(0) uv: vec2f }

@vertex fn vs(@builtin(vertex_index) vi: u32) -> V {
  var o: V;
  let c = vec2f(f32(vi & 1u), f32(vi >> 1u));
  let l = (c - 0.5) * u.size.xy;
  let x = l.x * cos(u.flow.z);
  let z = -l.x * sin(u.flow.z);
  let cam = ${CAMERA}.0 * u.look.w;
  let f = cam / max(500.0 * u.look.w, cam - z);
  let w = 1.0 / f;
  let s = u.view.zw + vec2f(x, l.y) * f;
  o.uv = c;
  o.pos = vec4f((s.x / u.view.x * 2.0 - 1.0) * w, (1.0 - s.y / u.view.y * 2.0) * w, 0.5 * w, w);
  return o;
}

@fragment fn fs(v: V) -> @location(0) vec4f {
  let q = (v.uv - 0.5) * u.uvA.xy + 0.5 + u.uvA.zw;
  let t = textureSample(pic, smp, q);
  var c = select(vec4f(0.0), t, all(q >= vec2f(0.0)) && all(q <= vec2f(1.0)));
  c += u.bg * (1.0 - c.a);
  c = vec4f(mix(c.rgb, u.air.rgb * c.a, u.look.y), c.a);
  // while loose the picture dissolves in patches, and the discs stand there
  let m = u.more.y;
  let kept = select(1.0, 0.0, m > 0.001 && m * 1.12 >= thr(v.uv));
  return c * u.look.x * kept;
}
`;

const SOFT = /* wgsl */ `
struct U { view: vec4f, box: vec4f, more: vec4f } // canvas size; middle and half size; blur, alpha, oval
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var smp: sampler;
@group(0) @binding(2) var rep: sampler;
struct V { @builtin(position) pos: vec4f, @location(0) p: vec2f }
@vertex fn vs(@builtin(vertex_index) vi: u32) -> V {
  var o: V;
  let c = vec2f(f32(vi & 1u) * 2.0 - 1.0, f32(vi >> 1u) * 2.0 - 1.0);
  o.p = c * (u.box.zw + u.more.x);
  let s = u.box.xy + o.p;
  o.pos = vec4f(s.x / u.view.x * 2.0 - 1.0, 1.0 - s.y / u.view.y * 2.0, 0.5, 1.0);
  return o;
}
@fragment fn fs(v: V) -> @location(0) vec4f {
  let d = abs(v.p) - u.box.zw;
  let box = 1.0 - smoothstep(-u.more.x, u.more.x, length(max(d, vec2f(0.0))) + min(max(d.x, d.y), 0.0));
  let oval = 1.0 - smoothstep(0.2, 1.0, length(v.p / (u.box.zw + u.more.x)));
  let a = select(box, oval, u.more.z > 0.5) * u.more.y;
  return vec4f(vec3f(0.16, 0.12, 0.08) * a, a);
}
`;

const BACK = /* wgsl */ `
struct U { view: vec4f, color: vec4f, more: vec4f } // canvas size; colour; room, has picture, picture shape
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var smp: sampler;
@group(0) @binding(2) var rep: sampler;
@group(0) @binding(3) var pic: texture_2d<f32>;
@vertex fn vs(@builtin(vertex_index) vi: u32) -> @builtin(position) vec4f {
  let p = vec2f(f32((vi << 1u) & 2u), f32(vi & 2u));
  return vec4f(p * 2.0 - 1.0, 0.0, 1.0);
}
@fragment fn fs(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let uv = pos.xy / u.view.xy;
  var c = u.color.rgb;
  if (u.more.x > 0.5) {
    let y = uv.y;
    var k = mix(0.977, 1.028, clamp(y / 0.62, 0.0, 1.0));
    k = mix(k, 0.925, clamp((y - 0.62) / 0.11, 0.0, 1.0));
    k = mix(k, 0.99, clamp((y - 0.73) / 0.13, 0.0, 1.0));
    k = mix(k, 1.02, clamp((y - 0.86) / 0.14, 0.0, 1.0));
    c = c * k;
    // the lamp of the room
    let glow = 1.0 - clamp(length((uv - vec2f(0.5, 0.38)) / vec2f(0.6, 0.42)), 0.0, 1.0);
    c = mix(c, u.color.rgb + (1.0 - u.color.rgb) * 0.56, glow);
    // the side walls
    let x = min(uv.x, 1.0 - uv.x) / 0.31;
    if (x < 1.0 && uv.y < 0.88 - 0.15 * x) { c = mix(c, vec3f(0.275, 0.235, 0.19), mix(0.13, 0.035, x)); }
  }
  var out = vec4f(clamp(c, vec3f(0.0), vec3f(1.0)), 1.0);
  if (u.more.y > 0.5) {
    let asp = u.view.x / u.view.y;
    var q = uv - 0.5;
    if (u.more.z > asp) { q.x *= asp / u.more.z; } else { q.y *= u.more.z / asp; }
    let t = textureSampleLevel(pic, smp, q + 0.5, 0.0);
    out = t + out * (1.0 - t.a);
  }
  return out;
}
`;

const GRIDS = [14, 18, 24, 30, 36, 44, 52, 64, 76, 90, 108, 128, 152, 180];

/** Disc columns and rows of a panel: about one disc every few screen pixels, from a few fixed sizes. Pure. */
export function gridOf(w: number, h: number, cell: number, density: number): [number, number] {
  const want = (w / cell) * density;
  let i = 0;
  while (i < GRIDS.length - 1 && GRIDS[i] < want) i++;
  const cols = GRIDS[i];
  return [cols, Math.max(8, Math.min(512, Math.round((cols * h) / w / 2) * 2))];
}

/** How a picture lies in a panel: contained, or covering it (cropped, `at` as near the middle as the picture allows). Pure. */
export function uvFit(pictureAspect: number, panelAspect: number, cover: boolean, at: readonly [number, number] = [0.5, 0.5]): [number, number, number, number] {
  let sx = 1;
  let sy = 1;
  if (pictureAspect > panelAspect) {
    if (cover) sx = panelAspect / pictureAspect;
    else sy = pictureAspect / panelAspect;
  } else if (cover) sy = pictureAspect / panelAspect;
  else sx = panelAspect / pictureAspect;
  if (!cover) return [sx, sy, 0, 0];
  const slide = (v: number, s: number) => Math.min((1 - s) / 2, Math.max((s - 1) / 2, v - 0.5));
  return [sx, sy, slide(at[0], sx), slide(at[1], sy)];
}

/** How much of the real picture stands over the discs: all of it at rest, none when streaming. Pure. */
export function solidOf(p: Pick<Panel, 'mess' | 'turn' | 'stream' | 'g'>, unit: number): number {
  if (p.g > 0) return 0;
  const len = Math.hypot(p.stream[0], p.stream[1]) / unit;
  const fade = (a: number, b: number, x: number) => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return 1 - t * t * (3 - 2 * t);
  };
  return fade(2, 30, len) * fade(0.75, 0.95, looseness(p));
}

/** How loose the discs are: what the movement asks, or the turn between two pictures. Pure. */
export function looseness(p: Pick<Panel, 'mess' | 'turn'>): number {
  const frac = Math.abs(p.turn - Math.round(p.turn));
  const t = Math.min(1, Math.max(0, (frac - 0.006) / 0.2));
  return Math.max(p.mess, t * t * (3 - 2 * t));
}

function onScreen(p: Panel, m: number, W: number, H: number): boolean {
  if (p.alpha <= 0.004) return false;
  if (p.g > 0) return true;
  const mx = p.w / 2 + p.w * m + Math.abs(p.stream[0]);
  const my = p.h / 2 + p.h * m + Math.abs(p.stream[1]);
  return p.x + mx > 0 && p.x - mx < W && p.y + my > 0 && p.y - my < H;
}

/** The panels that can be seen, in drawing order. */
export function visible(scene: GalleryScene, W: number, H: number): Panel[] {
  return scene.panels.filter((p) => onScreen(p, looseness(p), W, H));
}

/** The clickable things: every panel that stands clearly in the picture, later ones on top. Pure. */
export function spotsOf(scene: GalleryScene, W: number, H: number): { item: number; quad: number[] }[] {
  const u = unitOf(W, H);
  const out = visible(scene, W, H)
    .filter((p) => p.alpha > 0.5 && p.g <= 0)
    .map((p) => ({ item: p.item, quad: corners(p, u).map((v, i) => v / (i % 2 ? H : W)) }));
  const hero = scene.hero;
  if (hero && hero.alpha > 0.5) out.push({ item: hero.item, quad: [hero.x, hero.y, hero.x + hero.w, hero.y, hero.x + hero.w, hero.y + hero.h, hero.x, hero.y + hero.h].map((v, i) => v / (i % 2 ? H : W)) });
  return out;
}

/** Draw the gallery. `pics` answers the two pictures of a panel (null: not here yet, the panel is left out). */
export function drawGallery(
  gpu: NodeGpu,
  size: { width: number; height: number; unit: number },
  scene: GalleryScene,
  pics: (p: Panel) => PanelPics | null,
  hero: Pic | null,
  target: (p: Panel) => Pic | null,
  s: DrawSettings,
): ImageValue {
  const { width: W, height: H } = size;
  const px = unitOf(W, H);
  const tall = W < H * 0.85;
  const image = gpu.alloc(W, H, size.unit);
  const format = image.texture.format;
  const frame = new Frame(gpu);
  const target0 = { texture: image.texture };
  const quad = pipe(gpu, { key: 'gallery quad', code: QUAD, vs: 'vs', fs: 'fs', format, textures: 1, blend: true, topology: 'triangle-strip' });
  const soft = pipe(gpu, { key: 'gallery soft', code: SOFT, vs: 'vs', fs: 'fs', format, textures: 0, blend: true, topology: 'triangle-strip' });
  const back = pipe(gpu, { key: 'gallery back', code: BACK, vs: 'vs', fs: 'fs', format, textures: 1 });
  const flat = pipe(gpu, { key: 'gallery discs', code: DISC, vs: 'vs', fs: 'fs', format, textures: 5, blend: true, topology: 'triangle-strip' });
  const deep = pipe(gpu, { key: 'gallery deep discs', code: DISC, vs: 'vs', fs: 'fs', format, textures: 5, blend: true, topology: 'triangle-strip', depth: { write: true } });

  let draws: Draw[] = [];
  let cleared = false;
  const flush = (depth: Tex | null = null): void => {
    if (!draws.length && cleared) return;
    frame.pass(target0, draws, { clear: !cleared, depth });
    cleared = true;
    draws = [];
  };
  const bd = s.backdrop;
  const nothing = cloudTextures(gpu, 2, 2).place;
  draws.push({ pipe: back, uniforms: new Float32Array([W, H, 0, 0, ...s.background, 1, s.room ? 1 : 0, bd ? 1 : 0, bd ? bd.width / bd.height : 1, 0]), textures: [bd?.texture ?? nothing], verts: 3 });

  const shade = (box: [number, number, number, number], blur: number, alpha: number, oval: boolean): void => {
    if (alpha > 0.004) draws.push({ pipe: soft, uniforms: new Float32Array([W, H, 0, 0, ...box, blur, alpha, oval ? 1 : 0, 0]), textures: [], verts: 4 });
  };

  const seen = visible(scene, W, H);
  for (const p of seen) if (p.shadow) shade(p.shadow.slice(0, 4) as [number, number, number, number], 2 * px, p.shadow[4] * p.alpha * s.shadow, true);

  const cell = (tall ? 4.3 : 5.4) * px * (s.light ? 1.25 : 1);
  for (const p of seen) {
    const got = pics(p);
    if (!got) continue;
    const m = looseness(p);
    const [C, R] = gridOf(p.w, p.h, cell, p.density);
    const goal = p.g > 0 ? target(p) : null;
    const theta = (p.turn * Math.PI) / 2;
    const k0 = Math.floor(p.turn + 1e-4);
    const behind = p.back !== null && Math.cos(p.ry) < 0;
    const a = got.a;
    const b = got.b;
    const aspect = p.w / p.h;
    const uvA = uvFit(a.aspect, aspect, p.cover, a.at);
    const uvB = uvFit(b.aspect, aspect, p.cover, b.at);
    const t = p.g > 0 ? scene.gather : null;
    const uniforms = (alpha: number, only: boolean, uv: number[]) =>
      new Float32Array([
        W, H, p.x, p.y,
        p.w, p.h, C, R,
        p.stream[0], p.stream[1], behind ? p.ry - Math.PI : p.ry, theta,
        k0, m, p.g, s.angle,
        alpha, p.pale, s.discSize, px,
        ...uv, ...uvB,
        ...(t && goal ? uvFit(goal.aspect, t.w / t.h, false) : [1, 1, 0, 0]),
        ...(t ? [t.x, t.y, t.w, t.h] : [0, 0, 0, 0]),
        ...(p.cover ? [...s.tile, 1] : [0, 0, 0, 0]),
        0.83, 0.81, 0.77, only ? 1 : 0,
      ]);
    if (p.lift > 0.01) shade([p.x, p.y + 18 * p.lift * px, p.w / 2 - 4 * px, p.h / 2 - 4 * px], 34 * px, 0.42 * p.lift * p.alpha, false);
    const solid = solidOf(p, px);
    const front = p.turn - k0 > 0.5 ? b : a;
    const picture = (): Draw => ({ pipe: quad, uniforms: uniforms(p.alpha * solid * solid * (3 - 2 * solid), false, uvFit(front.aspect, aspect, p.cover, front.at)), textures: [front.tex], verts: 4 });
    const discs = (only: boolean): void => {
      const cloud = cloudTextures(gpu, C, R);
      const need = m > 0.15 && p.g <= 0;
      const d: Draw = { pipe: need ? deep : flat, uniforms: uniforms(p.alpha, only, uvA), textures: [cloud.place, cloud.chance, a.tex, b.tex, goal?.tex ?? a.tex], verts: 4, instances: C * R };
      if (!need) {
        draws.push(d);
        return;
      }
      // loose discs hide each other: a pass of their own with a fresh depth
      flush();
      const z = depthBuffer(gpu, W, H);
      draws = [d];
      flush(z);
      gpu.releaseScratchTexture(z);
    };
    if (solid >= 0.999) {
      draws.push(picture());
      if (m > 0.001) discs(true);
    } else {
      discs(false);
      if (solid > 0.004) draws.push(picture());
    }
  }
  const h = scene.hero;
  if (h && hero && h.alpha > 0.004) {
    draws.push({
      pipe: quad,
      uniforms: new Float32Array([W, H, h.x + h.w / 2, h.y + h.h / 2, h.w, h.h, 8, 8, 0, 0, 0, 0, 0, 0, 0, 0, h.alpha, 0, 1, px, ...uvFit(hero.aspect, h.w / h.h, false), 1, 1, 0, 0, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]),
      textures: [hero.tex],
      verts: 4,
    });
  }
  flush();
  frame.submit();
  return image;
}

