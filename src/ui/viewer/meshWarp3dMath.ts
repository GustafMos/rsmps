/**
 * The maths behind the Mesh Warp 3D handles (MeshWarp3dOverlay.tsx). Pure: no DOM, no GPU.
 *
 * The cage is `Cage` from engine/lib/warp3d.ts (points x y z, order layer, row, column). The camera is the one the picture was drawn with
 * (the node's hidden `handles` output). Frame coordinates: 0..1 across the picture, y down; the projection is gizmoMath's, the same one
 * the 3D handles of the other nodes use.
 */
import { falloffWeights, type FalloffShape } from '../../engine/lib/falloff';
import { cageToParam, type Cage } from '../../engine/lib/warp3d';
import type { CameraValue } from '../../engine/types';
import { dragMove, lensOf, projectPoint, screenRadius, type Lens, type V3 } from './gizmoMath';

export type { V3, Lens };

/** One handle: where point `i` lands in the frame, how far from the camera it is, and whether the lens shows it at all. */
export interface Placed {
  x: number;
  y: number;
  depth: number;
  visible: boolean;
}

export const pointOf = (c: Pick<Cage, 'p'>, i: number): V3 => [c.p[i * 3], c.p[i * 3 + 1], c.p[i * 3 + 2]];
export const layerOf = (c: Pick<Cage, 'cols' | 'rows'>, i: number): number => Math.floor(i / (c.cols * c.rows));

/** Every cage point placed in the frame. */
export function placeCage(lens: Lens, c: Cage): Placed[] {
  const out: Placed[] = [];
  const n = c.cols * c.rows * c.layers;
  for (let i = 0; i < n; i++) {
    const q = projectPoint(lens, pointOf(c, i));
    out.push({ x: q.x, y: q.y, depth: q.depth, visible: q.visible && Number.isFinite(q.x) && Number.isFinite(q.y) });
  }
  return out;
}

/** The neighbour pairs the cage lines join: along each row, down each column and from layer to layer (point indexes). */
export function cagePairs(c: Pick<Cage, 'cols' | 'rows' | 'layers'>): [number, number][] {
  const out: [number, number][] = [];
  const at = (col: number, row: number, layer: number) => (layer * c.rows + row) * c.cols + col;
  for (let l = 0; l < c.layers; l++) {
    for (let r = 0; r < c.rows; r++) {
      for (let k = 0; k < c.cols; k++) {
        if (k + 1 < c.cols) out.push([at(k, r, l), at(k + 1, r, l)]);
        if (r + 1 < c.rows) out.push([at(k, r, l), at(k, r + 1, l)]);
        if (l + 1 < c.layers) out.push([at(k, r, l), at(k, r, l + 1)]);
      }
    }
  }
  return out;
}

/** The tap size of a handle in CSS px: as big as the gap to the nearest drawn neighbour allows, from `min` (20) up to `max` (40). */
export function handleSize(placed: readonly Placed[], pairs: readonly [number, number][], w: number, h: number, min = 20, max = 40): number {
  let best = Infinity;
  for (const [a, b] of pairs) {
    const p = placed[a];
    const q = placed[b];
    if (!p.visible || !q.visible) continue;
    const d = Math.hypot((p.x - q.x) * w, (p.y - q.y) * h);
    if (d > 0.5) best = Math.min(best, d); // two points on top of each other must not shrink every handle
  }
  return Math.max(min, Math.min(max, Number.isFinite(best) ? best : max));
}

/**
 * Drag in the view plane: the pointer went down at `grab` and is now at `now` (frame coordinates); the point keeps its offset from the
 * pointer and keeps its own depth. Null when the lens shows nothing there.
 */
export const moveInPlane = (lens: Lens, p0: V3, grab: { x: number; y: number }, now: { x: number; y: number }): V3 | null => dragMove(lens, p0, grab, now);

/** Scene units per frame pixel at a point (how far a drag of one pixel reaches at that depth). */
export function unitsPerPixel(lens: Lens, p: V3): number {
  const short = Math.min(lens.width, lens.height);
  const r = screenRadius(lens, p, 1) * short;
  return r > 1e-9 ? 1 / r : 0;
}

/**
 * Depth drag: the pointer went down at frame height `grabY` and is now at `nowY` (fractions of the frame height, y down). Dragging UP pushes
 * the point away along the camera's forward axis, dragging DOWN pulls it towards the camera; one frame pixel of drag = one frame pixel's worth of
 * scene units at the point's depth. Sideways movement is ignored.
 */
