/**
 * What lies BEHIND the near things of a rain scene, for the wired-camera drawing (draw3d.ts): a small estimate (long side 256) of colour (rgb)
 * and nearness (a), from the current picture and depth.
 *
 * DEPTH: a grey opening of the depth map (farthest over a window, then nearest over the same window; at quarter size). It takes away
 * everything narrower than the window and leaves flat walls and sloping floors exactly as they are, so under a thing it IS the wall or floor
 * around it. The window's sides are soft (see HOLDS), so a thing that grows past it comes back bit by bit, not all at once.
 * COLOUR: pixels that stand at that depth (soft weight, with a margin round near things) count, farther ones much more; a push-pull pyramid
 * spreads them into the rest.
 *
 * LIVE pictures only (a BackdropMemory given): what was really seen is remembered and used instead of a guess, and the estimate is blended over
 * time. Without it the result is a pure function of the frame.
 */
import type { NodeGpu, ImageValue } from '../../types';

/** Long side of the estimate. */
const LONG = 256;
/**
 * Half window of the opening, as a share of the long side. Up to HOLDS it counts fully: things narrower than twice that (a person sitting in
 * front of a webcam) are seen past. From there to FADES a place costs more and more nearness, up to all of it.
 */
const HOLDS = 0.31;
const FADES = 0.45;
/** Share of a new picture taken into the kept estimate. */
const BLEND = 0.15;
/** Seconds after which a remembered pixel that stays covered has mostly faded. */
const FORGET = 20;

type Tex = ImageValue;
const USAGE = () => GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_DST | GPUTextureUsage.COPY_SRC;

/** What a live picture has shown so far. Kept with the node's RainRun. */
export class BackdropMemory {
  /** rgb = colour really seen, a = how sure. */
  seen: GPUTexture;
  /** r = its nearness. */
  seenZ: GPUTexture;
  /** The blended estimate. */
  est: GPUTexture;
  /** The picture last taken in: the same one again changes nothing. */
  key: string | null = null;
  private gone = false;

  constructor(
    private readonly gpu: NodeGpu,
    readonly width: number,
    readonly height: number,
  ) {
    const make = (label: string) => gpu.createTexture({ label, size: [width, height], format: 'rgba16float', usage: USAGE() }, 'rain-texture');
    this.seen = make('rain seen');
    this.seenZ = make('rain seen depth');
    this.est = make('rain behind');
  }

  dispose(): void {
    if (this.gone) return;
    this.gone = true;
    for (const t of [this.seen, this.seenZ, this.est]) this.gpu.destroyTexture(t);
  }
}

export function backdropSize(width: number, height: number): { width: number; height: number } {
  return width >= height ? { width: LONG, height: Math.max(8, Math.round((LONG * height) / width)) } : { width: Math.max(8, Math.round((LONG * width) / height)), height: LONG };
}

const COMMON = /* wgsl */ `
fn load(t: texture_2d<f32>, p: vec2i) -> vec4f { return textureLoad(t, clamp(p, vec2i(0), vec2i(textureDimensions(t)) - 1), 0); }
/** How much a pixel of this nearness counts: farther ones much more. */
fn imp(z: f32) -> f32 { return 8.0 * exp(-12.0 * clamp(z, 0.0, 1.0)); }
`;

/** rgb = the picture (or the neutral shade), a = nearness. */
const SMALL = (hasPic: boolean) => `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let z = textureSampleLevel(depthMap, smp, uv, 0.0).r;
  var c = vec3f(mix(0.035, 0.09, clamp(z, 0.0, 1.0)));
  ${hasPic ? `c = vec3f(0.0);
  for (var j = 0; j < 2; j++) {
    for (var i = 0; i < 2; i++) { c += textureSampleLevel(pic, smp, uv + (vec2f(f32(i), f32(j)) - 0.5) * 0.5 / u.size, 0.0).rgb * 0.25; }
  }` : ''}
  return vec4f(c, z);
}`;

