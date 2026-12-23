/**
 * The depth the relief is drawn with when a wired camera looks from the side (draw3d.ts). An AI depth map's edges are soft, sit a little beside
 * the picture's and, live, wobble from picture to picture; cut as they are, a person gets saw teeth, spikes and loose specks.
 *
 * (1) LIVE pictures only: where the PICTURE did not change, the depth is blended with what it was (a wobble averages out). Where it did change
 *     something moved and the new depth is taken at once, so nothing trails behind a hand.
 * (2) Where two things meet (the depths around are a jump), every pixel is asked "near or far?" by the pixels around it, those that look like it
 *     in the picture counting most. That gives one smooth line, close to the picture's own edge, without bits of a few pixels; the depth then
 *     goes steeply from one side to the other across it.
 *
 * From the own camera none of this runs (draw3d.ts uses the depth as it is).
 */
import type { NodeGpu, ImageValue } from '../../types';

/** A difference of nearness above this is a jump between two things, not a slope. */
export const JUMP = 0.05;
/** Long side of the cleaned depth at most. */
const CLEAN_LONG = 1024;
/** Half window in which a depth edge is looked for, as a share of the long side: the blur of an AI depth map (5 texels of 512). */
const CLEAN_REACH = 5 / 512;
/** Share of a new depth taken where the picture stands still. */
const BLEND = 0.25;

/** What a live picture's depth was, with the picture it belonged to: r = depth, gba = colour. Kept with the node's RainRun. */
export class EdgeMemory {
  kept: GPUTexture;
  /** The picture last taken in: the same one again changes nothing. */
  key: string | null = null;
  private gone = false;

  constructor(
    private readonly gpu: NodeGpu,
    readonly width: number,
    readonly height: number,
  ) {
    this.kept = gpu.createTexture({ label: 'rain edge', size: [width, height], format: 'rgba16float', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.COPY_SRC }, 'rain-texture');
  }

  dispose(): void {
    if (this.gone) return;
    this.gone = true;
    this.gpu.destroyTexture(this.kept);
  }
}

export function cleanSize(depth: { width: number; height: number }): { width: number; height: number; unit: number } {
  const k = Math.min(1, CLEAN_LONG / Math.max(depth.width, depth.height));
  return { width: Math.max(1, Math.round(depth.width * k)), height: Math.max(1, Math.round(depth.height * k)), unit: 1 };
}

/** The picture at the depth's size. */
const COLOURS = `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  var c = vec3f(0.0);
  for (var j = 0; j < 2; j++) {
    for (var i = 0; i < 2; i++) { c += textureSampleLevel(pic, smp, uv + (vec2f(f32(i), f32(j)) - 0.5) * 0.5 / u.size, 0.0).rgb * 0.25; }
  }
  return vec4f(c, 1.0);
}`;

/** r = the depth to use, gba = the colour now. */
const STEADY = `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let p = vec2i(px);
  let last = vec2i(textureDimensions(colours)) - 1;
  // did the picture change round here (as far as a depth edge may sit from the picture's)?
  var moved = 0.0;
  for (var j = -2; j <= 2; j++) {
    for (var i = -2; i <= 2; i++) {
      let q = clamp(p + vec2i(i, j) * 2, vec2i(0), last);
      let d = abs(textureLoad(colours, q, 0).rgb - textureLoad(kept, q, 0).gba);
      moved = max(moved, max(d.r, max(d.g, d.b)));
    }
  }
  let now = textureSampleLevel(depthMap, smp, uv, 0.0).r;
  let rate = max(mix(${BLEND}, 1.0, smoothstep(0.06, 0.12, moved)), 1.0 - u.known);
  return vec4f(mix(textureLoad(kept, p, 0).r, now, rate), textureLoad(colours, p, 0).rgb);
}`;

