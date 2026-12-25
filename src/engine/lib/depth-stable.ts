/**
 * A live depth picture made fit to drive things: black holes filled, flicker calmed, and how everything moves. A depth model's picture (noisy,
 * updated less often than the frames) and a depth camera's picture (white = near, black where it saw nothing) both work. GPU only: fragment
 * passes into kept textures, no readback. Used by Depth Stabilizer and Depth Fire & Smoke.
 *
 * `stableRun(gpu, key).advance(input)` gives three textures that the run owns. They are written over by the next `advance` of the same run, so
 * use them (or copy them) in the same render.
 *
 *  - `depth`  rgba16float at `grid`: r = stable depth (1 = near), g = valid (0 where a hole could not be filled), b = the mask (1 without
 *             one), a = the raw depth of this frame.
 *  - `motion` rgba16float at a quarter of `grid`: x, y = lateral speed in picture HEIGHTS per second (x right, y DOWN), z = depth units per
 *             second (+ = nearer), w = confidence 0..1. Sample it with uv.
 *  - `normals` rgba16float at `grid` (only with `normals: true`): rgb = n * 0.5 + 0.5 (x right, y up, z toward the viewer, the convention of
 *             Facing Mask), alpha = valid, premultiplied.
 *
 * Time: playing on (the next frame, or up to `MAX_SKIP` frames on) keeps the history; any other frame starts from this frame alone, so an
 * export or a scrub gives the same bytes every time. The loop's seam counts as playing on only when `loopFrames` is given (playing, or a live input). A `still` input is worked out once. The same frame again gives the kept result (a live
 * input takes another step, its picture may be a new one). Whether the depth changed since the last step is found on the graphics card: when it
 * did not (a model slower than the frames), the motion decays gently instead of dropping to nothing.
 */
import { flowFromLuma } from './optical-flow';
import type { ImageValue, NodeGpu } from '../types';

/** A texture, or anything carrying one (an image or a mask). */
export type StableSource = GPUTexture | { texture: GPUTexture };

export interface StableInput {
  /** The depth picture, read from its red channel, white = near (see `nearBlack`). */
  depth: StableSource;
  /** Optional mask, carried into `depth.b`. */
  mask?: StableSource | null;
  /** Working size. */
  grid: { width: number; height: number };
  /** Width / height of the picture. */
  aspect: number;
  /** The depth range in use (1 = nearest): sets how big a change counts as more than noise. */
  near: number;
  far: number;
  /** 0..0.95: share of the last result kept, per 1/30 s, where the depth has hardly changed. */
  steady: number;
  fillHoles: boolean;
  /** Project frame, and seconds per frame. */
  frame: number;
  dt: number;
  live: boolean;
  still: boolean;
  /** Names what feeds the input. With `still` it has to name the content too: a changed `sig` is what makes it work again. */
  sig: string;
  /** 0..1: calms speckle between neighbours. Default 0.3. */
  smooth?: number;
  /** The camera shows near as black. */
  nearBlack?: boolean;
  /** Frames of the loop (0 = no loop): playing over the seam keeps the history. */
  loopFrames?: number;
  /** Which kind of run this is (preview, export): another one starts the history over. */
  pass?: string;
  /** Also make the normals picture. */
  normals?: boolean;
  /** Depth of the whole range in picture heights, for the normals. Default 0.6. */
  relief?: number;
}

export interface StableOutput {
  depth: GPUTexture;
  motion: GPUTexture;
  normals?: GPUTexture;
}

/** Below this a pixel of the incoming picture is a hole (a depth camera saw nothing there). */
export const HOLE = 0.004;
/** Frames that may be skipped while playing before the history is dropped. */
export const MAX_SKIP = 6;
const MAX_RUNS = 6;
/** The fastest lateral motion, picture heights per second. */
const MAX_SPEED = 4;
/** Seconds in which unchanged depth halves the motion. */
const MOTION_HALF = 0.2;

/* ---------------------------------------------------------------- passes */