/**
 * The depth at quarter size with a border of `pad` round it for the opening's window. Past an edge the slope goes on as it is there, so a floor
 * that reaches the edge stays a floor (never much farther than the edge itself).
 */
const PAD = (pad: number) => `${COMMON}
fn at(p: vec2i) -> f32 {
  let q = clamp(p, vec2i(0), vec2i(textureDimensions(src)) / 4 - 1) * 4;
  var s = 0.0;
  for (var j = 0; j < 4; j++) {
    for (var i = 0; i < 4; i++) { s += load(src, q + vec2i(i, j)).a; }
  }
  return s / 16.0;
}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let n = vec2i(textureDimensions(src)) / 4;
  let p = vec2i(px) - ${pad};
  let edge = clamp(p, vec2i(0), n - 1);
  let e = at(edge);
  let past = p - edge;
  let back = -sign(past);
  var v = e;
  if (past.x != 0) { v += (e - at(edge + vec2i(back.x * 4, 0))) * f32(abs(past.x)) / 4.0; }
  if (past.y != 0) { v += (e - at(edge + vec2i(0, back.y * 4))) * f32(abs(past.y)) / 4.0; }
  return vec4f(clamp(v, e - 0.03, 1.5), 0.0, 0.0, 1.0);
}`;

/** One direction of the opening (farthest over the window, later nearest over it); past `holds` a place counts less the farther it is. */
const OPEN = (op: 'min' | 'max', axis: 'x' | 'y', holds: number, fades: number) => `${COMMON}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  var best = load(src, vec2i(px)).r;
  for (var i = -${fades}; i <= ${fades}; i++) {
    let cost = smoothstep(${holds}.0, ${fades}.0, f32(abs(i)));
    best = ${op}(best, load(src, vec2i(px) + vec2i(${axis === 'x' ? 'i, 0' : '0, i'})).r ${op === 'min' ? '+' : '-'} cost);
  }
  return vec4f(best, 0.0, 0.0, 1.0);
}`;

/** The border goes, and the window's corners are rounded off. */
const SMOOTH = (pad: number) => `${COMMON}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  var s = 0.0;
  var w = 0.0;
  for (var j = -2; j <= 2; j++) {
    for (var i = -2; i <= 2; i++) {
      let k = f32((3 - abs(i)) * (3 - abs(j)));
      s += load(src, vec2i(px) + vec2i(i, j) + ${pad}).r * k;
      w += k;
    }
  }
  return vec4f(s / w, 0.0, 0.0, 1.0);
}`;

/**
 * r = how much this pixel is background (0 on near things and a margin round them), g = the nearest nearness around, b = the opened depth.
 * What counts is how far anything close by stands IN FRONT of the opened depth, so a sloping floor is not taken for a thing.
 */
const TRUST = `${COMMON}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  var near = 0.0;
  var ahead = 0.0;
  for (var j = -3; j <= 3; j++) {
    for (var i = -3; i <= 3; i++) {
      let z = load(small, vec2i(px) + vec2i(i, j)).a;
      near = max(near, z);
      ahead = max(ahead, z - textureSampleLevel(opened, smp, uv + vec2f(f32(i), f32(j)) / u.size, 0.0).r);
    }
  }
  return vec4f(1.0 - smoothstep(0.02, 0.06, ahead), near, textureSampleLevel(opened, smp, uv, 0.0).r, 1.0);
}`;

/** (mismatch, weight) between the current background pixels and what is remembered. */
const MISMATCH = `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let p = vec2i(px);
  let s = textureLoad(small, p, 0);
  let m = textureLoad(seen, p, 0);
  let w = textureLoad(trust, p, 0).r * m.a;
  let d = dot(abs(s.rgb - m.rgb), vec3f(1.0 / 3.0));
  let off = max(smoothstep(0.08, 0.2, d), smoothstep(0.1, 0.2, abs(s.a - textureLoad(seenZ, p, 0).r)));
  return vec4f(off * w, w, 0.0, 1.0);
}`;

