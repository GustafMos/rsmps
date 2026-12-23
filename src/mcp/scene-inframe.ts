/**
 * What each picture of a scene shows: the named top parts whose box falls in the camera's view, how much of the picture's width and
 * height they take and which edges cut them. So a caller that cannot look (or did not get the picture) still knows.
 */
import { partsBox } from '../engine/lib/place-parts';
import type { V3 } from '../engine/lib/mesh-edit';
import type { Built } from './scene-build';
import { framed, toScene, type Stage } from './scene-stage';
import type { SceneInput } from './scene-request';

/** Characters for all the lines together. */
const BUDGET = 290;
const NEAR = 0.02;

type Seen = { name: string; w: number; h: number; cut: string[]; around?: boolean };

/** The box's place in the picture (parts of it behind the camera are clipped off); null: none of it is in the picture. */
function onScreen(lo: V3, hi: V3, view: { position: V3; target: V3; fov: number }, aspect: number): Omit<Seen, 'name'> | null {
  const norm = (v: number[]) => v.map((x) => x / (Math.hypot(...v) || 1));
  const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const f = norm([0, 1, 2].map((i) => view.target[i] - view.position[i]));
  const right = Math.hypot(f[0], f[2]) < 1e-6 ? [1, 0, 0] : norm([f[2], 0, -f[0]]);
  const up = [f[1] * right[2] - f[2] * right[1], f[2] * right[0] - f[0] * right[2], f[0] * right[1] - f[1] * right[0]];
  const tan = Math.tan((view.fov * Math.PI) / 360);
  const corners = Array.from({ length: 8 }, (_, c) => {
    const p = [0, 1, 2].map((i) => (c & (1 << i) ? hi[i] : lo[i]) - view.position[i]);
    return [dot(p, right), dot(p, up), dot(p, f)];
  });
  const points = corners.filter((p) => p[2] >= NEAR);
  for (let a = 0; a < 8; a++)
    for (const bit of [1, 2, 4]) {
      const [p, q] = [corners[a], corners[a ^ bit]];
      if (p[2] >= NEAR && q[2] < NEAR) points.push([0, 1, 2].map((i) => p[i] + ((q[i] - p[i]) * (p[2] - NEAR)) / (p[2] - q[2])));
    }
  if (!points.length) return null;
  const xs = points.map((p) => p[0] / (p[2] * tan * aspect));
  const ys = points.map((p) => p[1] / (p[2] * tan));
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const w = (Math.min(1, x1) - Math.max(-1, x0)) / 2;
  const h = (Math.min(1, y1) - Math.max(-1, y0)) / 2;
  if (w <= 0 || h <= 0) return null;
  const cut = [x0 < -1.02 ? 'left' : '', x1 > 1.02 ? 'right' : '', y1 > 1.02 ? 'top' : '', y0 < -1.02 ? 'bottom' : ''].filter(Boolean);
  return { w, h, cut };
}

/** One short line per picture time. Ground (wide and flat) is left out unless there is nothing else. */
export function inFrame(input: SceneInput, tops: Built[], stage: Stage, times: number[], aspect: number): string[] {
  const all = framed(tops, input);
  const longest = Math.max(...[0, 1, 2].map((i) => all.max[i] - all.min[i]));
  const boxes = tops.flatMap((t) => {
    const box = !t.hidden && partsBox(t.parts);
    if (!box) return [];
    const size = [0, 1, 2].map((i) => box.max[i] - box.min[i]);
    const wide = Math.max(size[0], size[2]);
    const ground = !!input.parts[t.name]?.terrain || (size[1] < wide * 0.1 && wide > longest * 0.5);
    return [{ name: t.name, land: !!input.parts[t.name]?.terrain, lo: toScene(stage.world, box.min as V3), hi: toScene(stage.world, box.max as V3), ground }];
  });
  const things = boxes.some((b) => !b.ground) ? boxes.filter((b) => !b.ground) : boxes;
  const shots = times.map((time) => {
    const view = stage.view(time);
    const seen: Seen[] = [];
    const out: string[] = [];
    for (const b of things) {
      const by = stage.moved(b.name, time);
      const got = onScreen(b.lo.map((v, i) => v + by[i]) as V3, b.hi.map((v, i) => v + by[i]) as V3, view, aspect);
      // its box reaching all over the picture says nothing about its size: land, or cliffs on both sides of the view
      if (got) seen.push({ name: b.name, ...got, around: got.w >= 0.99 && (got.h >= 0.75 || b.land) });
      else out.push(b.name);
    }
    // what surrounds the view comes after the things in it
    seen.sort((x, y) => Number(!!x.around) - Number(!!y.around) || y.w * y.h - x.w * x.h);
    return { time, seen, out };
  });
  const each = Math.floor(BUDGET / Math.max(1, shots.length));
  return shots.map(({ time, seen, out }) => {
    const head = `In frame at ${Math.round(time * 100) / 100} s (% of width x height): `;
    const items = seen.map((s) => s.around ? `${s.name} around` : `${s.name} ${Math.max(1, Math.round(s.w * 100))}x${Math.max(1, Math.round(s.h * 100))}${s.cut.length ? ` cut ${s.cut.join('+')}` : ''}`);
    const missing = out.length ? `; not in: ${out.slice(0, 3).join(', ')}${out.length > 3 ? ` +${out.length - 3}` : ''}` : '';
    let n = items.length;
    const line = () => head + (items.slice(0, n).join(', ') || 'nothing') + (n < items.length ? ` +${items.length - n} more` : '') + missing;
    while (n > 1 && line().length > each) n--;
    return line();
  });
}