/** r = the nearness farthest in the window, g = the nearest; first along x, then along y. */
const RANGE = (axis: 'x' | 'y', reach: number) => /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  var lo = 1e9;
  var hi = -1e9;
  for (var i = -${reach}; i <= ${reach}; i++) {
    let v = textureSampleLevel(src, smp, uv + vec2f(${axis === 'x' ? 'f32(i), 0.0' : '0.0, f32(i)'}) / u.size, 0.0);
    lo = min(lo, v.r);
    hi = max(hi, v.${axis === 'x' ? 'r' : 'g'});
  }
  return vec4f(lo, hi, 0.0, 1.0);
}`;

/**
 * Where the window's range is a jump: the share of "near" around this pixel (a soft round window, pixels of like colour counting most), and from
 * it the farthest or the nearest depth, steeply but smoothly at one half. `turned` blends it in from the depth as it came.
 */
const CUT = (step: number, hasPic: boolean) => /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let z = textureSampleLevel(depthMap, smp, uv, 0.0).r;
  var out = textureSampleLevel(steady, smp, uv, 0.0).r;
  let r = textureLoad(range, vec2i(px), 0).rg;
  let amount = smoothstep(${JUMP}, ${2 * JUMP}, r.g - r.r);
  if (amount > 0.0) {
    ${hasPic ? 'let here = textureLoad(colours, vec2i(px), 0).rgb;' : ''}
    var sum = 0.0;
    var all = 0.0;
    for (var j = -3; j <= 3; j++) {
      for (var i = -3; i <= 3; i++) {
        let q = uv + vec2f(f32(i), f32(j)) * ${step}.0 / u.size;
        var w = exp(-f32(i * i + j * j) / 6.0);
        ${hasPic ? `let d = textureSampleLevel(colours, smp, q, 0.0).rgb - here;
        w *= 0.08 + exp(-dot(d, d) * 60.0);` : ''}
        sum += w * clamp((textureSampleLevel(steady, smp, q, 0.0).r - r.r) / (r.g - r.r), 0.0, 1.0);
        all += w;
      }
    }
    out = mix(out, mix(r.r, r.g, smoothstep(0.35, 0.65, sum / all)), amount);
  }
  return vec4f(mix(z, out, u.turned), 0.0, 0.0, 1.0);
}`;

/**
 * The cleaned depth (a pooled image: give it back with `gpu.recycle`). `memory` (live pictures) is taken forward once per `key`; asked again
 * with the same key it is only read.
 */
export function cleanedDepth(gpu: NodeGpu, depth: ImageValue, pic: ImageValue | null, turned: number, memory: EdgeMemory | null, key: string): ImageValue {
  const size = cleanSize(depth);
  const reach = Math.max(2, Math.round(CLEAN_REACH * Math.max(size.width, size.height)));
  const step = Math.max(1, Math.round(reach / 5));
  const pass = (label: string, textures: Record<string, { texture: GPUTexture }>, wgsl: string, uniforms?: Record<string, number>) =>
    gpu.pass({ label, size, format: 'rgba16float', textures, wgsl, uniforms });
  const colours = pic ? pass('rain-edge-colours', { pic }, COLOURS) : null;
  let steady: { texture: GPUTexture } = depth;
  let held: ImageValue | null = null;
  if (memory && colours) {
    if (memory.key !== key) {
      held = pass('rain-edge-steady', { depthMap: depth, colours, kept: { texture: memory.kept } }, STEADY, { known: memory.key === null ? 0 : 1 });
      const enc = gpu.device.createCommandEncoder({ label: 'rain edge keep' });
      enc.copyTextureToTexture({ texture: held.texture }, { texture: memory.kept }, [size.width, size.height]);
      gpu.device.queue.submit([enc.finish()]);
      memory.key = key;
    }
    steady = { texture: memory.kept };
  }
  const across = pass('rain-depth-range-x', { src: steady }, RANGE('x', reach));
  const range = pass('rain-depth-range', { src: across }, RANGE('y', reach));
  const out = pass('rain-depth-clean', colours ? { depthMap: depth, steady, range, colours } : { depthMap: depth, steady, range }, CUT(step, !!colours), { turned });
  for (const t of [across, range, colours, held]) if (t) gpu.recycle(t);
  return out;
}
