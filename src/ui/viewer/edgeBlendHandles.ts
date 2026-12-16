/** Pure maths for the Edge Blend lines on the picture (EdgeBlendOverlay.tsx). Percent = how far the zone reaches into the picture. */
export type BlendSide = 'left' | 'right' | 'top' | 'bottom';
export const BLEND_SIDES: BlendSide[] = ['left', 'right', 'top', 'bottom'];
export const BLEND_MAX = 100;
export const BLEND_STEP = 0.5;
/** Finger-sized grab tab on every line. */
export const TAB = 40;

const horizontal = (s: BlendSide) => s === 'left' || s === 'right';
const far = (s: BlendSide) => s === 'right' || s === 'bottom';

/** Where a side's line sits across the picture, 0..1 of its width (left, right) or height (top, bottom). 0 percent = on the picture edge. */
export function linePos(side: BlendSide, pct: number): number {
  const f = Math.min(BLEND_MAX, Math.max(0, pct)) / 100;
  return far(side) ? 1 - f : f;
}

/** The percent for a pointer position (0..1 of the picture across that side's axis), snapped to 0.5 and kept between 0 and 100. */
export function pctAt(side: BlendSide, pos: number): number {
  const raw = (far(side) ? 1 - pos : pos) * 100;
  const snapped = Math.round(raw / BLEND_STEP) * BLEND_STEP;
  return Math.min(BLEND_MAX, Math.max(0, snapped));
}

/** Tab nudged by an arrow key: the line moves the way the arrow points (so a right-hand line grows when you press Right). */
export function nudgedPct(side: BlendSide, pct: number, key: string, shift = false): number | null {
  const d = horizontal(side) ? (key === 'ArrowLeft' ? -1 : key === 'ArrowRight' ? 1 : 0) : key === 'ArrowUp' ? -1 : key === 'ArrowDown' ? 1 : 0;
  if (!d) return null;
  const step = shift ? 5 : BLEND_STEP;
  return Math.min(BLEND_MAX, Math.max(0, Math.round((pct + (far(side) ? -d : d) * step) / BLEND_STEP) * BLEND_STEP));
}

/**
 * The line nearest a pointer, if one is within `tol` screen pixels. `p` is the pointer in frame fractions (0..1 of the picture),
 * `w` and `h` the picture's size on screen. A line only counts along its own length (plus tol), so the corner of one side does not steal another's grab.
 */
export function hitLine(p: [number, number], w: number, h: number, pcts: Record<BlendSide, number>, tol: number): BlendSide | null {
  let best: BlendSide | null = null;
  let bestD = tol;
  for (const s of BLEND_SIDES) {
    const pos = linePos(s, pcts[s]);
    const across = horizontal(s) ? Math.abs(p[0] - pos) * w : Math.abs(p[1] - pos) * h;
    const along = horizontal(s) ? p[1] * h : p[0] * w;
    const len = horizontal(s) ? h : w;
    if (along < -tol || along > len + tol) continue;
    if (across <= bestD) { bestD = across; best = s; }
  }
  return best;
}
