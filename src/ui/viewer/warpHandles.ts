import { WARP_MAX, WARP_MIN, type Mesh, type Pt } from '../../engine/lib/warp';

/** Finger-sized handles: never smaller than this when there is room. */
export const TOUCH = 44;

export const clampPt = (p: Pt): Pt => [Math.min(WARP_MAX, Math.max(WARP_MIN, p[0])), Math.min(WARP_MAX, Math.max(WARP_MIN, p[1]))];

/** Rounded for storing in the project (4 decimals is far below a pixel). */
export const roundPt = (p: Pt): Pt => [Number(p[0].toFixed(4)), Number(p[1].toFixed(4))];

/** A pointer position on screen as a picture position (0..1 of the frame, may leave 0..1). */
export function toFrame(clientX: number, clientY: number, r: { left: number; top: number; width: number; height: number }): Pt {
  return [(clientX - r.left) / r.width, (clientY - r.top) / r.height];
}

/** An arrow key as a picture-pixel step: 1 pixel, 10 with Shift. Null for any other key. */
export function nudgeOf(key: string, shift: boolean, width: number, height: number): Pt | null {
  const step = shift ? 10 : 1;
  const dx = key === 'ArrowLeft' ? -1 : key === 'ArrowRight' ? 1 : 0;
  const dy = key === 'ArrowUp' ? -1 : key === 'ArrowDown' ? 1 : 0;
  if (!dx && !dy) return null;
  return [(dx * step) / Math.max(1, width), (dy * step) / Math.max(1, height)];
}

export const nudgePt = (p: Pt, by: Pt): Pt => roundPt(clampPt([p[0] + by[0], p[1] + by[1]]));

/** Size of the touch target of a mesh handle: as big as the gap to the nearest neighbour allows, from 20 up to 44 CSS px. */
export function meshHitSize(mesh: Mesh, w: number, h: number): number {
  let best = Infinity;
  for (let r = 0; r < mesh.length; r++) {
    for (let c = 0; c < mesh[r].length; c++) {
      const p = mesh[r][c];
      if (c + 1 < mesh[r].length) best = Math.min(best, Math.hypot((mesh[r][c + 1][0] - p[0]) * w, (mesh[r][c + 1][1] - p[1]) * h));
      if (r + 1 < mesh.length) best = Math.min(best, Math.hypot((mesh[r + 1][c][0] - p[0]) * w, (mesh[r + 1][c][1] - p[1]) * h));
    }
  }
  return Math.max(20, Math.min(TOUCH, Number.isFinite(best) ? best : TOUCH));
}
