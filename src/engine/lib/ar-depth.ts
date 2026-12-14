/**
 * The phone's depth picture as the World AR Camera's Depth output.
 *
 * The phone's depth sensing (WebXR depth) gives a small picture of how far each spot is, in metres measured ALONG THE VIEWING AXIS, in
 * its own cell layout (`normDepthBufferFromNormView` says how the camera picture maps onto it). The Depth output is the scene depth of
 * the 3D family (lib/depth.ts): the distance from the camera along each viewing ray, in scene units, alpha 1 where something was
 * measured. This file does the two steps that differ: resample into the camera picture's own layout (top-left origin, y down), and turn
 * axis distance into ray distance. The metres-to-scene-units factor is applied on the graphics card by the node (it knows the object's
 * size), so a frame of this grid is plain metres.
 */
import type { DepthMap } from './scan-data';
import type { Lens } from './xr-math';

/** Longest side of the grid handed to the graph: depth sensors are small (about 160 x 90) so nothing is lost. */
export const AR_DEPTH_MAX_SIDE = 160;
/** Nearer and further than this is noise, not a room (metres). */
const NEAR = 0.05;
const FAR = 25;

export interface ArDepthGrid {
  width: number;
  height: number;
  /** Row-major, first row = top of the camera picture. Metres along the viewing ray; 0 = not measured. */
  metres: Float32Array;
}

/** The grid size for a depth map: the camera picture's proportions (`aspect` = width / height), longest side at most AR_DEPTH_MAX_SIDE. */
export function arDepthSize(map: DepthMap, aspect: number): { width: number; height: number } {
  const a = aspect > 0 && Number.isFinite(aspect) ? aspect : map.width / Math.max(1, map.height);
  const long = Math.min(AR_DEPTH_MAX_SIDE, Math.max(map.width, map.height));
  return a >= 1 ? { width: long, height: Math.max(1, Math.round(long / a)) } : { width: Math.max(1, Math.round(long * a)), height: long };
}

/**
 * Resample `map` into the camera picture's layout and convert axis distance into ray distance. `lens` is the view's lens (focal terms
 * and offsets as in lib/xr-math.ts). The nearest cell is used (a linear blend would invent depths across an edge, and across the
 * cells that carry no measurement).
 */
export function arDepthGrid(map: DepthMap, lens: Lens, width: number, height: number): ArDepthGrid {
  const metres = new Float32Array(width * height);
  const m = map.normDepthBufferFromNormView;
  if (!(lens[0] > 1e-6) || !(lens[1] > 1e-6) || !(map.width > 0) || !(map.height > 0)) return { width, height, metres };
  for (let row = 0; row < height; row++) {
    const v = (row + 0.5) / height;
    const ndcY = 1 - 2 * v;
    const ty = (ndcY + lens[3]) / lens[1];
    for (let col = 0; col < width; col++) {
      const u = (col + 0.5) / width;
      const dx = m[0] * u + m[4] * v + m[12];
      const dy = m[1] * u + m[5] * v + m[13];
      const cx = Math.floor(dx * map.width);
      const cy = Math.floor(dy * map.height);
      if (cx < 0 || cy < 0 || cx >= map.width || cy >= map.height) continue;
      const raw = map.data[cy * map.width + cx];
      if (!raw) continue;
      const z = raw * map.rawValueToMeters;
      if (!(z > NEAR && z < FAR)) continue;
      const tx = (2 * u - 1 + lens[2]) / lens[0];
      metres[row * width + col] = z * Math.sqrt(1 + tx * tx + ty * ty);
    }
  }
  return { width, height, metres };
}