export function moveInDepth(lens: Lens, p0: V3, grabY: number, nowY: number): V3 {
  const dyPx = (nowY - grabY) * lens.height;
  const k = -dyPx * unitsPerPixel(lens, p0);
  return [p0[0] + lens.fwd[0] * k, p0[1] + lens.fwd[1] * k, p0[2] + lens.fwd[2] * k];
}

/** An arrow key: `dx` / `dy` frame pixels in the view plane (right, down), at the point's own depth. Null when not shown. */
export function nudgeInPlane(lens: Lens, p0: V3, dx: number, dy: number): V3 | null {
  const c = projectPoint(lens, p0);
  if (!c.visible) return null;
  return moveInPlane(lens, p0, { x: c.x, y: c.y }, { x: c.x + dx / lens.width, y: c.y + dy / lens.height });
}

/** The frame-pixel step of an arrow key: 1, or 10 with Shift. Null for any other key. */
export function arrowStep(key: string, shift: boolean): { dx: number; dy: number } | null {
  const s = shift ? 10 : 1;
  const dx = key === 'ArrowLeft' ? -s : key === 'ArrowRight' ? s : 0;
  const dy = key === 'ArrowUp' ? -s : key === 'ArrowDown' ? s : 0;
  return dx || dy ? { dx, dy } : null;
}

/**
 * The cage after dragging point `index` to `to`: that point goes fully, every other point by the move times its falloff weight (3D distances
 * between the points of `start`, the cage when the drag began, in scene units). `radius` 0 moves the one point only. Nothing is limited:
 * folding over itself is the point.
 */
export function displaceCage(start: Cage, index: number, to: V3, radius: number, shape: FalloffShape = 'smooth'): Cage {
  const n = start.cols * start.rows * start.layers;
  const from = pointOf(start, index);
  const d: V3 = [to[0] - from[0], to[1] - from[1], to[2] - from[2]];
  let w: number[] | null = null;
  if (radius > 0) {
    const pts: V3[] = [];
    for (let i = 0; i < n; i++) pts.push(pointOf(start, i));
    w = falloffWeights(shape, pts, index, radius);
  }
  const p = start.p.slice();
  for (let i = 0; i < n; i++) {
    const k = i === index ? 1 : w ? w[i] : 0;
    if (!k) continue;
    p[i * 3] += d[0] * k;
    p[i * 3 + 1] += d[1] * k;
    p[i * 3 + 2] += d[2] * k;
  }
  return { cols: start.cols, rows: start.rows, layers: start.layers, p };
}

/** The setting form of a cage: nested arrays rounded to 5 decimals. */
export const cageParam = (c: Cage): number[][][][] => cageToParam(c);

/** On-screen radius in CSS px of a falloff of `radius` scene units around `p`, for a picture shown `w` x `h` px. */
export function falloffPixels(lens: Lens, p: V3, radius: number, w: number, h: number): number {
  return screenRadius(lens, p, radius) * Math.min(w, h);
}

/** The same cage size (cols, rows, layers)? */
export const sameSize = (a: Pick<Cage, 'cols' | 'rows' | 'layers'>, b: Pick<Cage, 'cols' | 'rows' | 'layers'>): boolean => a.cols === b.cols && a.rows === b.rows && a.layers === b.layers;

/** The lens of the camera the picture was drawn with, at the frame size it was drawn at. */
export const lensFor = (cam: CameraValue, width: number, height: number): Lens => lensOf(cam, Math.max(1, width), Math.max(1, height));

/**
 * The camera to place handles with while Orbit view moves: when the picture was drawn through the work camera (its view fields are the
 * work camera's at that time), the handles follow the work camera as it is NOW, so they never lag behind the picture.
 */
export function liveCamera(drawn: CameraValue, orbitAtDraw: CameraValue | null, orbitNow: CameraValue | null, fields: (c: CameraValue) => Partial<CameraValue>): CameraValue {
  if (!orbitAtDraw || !orbitNow) return drawn;
  const a = fields(orbitAtDraw) as Record<string, unknown>;
  const d = drawn as unknown as Record<string, unknown>;
  const through = Object.keys(a).every((k) => JSON.stringify(a[k]) === JSON.stringify(d[k]));
  return through ? { ...drawn, ...fields(orbitNow) } : drawn;
}
