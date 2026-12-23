/**
 * Runs the wiring rulebook (conversions.ts): `runConversion(wayId, value, env)` turns a wired value into the kind the other end wants.
 * KERNEL file. One runner per way id; the evaluator (engine.ts) calls this for every wire whose two ends are different kinds and keeps
 * the result per (upstream result key, port, way id), so a still picture is not re-averaged every frame.
 */
import type { ConvertEnv, ConvertRunner } from './conversions';
import type { ImageValue, NodeGpu, SurfaceMaskTerm, SurfaceMaskValue } from './types';
import { pictureToAutoMask, pictureToMask, type PictureChannel } from './lib/image-to-mask';
import { POINTS_RUNNERS } from './lib/points-convert';
import { MASK_DEFAULTS } from './lib/surface-mask';

/** A color that must become a flat picture the size of the canvas; the evaluator makes it inside its GPU scope (it knows the canvas). */
export interface PendingColor {
  pendingColor: number[];
}
export const isPendingColor = (v: unknown): v is PendingColor => !!v && typeof v === 'object' && 'pendingColor' in (v as object) && !('texture' in (v as object));

/** Diagnostic / tests: how many GPU reductions ran. */
export const conversionStats = { reductions: 0 };

/**
 * The average color of a picture (straight RGBA 0..1; premultiplied texels averaged, then un-premultiplied, alpha averaged too).
 * One GPU pass down to 16x16 (each texel averages a grid of linear samples), one small read back.
 */
export async function averageColor(img: ImageValue, env: ConvertEnv): Promise<number[]> {
  env.gpu.begin('color-average');
  try {
    return await reduceColor(env.gpu, img);
  } finally {
    env.gpu.end();
  }
}

/** The reduction itself, for a caller that already owns a GPU scope (a node's render). */
export async function reduceColor(gpu: Pick<NodeGpu, 'pass' | 'read'>, img: ImageValue): Promise<number[]> {
  conversionStats.reductions++;
  const N = 16;
  const sum = [0, 0, 0, 0];
  const small = gpu.pass({
    label: 'color-average',
    size: { width: N, height: N },
    textures: { src: img },
    uniforms: { nx: Math.min(16, Math.max(1, Math.ceil(img.width / N))), ny: Math.min(16, Math.max(1, Math.ceil(img.height / N))) },
    wgsl: /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let nx = i32(u.nx);
  let ny = i32(u.ny);
  let cell = floor(uv * 16.0);
  var acc = vec4f(0.0);
  for (var j = 0; j < ny; j++) {
    for (var i = 0; i < nx; i++) {
      let sub = (vec2f(f32(i), f32(j)) + 0.5) / vec2f(f32(nx), f32(ny));
      acc += textureSampleLevel(src, smp, (cell + sub) / 16.0, 0.0);
    }
  }
  return acc / f32(nx * ny);
}`,
  });
  const data = await gpu.read(small, false);
  for (let i = 0; i < data.length; i += 4) for (let c = 0; c < 4; c++) sum[c] += data[i + c] / 255;
  const a = sum[3];
  return a > 1e-6 ? [sum[0] / a, sum[1] / a, sum[2] / a, a / (N * N)] : [0, 0, 0, 0];
}

/** A mask seen as a picture (same texture, tagged as an image). */
const maskAsPicture = (v: unknown): ImageValue => ({ ...(v as object), kind: 'image' }) as ImageValue;

/** A picture's brightness, see-through part, red, green or blue as a mask (the same pixels as the Image to Mask node). Holds a texture: made fresh in the receiver's scope. */
const channelMask = (ch: PictureChannel): ConvertRunner => (v, env) => pictureToMask(env.gpu.facade() as NodeGpu, v as ImageValue, ch);

/**
 * A painted picture as one rule of a surface mask: white is on, black is off and mid grey is half. With no raggedness the sum is a
 * smooth step around one threshold with half width `0.02 + 0.4 * softness`, so the strength below puts that threshold at 0.5.
 */
export const paintedTerm = (picture: ImageValue): SurfaceMaskTerm => {
  const softness = 0.3;
  const half = 0.02 + 0.4 * softness;
  return { ...MASK_DEFAULTS, where: 'picture', strength: (0.5 + half) / 0.98, breakup: 0, softness, picture };
};
const paintedSurface = (picture: ImageValue): SurfaceMaskValue => ({ kind: 'surfaceMask', terms: [paintedTerm(picture)] });

const averageOfPicture: ConvertRunner = (v, env) => averageColor(v as ImageValue, env);
const averageOfMask: ConvertRunner = (v, env) => averageColor(maskAsPicture(v), env);

/** Way id -> runner. Points ways come from lib/points-convert.ts. */
export const RUNNERS: Record<string, ConvertRunner> = {
  'mask-picture': (v) => maskAsPicture(v),
  'painted-surface': (v) => paintedSurface(maskAsPicture(v)),
  'picture-surface': (v) => paintedSurface(v as ImageValue),
  'picture-brightness': channelMask('luma'),
  'picture-auto': (v, env) => pictureToAutoMask(env.gpu.facade() as NodeGpu, v as ImageValue),
  'picture-alpha': channelMask('alpha'),
  'picture-red': channelMask('r'),
  'picture-green': channelMask('g'),
  'picture-blue': channelMask('b'),
  // The default "picture → colors" way: per-pixel use is the evaluator's business (a perPixel color param takes the picture itself); everywhere else it is the average.
  'picture-colors': averageOfPicture,
  'average-color': averageOfPicture,
  // the per-pixel ways: the evaluator hands the picture over itself; a slot that cannot read per pixel gets the average
  'picture-pixels': averageOfPicture,
  'mask-pixels': averageOfMask,
  'mask-colors': averageOfMask,
  'mask-average-color': averageOfMask,
  'color-layer': (v): PendingColor => ({ pendingColor: v as number[] }),
  ...POINTS_RUNNERS,
};

export function runConversion(wayId: string, value: unknown, env: ConvertEnv): unknown | Promise<unknown> {
  const run = RUNNERS[wayId];
  if (!run) throw new Error(`No converter for way "${wayId}"`);
  return run(value, env);
}
