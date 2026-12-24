/**
 * The depth the relief is drawn with when a wired camera looks from the side (draw3d.ts). An AI depth map's edges are soft, sit a little beside
 * the picture's and, live, wobble from picture to picture; cut as they are, a person gets saw teeth, spikes and loose specks.
 *
 * (1) CUT OR SKIN. The relief is one connected skin. It is cut only where the depth has a step that is both large and as narrow as a depth map's
 *     blur (CUT_FROM): a person against a wall. A slope or a small step inside one body (chin, nose) stays a stretched skin, or the wall would
 *     show through them. In between the cut fades in, so nothing pops.
 *     And only where the far side of the step IS the background (IN_FRONT): an arm or a hand held well in front of the chest is a large step
 *     too, but what turning would open there shows the wall through the shirt, so it stays one stretched skin.
 * (2) Where there is a cut, every pixel is asked "near or far?" by the pixels around it, those that look like it in the picture counting most.
 *     That gives one smooth line, close to the picture's own edge, without bits of a few pixels.
 * (3) LIVE pictures only: where the PICTURE did not change, that answer (and nothing else) is blended with what it was, so a wobbling outline
 *     averages out. The depths themselves are always this picture's: an AI depth map shifts and rescales as a whole from picture to picture, and
 *     kept depths beside new ones would make steps that are not there.
 *
 * From the own camera none of this runs (draw3d.ts uses the depth as it is).
 */
import type { NodeGpu, ImageValue } from '../../types';

/** A difference of nearness above this is a jump between two things, not a slope. */
export const JUMP = 0.05;
/**
 * A step found inside the narrow window (about the blur of a depth map's edge) is a cut from here (not at all) to here (fully). So it has to be
 * both large and steep: a slope of the same size spread wider never fills the window with it.
 */
const CUT_FROM = [0.12, 0.28];
/**
 * How far the far side of a step stands in front of the background estimate (backdrop.ts): from here the cut is weaker, to there it is gone. A
 * wall, or a floor where the figure stands on it, is the estimate itself; a chest behind a hand is far in front of it. Where the estimate is no
 * better than the far side (someone filling the picture) the cut is as strong as without it.
 */
const IN_FRONT = [0.16, 0.26];
/**
 * "How near" from which a pixel goes to the near side, from (not at all) to (fully). Below one half: a wrist or forearm farther than the hand
 * beside it, but in front of the wall, stands about half way, and must not be drawn at the wall's depth.
 */
const NEAR_FROM = [0.25, 0.55];
/** Long side of the cleaned depth at most. */
const CLEAN_LONG = 1024;
/** Half window in which a depth edge is looked for, as a share of the long side: the blur of an AI depth map (5 texels of 512). */
const CLEAN_REACH = 5 / 512;
/** Share of a new near-or-far answer taken where the picture stands still. */
const BLEND = 0.25;

/**
 * What a live picture was decided to be, with the picture it belonged to: r = how near (0..1) where there is a cut, else the depth; gba = colour,
 * with 2 added to its red where there was a cut. Kept with the node's RainRun.
 */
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
 * A live depth map shifts as a whole from picture to picture, the background estimate is steadied over time: r / g of this, averaged over the
 * whole picture, is how far the one has moved from the other, asked of the pixels that are about background.
 */
const SHIFT = `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let d = textureSampleLevel(depthMap, smp, uv, 0.0).r - textureSampleLevel(behind, smp, uv, 0.0).a;
  let w = 1.0 - smoothstep(0.1, 0.14, abs(d));
  return vec4f(d * w, w, 0.0, 1.0);
}`;

/** Mean of a 4 x 4 block. */
const MEAN = `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  var s = vec4f(0.0);
  for (var j = 0; j < 4; j++) {
    for (var i = 0; i < 4; i++) { s += textureSampleLevel(src, smp, uv + ((vec2f(f32(i), f32(j)) + 0.5) / 4.0 - 0.5) / u.size, 0.0); }
  }
  return s / 16.0;
}`;

/**
 * r = how near this pixel is, g = how strongly the depth is cut here (0..1), gba of the other pass not written. Where there is no cut, r is the
 * depth itself. "How near" is 0..1 between the farthest and the nearest depth around in THIS picture, asked of the pixels around (a soft round
 * window, pixels of like colour counting most): a shift or a rescale of the whole map does not change it.
 */
