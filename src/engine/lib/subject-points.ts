/**
 * The list behind Subject Points: where the subject is in each picture, as text "0.53 0.27, 0.22 0.42, -, ...".
 * One entry per picture, from the left and from the top (0..1); "-" (or anything unreadable) = not set. Pure.
 */
import { wrapIndex } from '../nodes/input/media-pick.node';

export type Point = [number, number];

/** What a picture without a point gets. */
export const MIDDLE: Point = [0.5, 0.45];

/** The most pictures a list holds (a tap far past the end must not build a huge list). */
export const MAX_POINTS = 1000;

const clamp = (v: number): number => Math.min(1, Math.max(0, v));
const NUMBER = /[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi;

/** Entry per picture, `null` where not set. Also reads "[[0.1, 0.2], [0.3, 0.4]]". */
export function parsePoints(text: unknown): (Point | null)[] {
  if (typeof text !== 'string' || !text.trim()) return [];
  const parts = text.includes('[') ? (text.match(/\[[^[\]]*\]/g) ?? []) : text.split(/[,;\n]/);
  if (!text.includes('[')) while (parts.length && !parts[parts.length - 1].trim()) parts.pop();
  return parts.slice(0, MAX_POINTS).map((part) => {
    const n = (part.match(NUMBER) ?? []).map(Number);
    return n.length >= 2 && Number.isFinite(n[0]) && Number.isFinite(n[1]) ? [clamp(n[0]), clamp(n[1])] : null;
  });
}

export const formatPoints = (list: readonly (Point | null)[]): string => list.map((p) => (p ? `${p[0]} ${p[1]}` : '-')).join(', ');

/** How many pictures there are: the Pictures setting, or the length of the list. */
export const totalOf = (list: readonly unknown[], count: number): number => (count >= 1 ? Math.min(MAX_POINTS, Math.floor(count)) : list.length);

/** The entry `index` reads, wrapped like Media Switcher wraps its files. */
export function slotOf(list: readonly unknown[], index: number, count: number): number {
  const n = totalOf(list, count);
  return n ? wrapIndex(index, n) : 0;
}

/**
 * The entry a tap writes while the node is at `index`. Without a Pictures number the list is still growing, so a picture past its
 * end gets its own new entry instead of wrapping onto an earlier one.
 */
export function editSlot(list: readonly unknown[], index: number, count: number): number {
  if (count >= 1) return slotOf(list, index, count);
  const i = wrapIndex(index, MAX_POINTS);
  return index >= -1e-6 || !Number.isFinite(index) ? i : wrapIndex(index, Math.max(1, list.length));
}

export const pointAt = (list: readonly (Point | null)[], slot: number): Point => list[slot] ?? MIDDLE;

/** The text with entry `slot` set (the gap before it filled with "-"). */
export function setPoint(text: string, slot: number, point: Point): string {
  const list = parsePoints(text);
  while (list.length < slot) list.push(null);
  list[slot] = [clamp(point[0]), clamp(point[1])];
  return formatPoints(list);
}

export function setCount(list: readonly (Point | null)[], total: number): number {
  return list.slice(0, total).filter(Boolean).length;
}

/**
 * The point under the finger: `client` in screen pixels, `rect` the picture on screen, `grab` how far (screen px) the handle's
 * centre was from the finger when it was taken hold of. Three decimals.
 */
export function dragPoint(client: { x: number; y: number }, rect: { left: number; top: number; width: number; height: number }, grab: { x: number; y: number } = { x: 0, y: 0 }): Point {
  const at = (v: number) => Math.round(clamp(v) * 1000) / 1000;
  return [at((client.x + grab.x - rect.left) / (rect.width || 1)), at((client.y + grab.y - rect.top) / (rect.height || 1))];
}
