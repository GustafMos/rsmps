/**
 * Where feet have stood and dragged (node `footprints`): each foot's place is looked at every STEP seconds from the start. A foot that is
 * down and still has left a print; one that moves while it is down drags. Nothing is remembered, so export and scrubbing agree.
 */
import type { Vec3 } from '../types';
import { flatMesh } from './flat-mesh';
import type { ParsedModel } from './gen-model';

export const STEP = 1 / 12;

export interface Mark {
  at: Vec3;
  /** Radians round the upright, 0 = toward +z. */
  yaw: number;
  kind: 'print' | 'drag';
  /** Length of a drag. */
  long: number;
}

export interface FootSettings {
  /** Size of the person the marks are of (1 = 1.75 m). */
  size: number;
  drag: boolean;
}

/** The marks of one foot from its places at 0, STEP, 2 STEP, ... `height(p)` = how far above the ground it is there. */
export function footMarks(places: readonly Vec3[], height: (p: Vec3) => number, s: FootSettings): Mark[] {
  if (places.length < 2) return [];
  const k = s.size;
  const heights = places.map(height);
  // the ankle is this high when the foot stands: the lowest it gets early on (a later lying body may rest lower)
  const rest = Math.max(0, Math.min(...heights.slice(0, Math.ceil(4 / STEP))));
  const marks: Mark[] = [];
  let yaw = 0;
  let down = false;
  let slid: Vec3[] = [];
  const endDrag = () => {
    if (slid.length >= 3) {
      for (let i = 1; i < slid.length; i++) {
        const a = slid[i - 1], b = slid[i];
        const long = Math.hypot(b[0] - a[0], b[2] - a[2]);
        if (long > 0.005 * k) marks.push({ at: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], yaw: Math.atan2(b[0] - a[0], b[2] - a[2]), kind: 'drag', long });
      }
    }
    slid = [];
  };
  for (let i = 1; i < places.length; i++) {
    const p = places[i], q = places[i - 1];
    const speed = Math.hypot(p[0] - q[0], p[2] - q[2]) / STEP;
    const low = heights[i] < rest + 0.035 * k;
    const still = speed < 0.3 * k;
    if (s.drag && !still && heights[i] < rest + 0.022 * k && heights[i - 1] < rest + 0.022 * k && speed < 2.5 * k) slid.push(...(slid.length ? [p] : [q, p]));
    else endDrag();
    if (low && still) {
      if (!down) {
        const before = places[Math.max(0, i - 4)];
        const dx = p[0] - before[0], dz = p[2] - before[2];
        if (Math.hypot(dx, dz) > 0.08 * k) yaw = Math.atan2(dx, dz);
        if (!marks.some((m) => m.kind === 'print' && Math.hypot(m.at[0] - p[0], m.at[2] - p[2]) < 0.17 * k)) marks.push({ at: p, yaw, kind: 'print', long: 0 });
      }
      down = true;
    } else if (!low || speed > 0.6 * k) down = false;
  }
  endDrag();
  // the first print had nothing behind it to point along: point it as the next one does
  const prints = marks.filter((m) => m.kind === 'print');
  if (prints.length > 1 && prints[0].yaw === 0) prints[0].yaw = prints[1].yaw;
  return marks;
}

/** An oval in the floor plane, round (cx, cz). */
function oval(pos: number[], idx: number[], cx: number, cz: number, rx: number, rz: number, sides = 10): void {
  const first = pos.length / 3;
  pos.push(cx, 0, cz);
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2;
    pos.push(cx + Math.cos(a) * rx, 0, cz + Math.sin(a) * rz);
    idx.push(first, first + 1 + ((i + 1) % sides), first + 1 + i);
  }
}

/** A boot's two dents, heel and sole, in metres, toe toward +z, the ankle at the origin. */
export function bootPrint(): ParsedModel {
  const pos: number[] = [];
  const idx: number[] = [];
  oval(pos, idx, 0, -0.035, 0.05, 0.05);
  oval(pos, idx, 0, 0.11, 0.064, 0.085);
  return flatMesh(pos, idx);
}

export function dragMesh(): ParsedModel {
  return flatMesh([-0.5, 0, -0.5, 0.5, 0, -0.5, 0.5, 0, 0.5, -0.5, 0, 0.5], [0, 2, 1, 0, 3, 2]);
}
