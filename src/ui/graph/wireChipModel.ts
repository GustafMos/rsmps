/** Pure helpers for the chip on a converting wire (0.9 wiring rulebook): which wires get one, where it sits, what its menu lists. */
import { conversionFor, conversionWay, isPixelWay, readsPerPixel, type ConversionWay } from '../../engine/conversions';
import type { SocketType } from '../../engine/types';
import type { MenuItem } from '../components/Menu';
import type { Pt } from './wireRoute';

export interface ChipInfo {
  chip: string;
  way: ConversionWay;
  ways: ConversionWay[];
  /** The way an absent `convert` means, when `ways` may leave it out. */
  base?: string;
}

/**
 * The chip for a wire whose ends are different kinds and that has a conversion; null for plain wires.
 * `perPixel` (picture or mask into a color): the slot's flag, false when it takes one color (`slotPerPixel`). The menu then offers "per
 * pixel" only where it means something, and the old default way only on wires that use it.
 */
export function chipFor(from: SocketType, to: SocketType, convert?: string, perPixel?: boolean | 'new'): ChipInfo | null {
  if (from === to) return null;
  const c = conversionFor(from, to);
  const way = conversionWay(from, to, convert);
  if (!c || !way) return null;
  if (to !== 'color') return { chip: way.chip, way, ways: c.ways };
  const old = c.ways[0];
  const oldPixels = perPixel === undefined || readsPerPixel(perPixel, old.id);
  const ways = c.ways
    .filter((w) => w.id === way.id || (isPixelWay(w.id) ? !!perPixel : w !== old || perPixel === undefined))
    .map((w) => (w === old && !oldPixels ? { ...w, chip: 'average color', describe: 'As saved: the one average color of the whole picture.' } : w));
  const shown = ways.find((w) => w.id === way.id)!;
  return { chip: shown.chip, way: shown, ways, base: old.id };
}

/** The point halfway along a polyline (by length). */
export function midpointOf(pts: readonly Pt[]): Pt {
  if (!pts.length) return { x: 0, y: 0 };
  let total = 0;
  for (let i = 1; i < pts.length; i++) total += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  let left = total / 2;
  for (let i = 1; i < pts.length; i++) {
    const seg = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    if (seg >= left && seg > 0) {
      const t = left / seg;
      return { x: pts[i - 1].x + (pts[i].x - pts[i - 1].x) * t, y: pts[i - 1].y + (pts[i].y - pts[i - 1].y) * t };
    }
    left -= seg;
  }
  return pts[pts.length - 1];
}

export interface WireMenuActions {
  setWay(edgeId: string, wayId: string | undefined): void;
  insertNode(edgeId: string, type: string, at: Pt): void;
  titleOf(type: string): string | undefined;
}

/** Menu rows: one per way (the current one ticked) and, for ways that have a tuning node, "Insert <title> here to tune it". */
export function wayMenuItems(info: ChipInfo, edgeId: string, at: Pt, act: WireMenuActions): MenuItem[] {
  const items: MenuItem[] = info.ways.map((w) => ({
    label: `${w.chip}: ${w.describe}`,
    checked: w.id === info.way.id,
    onClick: () => act.setWay(edgeId, w.id === (info.base ?? info.ways[0].id) ? undefined : w.id),
  }));
  const tune = info.way.insertNode;
  const title = tune ? act.titleOf(tune) : undefined;
  if (tune && title) items.push({ sep: true }, { label: `Insert ${title} here to tune it`, icon: 'plus', onClick: () => act.insertNode(edgeId, tune, at) });
  return items;
}