const PREP = /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let dim = vec2i(textureDimensions(src));
  let p = uv * vec2f(dim) - 0.5;
  let i0 = vec2i(floor(p));
  let f = p - floor(p);
  var sum = 0.0;
  var w = 0.0;
  var raw = 0.0;
  for (var j = 0; j < 2; j++) {
    for (var i = 0; i < 2; i++) {
      let v = textureLoad(src, clamp(i0 + vec2i(i, j), vec2i(0), dim - 1), 0).r;
      let k = select(1.0 - f.x, f.x, i == 1) * select(1.0 - f.y, f.y, j == 1);
      if (v >= ${HOLE}) {
        let d = select(v, 1.0 - v, u.nearBlack > 0.5);
        sum += d * k;
        w += k;
        raw += d * k;
      }
    }
  }
  if (w < 0.5) { return vec4f(0.0, 0.0, 0.0, raw); }
  return vec4f(sum / w, 1.0, 0.0, sum / w);
}`;

/** A hole with measured depth on two opposite sides takes the farthest of the measured depths round it. Never outside a convex shape. */
const FILL = /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let q = vec2i(px);
  let c = textureLoad(src, q, 0);
  if (c.g > 0.5) { return c; }
  let dim = vec2i(textureDimensions(src));
  var dirs = array<vec2i, 8>(vec2i(1, 0), vec2i(-1, 0), vec2i(0, 1), vec2i(0, -1), vec2i(1, 1), vec2i(-1, -1), vec2i(1, -1), vec2i(-1, 1));
  var steps = array<i32, 8>(1, 2, 3, 4, 6, 8, 12, 16);
  var far = 2.0;
  var seen = 0u;
  for (var d = 0; d < 8; d++) {
    for (var s = 0; s < 8; s++) {
      let at = q + dirs[d] * steps[s];
      if (any(at < vec2i(0)) || any(at >= dim)) { break; }
      let v = textureLoad(src, at, 0);
      if (v.g > 0.5) {
        far = min(far, v.r);
        seen |= 1u << u32(d);
        break;
      }
    }
  }
  if ((seen & (seen >> 1u) & 0x55u) == 0u) { return c; }
  return vec4f(far, 1.0, c.b, c.a);
}`;

/** Quarter size: b = the average depth (holes count as far). */
const SHRINK = /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let dim = vec2i(textureDimensions(src));
  let s = vec2f(dim) / u.size;
  var sum = 0.0;
  for (var j = 0; j < 4; j++) {
    for (var i = 0; i < 4; i++) {
      let at = vec2i((floor(px) + (vec2f(f32(i), f32(j)) + 0.5) / 4.0) * s);
      let v = textureLoad(src, clamp(at, vec2i(0), dim - 1), 0);
      sum += select(0.0, v.r, v.g > 0.5);
    }
  }
  return vec4f(0.0, 0.0, sum / 16.0, 1.0);
}`;

/** b = a little blur (the solver wants slopes, not steps), r = the nearest depth around: which thing an outline belongs to. */
const SOFTEN = /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let q = vec2i(px);
  let dim = vec2i(textureDimensions(src));
  var sum = 0.0;
  var top = 0.0;
  for (var j = -1; j <= 1; j++) {
    for (var i = -1; i <= 1; i++) {
      let v = textureLoad(src, clamp(q + vec2i(i, j), vec2i(0), dim - 1), 0).b;
      sum += v * f32((2 - abs(i)) * (2 - abs(j)));
      top = max(top, v);
    }
  }
  return vec4f(top, 0.0, sum / 16.0, 1.0);
}`;

const DIFF = /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  return vec4f(abs(textureLoad(now, vec2i(px), 0).b - textureLoad(was, vec2i(px), 0).b), 0.0, 0.0, 1.0);
}`;

const MOST = /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let q = vec2i(px) * 8;
  let dim = vec2i(textureDimensions(src));
  var top = 0.0;
  for (var j = 0; j < 8; j++) {
    for (var i = 0; i < 8; i++) {
      let at = q + vec2i(i, j);
      if (all(at < dim)) { top = max(top, textureLoad(src, at, 0).r); }
    }
  }
  return vec4f(top, 0.0, 0.0, 1.0);
}`;

