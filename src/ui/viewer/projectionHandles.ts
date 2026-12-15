import { quadFromMesh, type Surface } from '../../engine/lib/projection-map';
import { meshFor, type Pt } from '../../engine/lib/warp';

/** The four outer corners of a surface (where another surface's corner may snap to). */
export function cornersOf(s: Surface): Pt[] {
  return s.kind === 'quad' ? s.corners : quadFromMesh(meshFor(s.mesh, s.cols, s.rows));
}

/**
 * Pulls a dragged point to a corner of another surface (both axes within `px` screen pixels), else to the frame edge (0 or 1) on each
 * axis that is close. `w`, `h`: the picture's size on screen in pixels.
 */
export function snapPoint(p: Pt, others: readonly Pt[], w: number, h: number, px = 8): Pt {
  let best: Pt | null = null;
  let bestD = px;
  for (const o of others) {
    const d = Math.hypot((o[0] - p[0]) * w, (o[1] - p[1]) * h);
    if (d <= bestD) { best = o; bestD = d; }
  }
  if (best) return [best[0], best[1]];
  const edge = (v: number, len: number) => (Math.abs(v * len) <= px ? 0 : Math.abs((v - 1) * len) <= px ? 1 : v);
  return [edge(p[0], w), edge(p[1], h)];
}

/** The surface moved by (dx, dy) of the frame: its corners and, for a mesh, every point. */
export function movedSurface(s: Surface, dx: number, dy: number): Surface {
  const mv = (p: Pt): Pt => [Number((p[0] + dx).toFixed(4)), Number((p[1] + dy).toFixed(4))];
  return { ...s, corners: s.corners.map(mv), mesh: s.mesh.length ? (s.mesh as Pt[][]).map((row) => row.map(mv)) : [] };
}
