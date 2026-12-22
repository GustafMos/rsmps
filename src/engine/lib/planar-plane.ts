/**
 * What Planar Track stores and what its consumers read from it: pure helpers shared by the node, its panel and the handles on the picture.
 */
import { applyH, validCorners, type M3, type Pt } from './warp';

/** Where the quad of a new Planar Track sits: in the middle of the picture. Top-left, top-right, bottom-right, bottom-left. */
export const DEFAULT_PLANE_QUAD: readonly Pt[] = [[0.3, 0.3], [0.7, 0.3], [0.7, 0.7], [0.3, 0.7]];

export const planeQuad = (raw: unknown): Pt[] => validCorners(raw) ?? DEFAULT_PLANE_QUAD.map((p) => [p[0], p[1]] as Pt);

/** The stored 9 numbers of frame `f`. */
export const planeMatrix = (h: ArrayLike<number>, f: number): M3 => Array.from({ length: 9 }, (_, i) => h[f * 9 + i]) as M3;

/** Where the reference quad is in frame `f` of a stored track. */
export const planeCornersAt = (h: ArrayLike<number>, f: number, ref: readonly Pt[]): Pt[] => {
  const m = planeMatrix(h, f);
  return ref.map((p) => applyH(m, p));
};

/** The stored frame a play-head frame shows: round the loop when the project loops, else held at the ends. */
export const planeFrame = (frame: number, frames: number, loop: boolean): number => (loop ? ((frame % frames) + frames) % frames : Math.min(frames - 1, Math.max(0, frame)));

/** "240 frames, 3 uncertain, 1 lost", or null without a stored result. */
export function planeFacts(meta: Record<string, unknown>): string | null {
  const n = (k: string) => (typeof meta[k] === 'number' ? (meta[k] as number) : null);
  const frames = n('frames');
  if (frames === null) return null;
  return `${frames} frame${frames === 1 ? '' : 's'}, ${n('uncertain') ?? 0} uncertain, ${n('lost') ?? 0} lost`;
}