/** 1x1: r = seconds since the depth last changed, g = it changed this step, b = the seconds that change took. */
const STATE = /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let was = textureLoad(before, vec2i(0), 0).r;
  let elapsed = min(was + u.dt, 1.0);
  let changed = textureLoad(most, vec2i(0), 0).r > 0.003;
  return vec4f(select(elapsed, 0.0, changed), select(0.0, 1.0, changed), elapsed, 1.0);
}`;

/**
 * The equations of the motion at one point, about the first guess of the pyramid solver: A = (xx, xy, yy) of the slope and the change of depth,
 * B = the right side. Summed over a neighbourhood (GATHER) they also say which way a straight outline really moves.
 */
const EQUATIONS = (which: 'a' | 'b') => /* wgsl */ `
fn tap(t: texture_2d<f32>, q: vec2f) -> f32 { return textureSampleLevel(t, smp, q / u.size, 0.0).b; }
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let v0 = textureSampleLevel(guess, smp, uv, 0.0).rg * u.size;
  let p = px - v0;
  let g = 0.25 * vec2f(
    tap(prev, p + vec2f(1.0, 0.0)) - tap(prev, p - vec2f(1.0, 0.0)) + tap(cur, px + vec2f(1.0, 0.0)) - tap(cur, px - vec2f(1.0, 0.0)),
    tap(prev, p + vec2f(0.0, 1.0)) - tap(prev, p - vec2f(0.0, 1.0)) + tap(cur, px + vec2f(0.0, 1.0)) - tap(cur, px - vec2f(0.0, 1.0)));
  let raw = tap(cur, px) - tap(prev, p);
  let r = sign(raw) * max(abs(raw) - 0.004, 0.0);
  // nearer or farther is measured against the last depth as it came: the steadied one lags behind a slow change
  // along the motion, or in place where that explains it better (the first guess is loose on flat ground)
  let along = tap(cur, px) - tap(raw_prev, p);
  let there = tap(cur, px) - tap(raw_prev, px);
  let came = select(along, there, abs(there) < abs(along));
  let z = sign(came) * max(abs(came) - 0.004, 0.0);
  ${
    which === 'a'
      ? // a big difference is something uncovered, not something coming nearer
        'return vec4f(g.x * g.x, g.x * g.y, g.y * g.y, select(z, 0.0, abs(came) > 0.15));'
      : 'return vec4f(g * (dot(g, v0) - r), 0.0, 1.0);'
  }
}`;

/** Sum over 3 x 3 taps \`gap\` apart, only over points about as near (r of \`guide\`), so one thing's motion does not spill onto another. */
const GATHER = /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let q = vec2i(px);
  let dim = vec2i(textureDimensions(src));
  let c = textureLoad(guide, q, 0).r;
  var sum = vec4f(0.0);
  var w = 0.0;
  for (var j = -1; j <= 1; j++) {
    for (var i = -1; i <= 1; i++) {
      let at = clamp(q + vec2i(i, j) * i32(u.gap), vec2i(0), dim - 1);
      let d = (textureLoad(guide, at, 0).r - c) / 0.15;
      let k = exp(-d * d) * f32((2 - abs(i)) * (2 - abs(j)));
      sum += textureLoad(src, at, 0) * k;
      w += k;
    }
  }
  return sum / w;
}`;

