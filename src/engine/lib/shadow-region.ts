/**
 * Where the 3D Scene's sharp shadows look ("Shadow detail: Sharp"): the part of the scene the camera is on, as a centre (the camera's
 * target, kept inside the scene's box) and a half size. The size comes from the view alone, never from the parts, so a moving part
 * does not refit anything, and it moves in steps (four per doubling) so a slow dolly does not crawl.
 */
import type { CameraValue } from '../types';

export interface ShadowRegion {
  center: [number, number, number];
  half: number;
}

/** Null for a fisheye or other projection without a plain view size: the whole-scene maps are used as they are. */
export function shadowRegion(cam: CameraValue, lo: readonly number[], hi: readonly number[], width: number, height: number): ShadowRegion | null {
  if (cam.projection !== 'perspective' && cam.projection !== 'orthographic') return null;
  const dist = Math.hypot(cam.position[0] - cam.target[0], cam.position[1] - cam.target[1], cam.position[2] - cam.target[2]);
  // half of the view's short side, at the target
  const h = cam.projection === 'orthographic' ? cam.orthoSize / 2 : dist * Math.tan((cam.fov * Math.PI) / 360);
  const long = (h * Math.max(width, height)) / Math.max(1, Math.min(width, height));
  const want = long * 1.1;
  if (!Number.isFinite(want) || want <= 0) return null;
  return {
    center: [0, 1, 2].map((r) => Math.min(hi[r], Math.max(lo[r], cam.target[r]))) as [number, number, number],
    half: 2 ** (Math.ceil(Math.log2(want) * 4) / 4),
  };
}

/** `centre` seen on the light's axis `a`, on whole texels: the map moves a texel at a time, so edges do not shimmer while the camera moves. */
export const snapToTexel = (center: readonly number[], a: readonly number[], texel: number): number =>
  Math.round((center[0] * a[0] + center[1] * a[1] + center[2] * a[2]) / texel) * texel;