/** Mean of a 4 x 4 block (all channels). */
const SHRINK = `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let d = vec2f(textureDimensions(src));
  var s = vec4f(0.0);
  for (var j = 0; j < 4; j++) {
    for (var i = 0; i < 4; i++) { s += textureSampleLevel(src, smp, uv + ((vec2f(f32(i), f32(j)) + 0.5) / 4.0 - 0.5) / u.size, 0.0); }
  }
  return s / 16.0;
}`;

/** The remembered colour + certainty (depthOut 0) or its nearness (depthOut 1). `cut` holds the mismatch of the whole view. */
const REMEMBER = (depthOut: boolean) => `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let p = vec2i(px);
  let s = textureLoad(small, p, 0);
  let t = textureLoad(trust, p, 0);
  var m = textureLoad(seen, p, 0);
  var mz = textureLoad(seenZ, p, 0).r;
  let mm = textureLoad(cut, vec2i(0), 0);
  // the whole view changed: what was there before means nothing
  m.a *= 1.0 - smoothstep(0.35, 0.6, mm.r / max(mm.g, 1e-4)) * smoothstep(0.002, 0.02, mm.g);
  m.a *= u.keep;
  if (m.a < 0.02) { m.a = 0.0; }
  let covered = smoothstep(0.05, 0.11, t.g - mz) * step(0.001, m.a);
  let take = t.r * (1.0 - covered);
  // something farther than remembered is the truth at once; otherwise follow the picture gently
  let farther = smoothstep(0.03, 0.08, mz - s.a);
  let sure = max(m.a, take);
  // (the colour is stored as it is, not weighted: what was not known at all is replaced outright)
  let rate = max(take * max(0.3, farther), (sure - m.a) / max(sure, 1e-6));
  let color = mix(m.rgb, s.rgb, rate);
  mz = mix(mz, s.a, rate);
  return ${depthOut ? 'vec4f(mz, 0.0, 0.0, 1.0)' : 'vec4f(color, sure)'};
}`;

/** Level 0 of the pyramid: rgb = colour, a = weight. */
const BASE = (live: boolean) => `${COMMON}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let p = vec2i(px);
  let s = textureLoad(small, p, 0);
  let t = textureLoad(trust, p, 0);
  var w = t.r * imp(s.a);
  var c = s.rgb * w;
  ${live ? `let m = textureLoad(seen, p, 0);
  let wm = m.a * imp(textureLoad(seenZ, p, 0).r);
  c = c * (1.0 - m.a) + m.rgb * wm;
  w = w * (1.0 - m.a) + wm;` : ''}
  return vec4f(select(s.rgb, c / max(w, 1e-9), w > 1e-7), w);
}`;

const PULL = `${COMMON}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let p = vec2i(px) * 2;
  var c = vec3f(0.0);
  var w = 0.0;
  var plain = vec3f(0.0);
  for (var j = 0; j < 2; j++) {
    for (var i = 0; i < 2; i++) {
      let s = load(src, p + vec2i(i, j));
      c += s.rgb * s.a;
      w += s.a;
      plain += s.rgb * 0.25;
    }
  }
  return vec4f(select(plain, c / max(w, 1e-9), w > 1e-7), min(w, 8.0));
}`;

/**
 * Fill a level from the one above where it has too little of its own for the depth it stands at. Of the texels above, those that stand at this
 * pixel's depth count most: a hole in a floor takes the floor beside it, not the wall behind.
 */