const SOLVE = /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let q = vec2i(px);
  let a = textureLoad(ma, q, 0);
  let b = textureLoad(mb, q, 0).xy;
  let state = textureLoad(st, vec2i(0), 0);
  let was = textureLoad(before, q, 0);
  if (state.g < 0.5) { return was * pow(0.5, u.dt / ${MOTION_HALF}); }
  let trace = a.x + a.z;
  let l = 0.03 * trace + 0.00001;
  let det = (a.x + l) * (a.z + l) - a.y * a.y;
  let sure = smoothstep(0.00004, 0.0005, trace);
  var v = vec2f((a.z + l) * b.x - a.y * b.y, (a.x + l) * b.y - a.y * b.x) / det;
  v = v * sure / (u.size.y * state.b);
  v *= min(1.0, ${MAX_SPEED.toFixed(1)} / max(length(v), 0.00001));
  let z = clamp(a.w / state.b, -4.0, 4.0);
  let now = vec4f(v, z, max(sure, smoothstep(0.02, 0.1, abs(z))));
  return mix(was, now, select(1.0, 0.7, was.w > 0.01));
}`;

/** Calms flicker: the last result, moved along the motion, stays where the new depth differs no more than noise does. */
const BLEND = (hasMask: boolean) => /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let q = vec2i(px);
  let dim = vec2i(u.size);
  let c = textureLoad(src, q, 0);
  let kept_mask = ${hasMask ? 'textureSampleLevel(onlyHere, smp, uv, 0.0).r' : '1.0'};
  if (c.g < 0.5) { return vec4f(c.r, 0.0, kept_mask, c.a); }
  var d = c.r;
  if (u.speckle > 0.0) {
    var sum = 0.0;
    var w = 0.0;
    for (var j = -1; j <= 1; j++) {
      for (var i = -1; i <= 1; i++) {
        let v = textureLoad(src, clamp(q + vec2i(i, j), vec2i(0), dim - 1), 0);
        let e = (v.r - c.r) / 0.06;
        let k = exp(-e * e) * v.g;
        sum += v.r * k;
        w += k;
      }
    }
    d = mix(d, sum / w, u.speckle);
  }
  if (u.keep > 0.0) {
    let state = textureLoad(st, vec2i(0), 0);
    let mv = textureSampleLevel(motion, smp, uv, 0.0);
    let from_ = uv - state.g * state.b * mv.xy / vec2f(u.aspect, 1.0);
    var was = textureSampleLevel(before, smp, from_, 0.0);
    var diff = abs(was.r - d);
    // the motion is a guess: where staying put explains the picture better, stay put
    let still_ = textureLoad(before, q, 0);
    if (abs(still_.r - d) < diff) { was = still_; diff = abs(still_.r - d); }
    if (was.g > 0.99) { d = mix(d, was.r, u.keep * (1.0 - smoothstep(u.noise, u.noise * 1.7, diff))); }
  }
  return vec4f(d, 1.0, kept_mask, c.a);
}`;