const VOTE = (step: number, reach: number, hasPic: boolean) => /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let z = textureSampleLevel(depthMap, smp, uv, 0.0).r;
  let r = textureLoad(range, vec2i(px), 0).rg;
  let narrow = r.g - r.r;
  var cut = smoothstep(${CUT_FROM[0]}, ${CUT_FROM[1]}, narrow);
  if (cut > 0.0) {
    let moved = textureLoad(shift, vec2i(0), 0).rg;
    let back = textureSampleLevel(behind, smp, uv, 0.0).a + moved.r / max(moved.g, 1e-4);
    // the far side of the whole edge: a soft edge is wider than the window, whose farthest is then only half way down it
    let last = vec2i(textureDimensions(range)) - 1;
    var far = r.r;
    for (var j = -2; j <= 2; j++) {
      for (var i = -2; i <= 2; i++) { far = min(far, textureLoad(range, clamp(vec2i(px) + vec2i(i, j) * ${reach}, vec2i(0), last), 0).r); }
    }
    cut *= 1.0 - smoothstep(${IN_FRONT[0]}, ${IN_FRONT[1]}, far - back);
  }
  if (cut <= 0.0) { return vec4f(z, 0.0, 0.0, 1.0); }
  ${hasPic ? 'let here = textureLoad(colours, vec2i(px), 0).rgb;' : ''}
  var sum = 0.0;
  var all = 0.0;
  for (var j = -3; j <= 3; j++) {
    for (var i = -3; i <= 3; i++) {
      let q = uv + vec2f(f32(i), f32(j)) * ${step}.0 / u.size;
      var w = exp(-f32(i * i + j * j) / 6.0);
      ${hasPic ? `let d = textureSampleLevel(colours, smp, q, 0.0).rgb - here;
      w *= 0.08 + exp(-dot(d, d) * 60.0);` : ''}
      sum += w * clamp((textureSampleLevel(depthMap, smp, q, 0.0).r - r.r) / narrow, 0.0, 1.0);
      all += w;
    }
  }
  return vec4f(sum / all, cut, 0.0, 1.0);
}`;

/** The answer to keep: r = how near (or the depth), gba = the colour now, red + 2 where there is a cut. */
const STEADY = `
fn colourOf(k: vec4f) -> vec3f { return vec3f(k.g - select(0.0, 2.0, k.g > 1.5), k.b, k.a); }
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let p = vec2i(px);
  let last = vec2i(textureDimensions(colours)) - 1;
  // did the picture change round here (as far as a depth edge may sit from the picture's)?
  var moved = 0.0;
  for (var j = -2; j <= 2; j++) {
    for (var i = -2; i <= 2; i++) {
      let q = clamp(p + vec2i(i, j) * 2, vec2i(0), last);
      let d = abs(textureLoad(colours, q, 0).rgb - colourOf(textureLoad(kept, q, 0)));
      moved = max(moved, max(d.r, max(d.g, d.b)));
    }
  }
  let now = textureLoad(vote, p, 0);
  let before = textureLoad(kept, p, 0);
  var rate = max(mix(${BLEND}, 1.0, smoothstep(0.06, 0.12, moved)), 1.0 - u.known);
  // only an answer is blended with an answer: where there is no cut, or was none, this picture's stands
  if (now.g <= 0.0 || before.g <= 1.5) { rate = 1.0; }
  let c = textureLoad(colours, p, 0).rgb;
  return vec4f(mix(before.r, now.r, rate), c.r + select(0.0, 2.0, now.g > 0.0), c.g, c.b);
}`;

/**
 * r = the depth to draw with, g = how strongly it is cut. Where there is a cut the depth goes to the farthest or the nearest around, steeply
 * but smoothly (NEAR_FROM of "how near"), as far as the cut is strong. `turned` blends it in from the depth as it came.
 */
const OUT = `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let z = textureSampleLevel(depthMap, smp, uv, 0.0).r;
  var out = z;
  let cut = textureLoad(vote, vec2i(px), 0).g;
  if (cut > 0.0) {
    let r = textureLoad(range, vec2i(px), 0).rg;
    out = mix(z, mix(r.r, r.g, smoothstep(${NEAR_FROM[0]}, ${NEAR_FROM[1]}, textureLoad(decided, vec2i(px), 0).r)), cut);
  }
  return vec4f(mix(z, out, u.turned), cut, 0.0, 1.0);
}`;

/**
 * The cleaned depth (a pooled image: give it back with `gpu.recycle`). `behind` is this frame's background estimate (backdrop.ts). `memory` (live pictures) is taken forward once per `key`; asked again
 * with the same key it is only read.
 */
export function cleanedDepth(gpu: NodeGpu, depth: ImageValue, pic: ImageValue | null, behind: ImageValue, turned: number, memory: EdgeMemory | null, key: string): ImageValue {
  const size = cleanSize(depth);
  const reach = Math.max(2, Math.round(CLEAN_REACH * Math.max(size.width, size.height)));
  const step = Math.max(1, Math.round(reach / 5));
  const pass = (label: string, textures: Record<string, { texture: GPUTexture }>, wgsl: string, uniforms?: Record<string, number>) =>
    gpu.pass({ label, size, format: 'rgba16float', textures, wgsl, uniforms });
  const colours = pic ? pass('rain-edge-colours', { pic }, COLOURS) : null;
  const across = pass('rain-depth-range-x', { src: depth }, RANGE('x', reach));
  const range = pass('rain-depth-range', { src: across }, RANGE('y', reach));
  let shift = gpu.pass({ label: 'rain-edge-shift', size: { width: behind.width, height: behind.height, unit: 1 }, format: 'rgba16float', textures: { depthMap: depth, behind }, wgsl: SHIFT });
  while (shift.width > 1 || shift.height > 1) {
    const next = gpu.pass({ label: 'rain-edge-shift-mean', size: { width: Math.ceil(shift.width / 4), height: Math.ceil(shift.height / 4), unit: 1 }, format: 'rgba16float', textures: { src: shift }, wgsl: MEAN });
    gpu.recycle(shift);
    shift = next;
  }
  const vote = pass('rain-edge-vote', { depthMap: depth, range, behind, shift, ...(colours ? { colours } : {}) }, VOTE(step, reach, !!colours));
  let decided: { texture: GPUTexture } = vote;
  let held: ImageValue | null = null;
  if (memory && colours) {
    if (memory.key !== key) {
      held = pass('rain-edge-steady', { vote, colours, kept: { texture: memory.kept } }, STEADY, { known: memory.key === null ? 0 : 1 });
      const enc = gpu.device.createCommandEncoder({ label: 'rain edge keep' });
      enc.copyTextureToTexture({ texture: held.texture }, { texture: memory.kept }, [size.width, size.height]);
      gpu.device.queue.submit([enc.finish()]);
      memory.key = key;
    }
    decided = { texture: memory.kept };
  }
  const out = pass('rain-depth-clean', { depthMap: depth, range, vote, decided }, OUT, { turned });
  for (const t of [across, range, shift, vote, colours, held]) if (t) gpu.recycle(t);
  return out;
}
