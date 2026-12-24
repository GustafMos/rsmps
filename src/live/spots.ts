/**
 * Things in the live picture that can be clicked: which one is under a point (ImageValue.spots), and whether a press was a
 * tap or a drag. Pure.
 */
import type { Spot } from '../engine/types';

export type { Spot };

/** Is the point inside the four corners (quad = x0,y0 ... x3,y3 in order round the shape)? */
export function inQuad(quad: readonly number[], x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = 3; i < 4; j = i++) {
    const [ax, ay, bx, by] = [quad[i * 2], quad[i * 2 + 1], quad[j * 2], quad[j * 2 + 1]];
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
  }
  return inside;
}

/** The item of the topmost spot under the point (later spots lie on top), or -1. Point in 0..1 of the picture, top left origin. */
export function hitSpot(spots: readonly Spot[] | undefined, x: number, y: number): number {
  for (let i = (spots?.length ?? 0) - 1; i >= 0; i--) if (inQuad(spots![i].quad, x, y)) return spots![i].item;
  return -1;
}

/** A window point as 0..1 of a picture that covers its box (CSS object-fit: cover). */
export function coverPoint(x: number, y: number, box: { left: number; top: number; width: number; height: number }, width: number, height: number): { x: number; y: number } {
  const k = Math.max(box.width / Math.max(1, width), box.height / Math.max(1, height));
  const w = width * k || 1;
  const h = height * k || 1;
  return { x: (x - box.left - (box.width - w) / 2) / w, y: (y - box.top - (box.height - h) / 2) / h };
}

/** A short press that stayed put is a tap; anything else is a drag or a hold. `far` in CSS pixels, `ms` how long. */
export const isTap = (far: number, ms: number, slack = 9): boolean => far < slack && ms < 450;

export interface ItemBox {
  left: number;
  top: number;
  width: number;
  height: number;
  label?: string;
}

/** Where an item's picture stands in the window (the box round its topmost spot), for words that ride on it. */
export function itemBox(spots: readonly Spot[] | undefined, item: number, box: { left: number; top: number; width: number; height: number }, width: number, height: number): ItemBox | null {
  const spot = spots && [...spots].reverse().find((s) => s.item === item);
  if (!spot) return null;
  const k = Math.max(box.width / Math.max(1, width), box.height / Math.max(1, height));
  const w = width * k;
  const h = height * k;
  const xs = [0, 2, 4, 6].map((i) => box.left + (box.width - w) / 2 + spot.quad[i] * w);
  const ys = [1, 3, 5, 7].map((i) => box.top + (box.height - h) / 2 + spot.quad[i] * h);
  const left = Math.min(...xs);
  const top = Math.min(...ys);
  return { left, top, width: Math.max(...xs) - left, height: Math.max(...ys) - top, ...(spot.label ? { label: spot.label } : {}) };
}
