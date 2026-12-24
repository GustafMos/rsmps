/**
 * What Depth Flight makes once from a picture and its depth map and keeps while the same picture comes back:
 * a mipped copy, a smoothed and stretched depth map, the layer behind (the foreground taken away and the hole filled from around it
 * with a pull-push pyramid), the air colours and the point that stands out nearest.
 */
import type { ImageValue, NodeGpu } from '../../types';
import { Frame, blit, buildMips, kept, keptTexture, mipCount, pipe, type Tex } from './gpu';
import { tintTexture } from './tint';

const HEAD = /* wgsl */ `
struct U { a: vec4f, b: vec4f }
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var smp: sampler;
@group(0) @binding(2) var rep: sampler;
@vertex fn vs(@builtin(vertex_index) vi: u32) -> @builtin(position) vec4f {
  let p = vec2f(f32((vi << 1u) & 2u), f32(vi & 2u));
  return vec4f(p * 2.0 - 1.0, 0.0, 1.0);
}
`;

/** Raw depth: the map's red channel, or without one a soft bowl with the light parts standing out. u.a = 1/size, hasDepth, lod */
const RAW = `${HEAD}
@group(0) @binding(3) var pic: texture_2d<f32>;
@group(0) @binding(4) var map: texture_2d<f32>;
@fragment fn fs(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let uv = pos.xy * u.a.xy;
  var d = textureSampleLevel(map, smp, uv, u.a.w).r;
  if (u.a.z < 0.5) {
    let c = textureSampleLevel(pic, smp, uv, u.a.w).rgb;
    let l = dot(c, vec3f(0.3, 0.6, 0.1));
    let q = uv - 0.5;
    d = clamp(0.5 - dot(q, q) * 0.9 + l * 0.3, 0.0, 1.0);
  }
  return vec4f(d, d, d, 1.0);
}
`;

/** Box blur or minimum along one direction. u.a = step (xy in uv), radius, mode (0 mean, 1 minimum) */
const LINE = `${HEAD}
@group(0) @binding(3) var src: texture_2d<f32>;
@fragment fn fs(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let uv = pos.xy * u.b.xy;
  let r = i32(u.a.z);
  var sum = 0.0;
  var low = 1.0;
  for (var k = -r; k <= r; k++) {
    let v = textureSampleLevel(src, smp, uv + u.a.xy * f32(k), 0.0).r;
    sum += v;
    low = min(low, v);
  }
  let v = select(sum / f32(2 * r + 1), low, u.a.w > 0.5);
  return vec4f(v, v, v, 1.0);
}
`;

const RANGE = `${HEAD}
@group(0) @binding(3) var src: texture_2d<f32>;
@fragment fn fs() -> @location(0) vec4f {
  var lo = 1.0;
  var hi = 0.0;
  for (var y = 0; y < 64; y++) {
    for (var x = 0; x < 64; x++) {
      let v = textureSampleLevel(src, smp, (vec2f(f32(x), f32(y)) + 0.5) / 64.0, 0.0).r;
      lo = min(lo, v);
      hi = max(hi, v);
    }
  }
  return vec4f(lo, hi, 0.0, 1.0);
}
`;

const STRETCH = `${HEAD}
@group(0) @binding(3) var src: texture_2d<f32>;
@group(0) @binding(4) var range: texture_2d<f32>;
@fragment fn fs(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let r = textureLoad(range, vec2i(0, 0), 0);
  let d = clamp((textureSampleLevel(src, smp, pos.xy * u.a.xy, 0.0).r - r.x) / max(0.3, r.y - r.x), 0.0, 1.0);
  return vec4f(d, d, d, 1.0);
}
`;

/** The nearest thing that stands near the middle: u, v in r g. */
const NEAR = `${HEAD}
@group(0) @binding(3) var src: texture_2d<f32>;
@fragment fn fs() -> @location(0) vec4f {
  var best = 0.0;
  var at = vec2f(0.5);
  for (var y = 1; y < 44; y++) {
    for (var x = 1; x < 79; x++) {
      let uv = vec2f(f32(x) / 80.0, f32(y) / 45.0);
      let v = textureSampleLevel(src, smp, uv, 0.0).r - length(uv - 0.5) * 0.25;
      if (v > best) {
        best = v;
        at = uv;
      }
    }
  }
  return vec4f(at, 0.0, 1.0);
}
`;