const PUSH = `${COMMON}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let own = textureLoad(fine, vec2i(px), 0);
  let z = textureSampleLevel(opened, smp, uv, 0.0).r;
  let n = vec2f(textureDimensions(coarse));
  let at = uv * n - 0.5;
  let first = vec2i(floor(at + 0.5)) - 1;
  var c = vec3f(0.0);
  var w = 0.0;
  for (var j = 0; j < 3; j++) {
    for (var i = 0; i < 3; i++) {
      let k = first + vec2i(i, j);
      let t = max(vec2f(1.5) - abs(vec2f(k) - at), vec2f(0.0));
      let zk = textureSampleLevel(opened, smp, (vec2f(k) + 0.5) / n, 0.0).r;
      let s = t.x * t.x * t.y * t.y * (exp(-25.0 * abs(zk - z)) + 1e-3);
      c += load(coarse, k).rgb * s;
      w += s;
    }
  }
  let have = clamp(own.a / imp(z), 0.0, 1.0);
  return vec4f(mix(c / max(w, 1e-9), own.rgb, have), 1.0);
}`;

/** The estimate: guessed places softened, remembered and truly seen ones kept sharp; a = nearness behind. */
const ESTIMATE = (live: boolean) => `${COMMON}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let p = vec2i(px);
  let t = textureLoad(trust, p, 0);
  var soft = vec3f(0.0);
  var w = 0.0;
  for (var j = -2; j <= 2; j++) {
    for (var i = -2; i <= 2; i++) {
      let k = f32((3 - abs(i)) * (3 - abs(j)));
      soft += load(filled, p + vec2i(i, j) * 2).rgb * k;
      w += k;
    }
  }
  var sure = t.r;
  var z = t.b;
  ${live ? `let m = textureLoad(seen, p, 0);
  sure = max(sure, m.a);
  z = mix(z, textureLoad(seenZ, p, 0).r, m.a);` : ''}
  return vec4f(mix(soft / w, load(filled, p).rgb, sure), z);
}`;

const OVER_TIME = `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let p = vec2i(px);
  let mm = textureLoad(cut, vec2i(0), 0);
  let changed = smoothstep(0.35, 0.6, mm.r / max(mm.g, 1e-4)) * smoothstep(0.002, 0.02, mm.g);
  return mix(textureLoad(before, p, 0), textureLoad(now, p, 0), max(u.rate, changed));
}`;

export interface Backdrop {
  /** rgb = colour behind, a = nearness behind. */
  est: { texture: GPUTexture };
  /** The same, blurred (64 and 16 texels): for the reach past the picture. */
  soft: { texture: GPUTexture };
  softer: { texture: GPUTexture };
  /** 1 x 1: the picture's average. */
  mean: { texture: GPUTexture };
  /** Give the temporaries back, after the drawing that reads them is submitted. */
  release(): void;
}

/**
 * The estimate for this frame. `memory` (live pictures) is taken forward once per `key`; asked again with the same key it is only read.
 */
