/**
 * To Points, "Brighter parts more": points spread across a whole picture, more of them where the picture is bright (brightness x
 * transparency). Used as the place new points are born in "Flow through this picture", so the flow is thick on the bright parts of
 * the picture and thin on the dark. Pure and seeded (no GPU in `brightPointsFromPixels`).
 */
import { PICTURE_WIDTH, makePoints } from './points';
import { mulberry32 } from './prng';
import type { ImageValue, PointsValue } from '../types';

/** Points made per cell: a floor on dark parts, and this much more at full brightness. */
export const BRIGHT_FLOOR = 0.12;
export const BRIGHT_GAIN = 2.6;
/** Most points made (more would be thinned by the simulation anyway). */
export const BRIGHT_MAX = 600_000;

/** Brightness 0..1 of straight rgba8 pixel `s` (index of its first byte), transparency counted. */
export const pixelBrightness = (d: Uint8ClampedArray, s: number): number => ((0.2126 * d[s] + 0.7152 * d[s + 1] + 0.0722 * d[s + 2]) / 255) * (d[s + 3] / 255);

export function brightPointsFromPixels(data: Uint8ClampedArray, width: number, height: number, step: number): PointsValue {
  const st = Math.max(1, step);
  const unit = PICTURE_WIDTH / width;
  const cols = Math.ceil(width / st);
  const rows = Math.ceil(height / st);
  const rand = mulberry32(4242);
  const P: number[] = [];
  const Cd: number[] = [];
  const uv: number[] = [];
  for (let r = 0; r < rows && P.length / 3 < BRIGHT_MAX; r++) {
    for (let c = 0; c < cols; c++) {
      const cx = Math.min(width - 1, Math.floor(c * st + st / 2));
      const cy = Math.min(height - 1, Math.floor(r * st + st / 2));
      const s = (cy * width + cx) * 4;
      if (data[s + 3] === 0) continue;
      const e = BRIGHT_FLOOR + BRIGHT_GAIN * pixelBrightness(data, s);
      const n = Math.floor(e + rand());
      for (let k = 0; k < n; k++) {
        const px = c * st + rand() * st;
        const py = r * st + rand() * st;
        const ix = Math.min(width - 1, Math.floor(px));
        const iy = Math.min(height - 1, Math.floor(py));
        const q = (iy * width + ix) * 4;
        P.push((px - width / 2) * unit, (height / 2 - py) * unit, 0);
        Cd.push(data[q] / 255, data[q + 1] / 255, data[q + 2] / 255, data[q + 3] / 255);
        uv.push(px / width, py / height);
      }
    }
  }
  const n = P.length / 3;
  return makePoints(Float32Array.from(P), { Cd: { size: 4, data: Float32Array.from(Cd) }, size: { size: 1, data: new Float32Array(n).fill(st * unit) }, uv: { size: 2, data: Float32Array.from(uv) } }, { from: { kind: 'picture', width, height, step: st } });
}

export async function brightPointsFromPicture(gpu: { read(image: { texture: GPUTexture; width: number; height: number }, straight?: boolean): Promise<Uint8ClampedArray> }, image: ImageValue, step: number): Promise<PointsValue> {
  return brightPointsFromPixels(await gpu.read(image, true), image.width, image.height, step);
}