/** Start of the pull-push: what is known (not foreground) weighs 1. u.a.x = 1 for the depth channel, else the colour. */
const KNOWN = `${HEAD}
@group(0) @binding(3) var pic: texture_2d<f32>;
@group(0) @binding(4) var dep: texture_2d<f32>;
@group(0) @binding(5) var low: texture_2d<f32>;
@fragment fn fs(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let uv = pos.xy * u.b.xy;
  let d = textureSampleLevel(dep, smp, uv, 0.0).r;
  let k = select(0.0, 1.0, d - textureLoad(low, vec2i(pos.xy), 0).r < 0.15);
  var c = textureSampleLevel(pic, smp, uv, u.a.y).rgb;
  if (u.a.x > 0.5) { c = vec3f(d); }
  return vec4f(c * k, k);
}
`;

/** Down: the mean of the known texels among four (weight capped at 1). */
const PULL = `${HEAD}
@group(0) @binding(3) var src: texture_2d<f32>;
@fragment fn fs(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let p = vec2i(pos.xy) * 2;
  let m = vec2i(textureDimensions(src)) - 1;
  let s = textureLoad(src, min(p, m), 0) + textureLoad(src, min(p + vec2i(1, 0), m), 0) + textureLoad(src, min(p + vec2i(0, 1), m), 0) + textureLoad(src, min(p + vec2i(1, 1), m), 0);
  if (s.a <= 0.0) { return vec4f(0.0); }
  return s / s.a * min(s.a, 1.0);
}
`;

/** Up: where a level knows nothing, the filled smaller level shows through. */
const PUSH = `${HEAD}
@group(0) @binding(3) var fine: texture_2d<f32>;
@group(0) @binding(4) var coarse: texture_2d<f32>;
@fragment fn fs(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let f = textureLoad(fine, vec2i(pos.xy), 0);
  let c = textureSampleLevel(coarse, smp, pos.xy * u.b.xy, 0.0);
  return f + c / max(c.a, 0.001) * (1.0 - f.a);
}
`;

const JOIN = `${HEAD}
@group(0) @binding(3) var col: texture_2d<f32>;
@group(0) @binding(4) var dep: texture_2d<f32>;
@fragment fn fs(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let c = textureLoad(col, vec2i(pos.xy), 0);
  let d = textureLoad(dep, vec2i(pos.xy), 0);
  return vec4f(c.rgb / max(c.a, 0.001), d.r / max(d.a, 0.001) * 0.94);
}
`;

const FLAT_DEPTH = 0.55;

export interface Prepared {
  color: Tex;
  depth: Tex;
  bg: Tex;
  tint: Tex;
  near: Tex;
}

const longSide = (w: number, h: number, long: number): [number, number] => (w >= h ? [long, Math.max(8, Math.round((long * h) / w))] : [Math.max(8, Math.round((long * w) / h)), long]);

function run(gpu: NodeGpu, frame: Frame, key: string, code: string, target: Tex, textures: Tex[], a: number[] = [], b: number[] = []): void {
  const p = pipe(gpu, { key, code, vs: 'vs', fs: 'fs', format: target.format, textures: textures.length });
  const uni = new Float32Array(8);
  uni.set(a, 0);
  uni.set(b.length ? b : [1 / target.width, 1 / target.height], 4);
  frame.pass({ texture: target }, [{ pipe: p, uniforms: uni, textures, verts: 3 }]);
}