export function backdrop(gpu: NodeGpu, depth: ImageValue, pic: ImageValue | null, size: { width: number; height: number }, memory: BackdropMemory | null, key: string, fps: number): Backdrop {
  const temps: Tex[] = [];
  const run = (label: string, width: number, height: number, textures: Record<string, { texture: GPUTexture }>, wgsl: string, uniforms?: Record<string, number>): Tex => {
    const out = gpu.pass({ label, size: { width, height, unit: 1 }, format: 'rgba16float', textures, wgsl, uniforms });
    temps.push(out);
    return out;
  };
  const { width: w, height: h } = size;
  const small = run('rain-behind-small', w, h, pic ? { depthMap: depth, pic } : { depthMap: depth }, SMALL(!!pic));
  const shrunk = (src: { texture: GPUTexture }, sw: number, sh: number, to: number, label: string): Tex => {
    const s = Math.min(1, to / Math.max(sw, sh));
    return run(label, Math.max(1, Math.round(sw * s)), Math.max(1, Math.round(sh * s)), { src }, SHRINK);
  };

  const fresh = !memory || memory.key !== key;
  if (fresh) {
    const hw = Math.max(1, w >> 2);
    const hh = Math.max(1, h >> 2);
    const holds = Math.max(1, Math.round(HOLDS * Math.max(hw, hh)));
    const reach = Math.max(holds + 1, Math.round(FADES * Math.max(hw, hh)));
    const pw = hw + 2 * reach;
    const ph = hh + 2 * reach;
    let opened = run('rain-open-pad', pw, ph, { src: small }, PAD(reach));
    opened = run('rain-open-1', pw, ph, { src: opened }, OPEN('min', 'x', holds, reach));
    opened = run('rain-open-2', pw, ph, { src: opened }, OPEN('min', 'y', holds, reach));
    opened = run('rain-open-3', pw, ph, { src: opened }, OPEN('max', 'x', holds, reach));
    opened = run('rain-open-4', pw, ph, { src: opened }, OPEN('max', 'y', holds, reach));
    opened = run('rain-open-5', hw, hh, { src: opened }, SMOOTH(reach));
    const trust = run('rain-behind-trust', w, h, { small, opened }, TRUST);
    const first = !memory || memory.key === null;
    let cut: Tex | null = null;
    let seen: Record<string, { texture: GPUTexture }> = {};
    if (memory) {
      seen = { seen: { texture: memory.seen }, seenZ: { texture: memory.seenZ } };
      let m = run('rain-mismatch', w, h, { small, trust, ...seen }, MISMATCH);
      for (const to of [64, 16, 4, 1]) m = shrunk(m, m.width, m.height, to, 'rain-mismatch-mean');
      cut = m;
      const keep = Math.exp(-1 / (FORGET * Math.max(1, fps)));
      const color = run('rain-remember', w, h, { small, trust, cut, ...seen }, REMEMBER(false), { keep });
      const z = run('rain-remember-depth', w, h, { small, trust, cut, ...seen }, REMEMBER(true), { keep });
      copy(gpu, color, memory.seen, w, h);
      copy(gpu, z, memory.seenZ, w, h);
    }
    const levels: Tex[] = [run('rain-behind-base', w, h, { small, trust, ...seen }, BASE(!!memory))];
    for (let l = levels[0]; l.width > 1 || l.height > 1; ) levels.push((l = run('rain-pull', Math.ceil(l.width / 2), Math.ceil(l.height / 2), { src: l }, PULL)));
    let filled = levels[levels.length - 1];
    for (let i = levels.length - 2; i >= 0; i--) filled = run('rain-push', levels[i].width, levels[i].height, { fine: levels[i], coarse: filled, opened }, PUSH);
    let est = run('rain-behind', w, h, { filled, trust, ...seen }, ESTIMATE(!!memory));
    if (memory) {
      if (!first) est = run('rain-behind-time', w, h, { now: est, before: { texture: memory.est }, cut: cut! }, OVER_TIME, { rate: BLEND });
      copy(gpu, est, memory.est, w, h);
      memory.key = key;
    }
    return finish(est);
  }
  return finish({ kind: 'image', texture: memory.est, width: w, height: h, unit: 1 });

  function finish(est: Tex): Backdrop {
    const soft = shrunk(est, w, h, 64, 'rain-behind-soft');
    const softer = shrunk(soft, soft.width, soft.height, 16, 'rain-behind-softer');
    let mean = shrunk(small, w, h, 64, 'rain-mean');
    for (const to of [16, 4, 1]) mean = shrunk(mean, mean.width, mean.height, to, 'rain-mean');
    return { est, soft, softer, mean, release: () => temps.forEach((t) => gpu.recycle(t)) };
  }
}

function copy(gpu: NodeGpu, from: Tex, to: GPUTexture, width: number, height: number): void {
  const enc = gpu.device.createCommandEncoder({ label: 'rain behind keep' });
  enc.copyTextureToTexture({ texture: from.texture }, { texture: to }, [width, height]);
  gpu.device.queue.submit([enc.finish()]);
}