const NORMALS = /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let q = vec2i(px);
  let dim = vec2i(u.size);
  let c = textureLoad(src, q, 0);
  if (c.g < 0.5) { return vec4f(0.0); }
  var s = array<f32, 4>(0.0, 0.0, 0.0, 0.0);
  var on = array<f32, 4>(0.0, 0.0, 0.0, 0.0);
  var dirs = array<vec2i, 4>(vec2i(2, 0), vec2i(-2, 0), vec2i(0, 2), vec2i(0, -2));
  for (var i = 0; i < 4; i++) {
    let v = textureLoad(src, clamp(q + dirs[i], vec2i(0), dim - 1), 0);
    // across an outline the slope is that of one side only
    if (v.g > 0.5 && abs(v.r - c.r) < 0.08) { s[i] = v.r - c.r; on[i] = 1.0; }
  }
  let per = u.size.y * u.relief / 2.0;
  let dx = (s[0] - s[1]) / max(on[0] + on[1], 1.0) * per;
  let dy = (s[2] - s[3]) / max(on[2] + on[3], 1.0) * per;
  let n = normalize(vec3f(-dx, dy, 1.0));
  return vec4f(n * 0.5 + 0.5, 1.0);
}`;

/* ------------------------------------------------------------------ run */

const texOf = (s: StableSource): GPUTexture => ('texture' in s ? s.texture : s);
const image = (texture: GPUTexture): ImageValue => ({ kind: 'image', texture, width: texture.width, height: texture.height, unit: 1 });

export class StableRun {
  private readonly kept = new Map<string, GPUTexture>();
  private frame = 0;
  private built = '';
  private key = '';
  /** The relief the kept normals were made with; '' when they are of an older depth. */
  private normalsFor = '';
  private gone = false;
  /** Steps since the history last started over, and how often anything was worked out (tests). */
  stepped = 0;
  made = 0;
  lastUse = 0;

  constructor(private readonly gpu: NodeGpu) {}

  private own(slot: string, width: number, height: number): GPUTexture {
    let t = this.kept.get(slot);
    if (t && (t.width !== width || t.height !== height)) {
      this.gpu.destroyTexture(t);
      t = undefined;
    }
    if (!t) {
      t = this.gpu.createTexture({ label: `depth stable ${slot}`, size: [width, height], format: 'rgba16float', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.COPY_SRC }, 'depth-stable');
      this.kept.set(slot, t);
    }
    return t;
  }

  private run(label: string, size: { width: number; height: number }, textures: Record<string, ImageValue>, wgsl: string, uniforms?: Record<string, number>): ImageValue {
    return this.gpu.pass({ label: `depth-stable-${label}`, size: { width: size.width, height: size.height, unit: 1 }, format: 'rgba16float', textures, uniforms, wgsl });
  }

  private quarter(full: ImageValue, size: { width: number; height: number }): ImageValue {
    const small = this.run('shrink', size, { src: full }, SHRINK);
    const soft = this.run('soften', size, { src: small }, SOFTEN);
    this.gpu.recycle(small);
    return soft;
  }

  advance(o: StableInput): StableOutput {
    if (this.gone) throw new Error('This depth history was freed.');
    const width = Math.max(1, Math.round(o.grid.width));
    const height = Math.max(1, Math.round(o.grid.height));
    const quarter = { width: Math.max(8, Math.ceil(width / 4)), height: Math.max(8, Math.ceil(height / 4)) };
    const smooth = Math.min(1, Math.max(0, o.smooth ?? 0.3));
    const steady = Math.min(0.95, Math.max(0, o.steady));
    const relief = o.relief ?? 0.6;
    const loop = Math.max(0, Math.round(o.loopFrames ?? 0));
    const frame = Math.round(o.frame);
    const built = [width, height, o.aspect.toFixed(3), o.fillHoles, !!o.nearBlack, !!o.mask, o.pass ?? ''].join('|');
    const key = [o.sig, steady, smooth, o.near, o.far].join('|');
    let delta = this.built === built ? frame - this.frame : null;
    if (delta !== null && loop > 0) delta = ((delta % loop) + loop) % loop;
    const had = this.built === built;
    const same = had && key === this.key;
    // nothing to do: a still input worked out before, or this very frame again
    if (same && (o.still || (delta === 0 && !o.live))) return this.output(!!o.normals, relief);
    const follows = had && !o.still && delta !== null && (delta === 0 ? o.live : delta > 0 && delta <= MAX_SKIP);
    const dt = o.dt * Math.max(1, delta ?? 1);
    const made: ImageValue[] = [];
    const temp = (t: ImageValue) => (made.push(t), t);
    const copies: [ImageValue, GPUTexture][] = [];
    const keep = (t: ImageValue, slot: string) => copies.push([t, this.own(slot, t.width, t.height)]);
    const grid = { width, height };

    const src = image(texOf(o.depth));
    let filled = temp(this.run('prep', grid, { src }, PREP, { nearBlack: o.nearBlack ? 1 : 0 }));
    if (o.fillHoles) for (let i = 0; i < 2; i++) filled = temp(this.run('fill', grid, { src: filled }, FILL));
    const now = temp(this.quarter(filled, quarter));

    let motion: ImageValue;
    let state: ImageValue;
    const stable = () => image(this.kept.get('depth')!);
    if (follows) {
      const diff = temp(this.run('diff', quarter, { now, was: image(this.kept.get('seen')!) }, DIFF));
      let most = diff;
      while (most.width > 1 || most.height > 1) most = temp(this.run('most', { width: Math.ceil(most.width / 8), height: Math.ceil(most.height / 8) }, { src: most }, MOST));
      state = temp(this.run('state', { width: 1, height: 1 }, { most, before: image(this.kept.get('state')!) }, STATE, { dt }));
      const prev = temp(this.quarter(stable(), quarter));
      const raw_prev = image(this.kept.get('seen')!);
      const guess = temp(flowFromLuma(this.gpu, now, prev, { scale: 1, levels: 3, iterations: 2, window: 3, fixedWindow: true }));
      let a = temp(this.run('eq-a', quarter, { cur: now, prev, raw_prev, guess }, EQUATIONS('a')));
      let b = temp(this.run('eq-b', quarter, { cur: now, prev, raw_prev, guess }, EQUATIONS('b')));
      for (const gap of [1, 2, 4, 8]) {
        a = temp(this.run('gather', quarter, { src: a, guide: now }, GATHER, { gap }));
        b = temp(this.run('gather', quarter, { src: b, guide: now }, GATHER, { gap }));
      }
      motion = temp(this.run('solve', quarter, { ma: a, mb: b, st: state, before: image(this.kept.get('motion')!) }, SOLVE, { dt }));
    } else {
      this.stepped = 0;
      state = temp(this.run('zero', { width: 1, height: 1 }, {}, 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return vec4f(0.0); }'));
      motion = temp(this.run('zero', quarter, {}, 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return vec4f(0.0); }'));
    }

    const range = Math.max(0.05, Math.abs(o.near - o.far));
    const textures: Record<string, ImageValue> = { src: filled, motion, st: state, before: follows ? stable() : filled };
    if (o.mask) textures.onlyHere = image(texOf(o.mask));
    const depth = temp(
      this.run('blend', grid, textures, BLEND(!!o.mask), {
        keep: follows ? Math.pow(steady, Math.max(0, dt) * 30) : 0,
        noise: 0.04 + 0.03 * range,
        speckle: Math.min(1, smooth * 2),
        aspect: o.aspect,
      }),
    );
    keep(depth, 'depth');
    keep(motion, 'motion');
    keep(now, 'seen');
    keep(state, 'state');

    const enc = this.gpu.device.createCommandEncoder({ label: 'depth stable keep' });
    for (const [from, to] of copies) enc.copyTextureToTexture({ texture: from.texture }, { texture: to }, [from.width, from.height]);
    this.gpu.device.queue.submit([enc.finish()]);
    for (const t of new Set(made)) this.gpu.recycle(t);

    this.built = built;
    this.key = key;
    this.frame = frame;
    this.stepped++;
    this.made++;
    this.normalsFor = '';
    return this.output(!!o.normals, relief);
  }

  /** The kept results; the normals are made from the kept depth when first asked for. */
  private output(normals: boolean, relief: number): StableOutput {
    const out: StableOutput = { depth: this.kept.get('depth')!, motion: this.kept.get('motion')! };
    if (!normals) return out;
    if (this.normalsFor !== String(relief)) {
      const made = this.run('normals', out.depth, { src: image(out.depth) }, NORMALS, { relief });
      const kept = this.own('normals', made.width, made.height);
      const enc = this.gpu.device.createCommandEncoder({ label: 'depth stable normals' });
      enc.copyTextureToTexture({ texture: made.texture }, { texture: kept }, [made.width, made.height]);
      this.gpu.device.queue.submit([enc.finish()]);
      this.gpu.recycle(made);
      this.normalsFor = String(relief);
    }
    out.normals = this.kept.get('normals')!;
    return out;
  }

  dispose(): void {
    if (this.gone) return;
    this.gone = true;
    for (const t of this.kept.values()) this.gpu.destroyTexture(t);
    this.kept.clear();
  }
}

const runs = new WeakMap<GPUDevice, Map<string, StableRun>>();
let useClock = 0;

/** The kept depth history of one node (by its path). The least recently used beyond a few are freed. */
export function stableRun(gpu: NodeGpu, key: string): StableRun {
  let m = runs.get(gpu.device);
  if (!m) runs.set(gpu.device, (m = new Map()));
  let r = m.get(key);
  if (!r) m.set(key, (r = new StableRun(gpu)));
  r.lastUse = ++useClock;
  while (m.size > MAX_RUNS) {
    let oldest: [string, StableRun] | null = null;
    for (const e of m) if (e[1] !== r && (!oldest || e[1].lastUse < oldest[1].lastUse)) oldest = e;
    if (!oldest) break;
    oldest[1].dispose();
    m.delete(oldest[0]);
  }
  return r;
}

export function clearStableRuns(device: GPUDevice): void {
  const m = runs.get(device);
  if (!m) return;
  for (const r of m.values()) r.dispose();
  m.clear();
}