/** `key` names this content (the engine's input keys); empty = make it again every time. */
export function prepare(gpu: NodeGpu, key: string, picture: ImageValue, depthMap: ImageValue | null): Prepared {
  return kept(gpu, key && `flight ${key}`, (own) => {
    const frame = new Frame(gpu);
    const [W, H] = [picture.width, picture.height];
    const color = own(keptTexture(gpu, W, H, 'rgba8unorm', mipCount(W, H)));
    frame.submit();
    blit(gpu, frame, picture.texture, color);
    buildMips(gpu, frame, color);

    // a map of a few pixels is no map (a live page still waiting for it): the relief stays flat at one middle depth
    const flat = !!depthMap && Math.max(depthMap.width, depthMap.height) <= 4;
    const [w, h] = longSide(W, H, 320);
    const scratch: Tex[] = [];
    const temp = (tw: number, th: number, format: GPUTextureFormat = 'rgba8unorm') => {
      const t = keptTexture(gpu, tw, th, format);
      scratch.push(t);
      return t;
    };
    const raw = temp(w, h);
    const src = depthMap ?? picture;
    run(gpu, frame, 'flight raw', RAW, raw, [depthMap ? picture.texture : color, src.texture], [1 / w, 1 / h, depthMap ? 1 : 0, depthMap ? 0 : Math.max(0, Math.log2(W / w))]);
    const r = depthMap ? 1 : 5;
    const half = temp(w, h);
    run(gpu, frame, 'flight line', LINE, half, [raw], [1 / w, 0, r, 0]);
    const soft = temp(w, h);
    run(gpu, frame, 'flight line', LINE, soft, [half], [0, 1 / h, r, 0]);
    const range = temp(1, 1, 'rgba16float');
    run(gpu, frame, 'flight range', RANGE, range, [soft]);
    const depth = own(keptTexture(gpu, w, h));
    // the bowl keeps its own shape; only a wired map is stretched to use the whole depth
    if (flat) frame.pass({ texture: depth }, [], { value: FLAT_DEPTH });
    else run(gpu, frame, 'flight stretch', STRETCH, depth, [soft, range], [1 / w, 1 / h]);

    // the layer behind: lowest depth around each place, then everything well above it is cut out and filled
    const bw = 128;
    const bh = Math.max(24, Math.round((128 * h) / w));
    const small = temp(bw, bh);
    if (flat) frame.pass({ texture: small }, [], { value: FLAT_DEPTH });
    else run(gpu, frame, 'flight stretch small', STRETCH, small, [soft, range], [1 / bw, 1 / bh]);
    const minX = temp(bw, bh);
    run(gpu, frame, 'flight line', LINE, minX, [small], [1 / bw, 0, 14, 1]);
    const low = temp(bw, bh);
    run(gpu, frame, 'flight line', LINE, low, [minX], [0, 1 / bh, 14, 1]);
    const filled = [0, 1].map((channel) => {
      const levels: Tex[] = [temp(bw, bh, 'rgba16float')];
      run(gpu, frame, 'flight known', KNOWN, levels[0], [color, small, low], [channel, Math.max(0, Math.log2(W / bw))]);
      let [lw, lh] = [bw, bh];
      while (lw > 1 || lh > 1) {
        lw = Math.max(1, Math.ceil(lw / 2));
        lh = Math.max(1, Math.ceil(lh / 2));
        const next = temp(lw, lh, 'rgba16float');
        run(gpu, frame, 'flight pull', PULL, next, [levels[levels.length - 1]]);
        levels.push(next);
      }
      let up = levels[levels.length - 1];
      for (let i = levels.length - 2; i >= 0; i--) {
        const out = temp(levels[i].width, levels[i].height, 'rgba16float');
        run(gpu, frame, 'flight push', PUSH, out, [levels[i], up]);
        up = out;
      }
      return up;
    });
    const bg = own(keptTexture(gpu, bw, bh));
    run(gpu, frame, 'flight join', JOIN, bg, filled);
    const near = own(keptTexture(gpu, 1, 1, 'rgba16float'));
    run(gpu, frame, 'flight near', NEAR, near, [depth]);
    const tint = own(tintTexture(gpu, frame, color));
    frame.submit();
    for (const t of scratch) gpu.destroyTexture(t);
    return { color, depth, bg, tint, near };
  });
}
