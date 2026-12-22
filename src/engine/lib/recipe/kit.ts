/**
 * The building kit: windows, doors, walls with openings, roofs, stairs, awnings, railings and brickwork, made of plain closed prisms.
 * PURE. Everything stands centred on the origin with its front toward the camera (-z). A recipe part has one look, so what takes a
 * second colour (glass, shutters, a door's leaf, every other stripe) can be asked for alone.
 */
import type { EditMesh } from '../mesh-edit';
import { orient, slab, type P2 } from './shapes';

function together(all: EditMesh[]): EditMesh {
  const v: number[] = [];
  const f: number[][] = [];
  for (const m of all) {
    const base = v.length / 3;
    v.push(...m.v);
    for (const face of m.f) f.push(face.map((i) => i + base));
  }
  return { v, f };
}

/** A box by its two corners. */
function block(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): EditMesh {
  const v: number[] = [];
  for (let i = 0; i < 8; i++) v.push(i & 1 ? x1 : x0, i & 2 ? y1 : y0, i & 4 ? z1 : z0);
  return orient({ v, f: [[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]] });
}

const prism = (outline: P2[], z0: number, z1: number): EditMesh => {
  const m = slab(outline, z1 - z0);
  for (let i = 2; i < m.v.length; i += 3) m.v[i] += (z0 + z1) / 2;
  return m;
};

/** An opening w x h (a half circle on top with `arch`), `inset` inside it: counter-clockwise from the lower left. */
function opening(w: number, h: number, arch: boolean, inset: number): P2[] {
  const x = w / 2 - inset;
  const y = -h / 2 + inset;
  if (!arch) return [[-x, y], [x, y], [x, h / 2 - inset], [-x, h / 2 - inset]];
  const spring = h / 2 - w / 2;
  return [[-x, y], [x, y], ...Array.from({ length: 13 }, (_, i): P2 => [x * Math.cos((i / 12) * Math.PI), spring + x * Math.sin((i / 12) * Math.PI)])];
}

/** The band between an opening and the same one `t` inside it, one prism a side. */
function frame(w: number, h: number, arch: boolean, t: number, z0: number, z1: number): EditMesh[] {
  const a = opening(w, h, arch, 0);
  const b = opening(w, h, arch, t);
  return a.map((p, i) => {
    const j = (i + 1) % a.length;
    return prism([p, a[j], b[j], b[i]], z0, z1);
  });
}

export function window_(w: number, h: number, o: { d: number; cols: number; rows: number; sill: boolean; arch: boolean; shutters: number; glass: boolean }): EditMesh {
  const t = Math.min(w, h) * 0.08;
  const d = o.d;
  if (o.glass) return prism(opening(w, h, o.arch, t * 0.9), d * 0.1, d * 0.25);
  const all: EditMesh[] = [];
  if (o.shutters !== 2) {
    all.push(...frame(w, h, o.arch, t, -d / 2, d / 2));
    const top = o.arch ? h / 2 - w / 2 : h / 2 - t;
    const bar = t * 0.45;
    for (let i = 1; i < o.cols; i++) {
      const x = -w / 2 + (w * i) / o.cols;
      all.push(block(x - bar / 2, -h / 2 + t, -d * 0.2, x + bar / 2, o.arch ? top : h / 2 - t, d * 0.1));
    }
    for (let i = 1; i < o.rows; i++) {
      const y = -h / 2 + t + ((top + h / 2 - t) * i) / o.rows;
      all.push(block(-w / 2 + t, y - bar / 2, -d * 0.18, w / 2 - t, y + bar / 2, d * 0.08));
    }
    if (o.arch) all.push(block(-w / 2 + t, top - bar / 2, -d * 0.18, w / 2 - t, top + bar / 2, d * 0.08));
    if (o.sill) all.push(block(-w / 2 - t, -h / 2 - t, -d / 2 - t * 1.2, w / 2 + t, -h / 2, d / 2));
  }
  if (o.shutters) {
    const half = w / 2;
    const top = o.arch ? h / 2 - w / 2 : h / 2;
    for (const side of [-1, 1]) {
      const x0 = side < 0 ? -w / 2 - t * 0.5 - half : w / 2 + t * 0.5;
      all.push(block(x0, -h / 2, -d / 2, x0 + half, top, -d * 0.2));
      for (let i = 0; i < 7; i++) {
        const y = -h / 2 + t + ((top + h / 2 - 2 * t) * i) / 7;
        all.push(block(x0 + t * 0.6, y, -d * 0.75, x0 + half - t * 0.6, y + t * 0.55, -d / 2));
      }
    }
  }
  return together(all);
}

export function door(w: number, h: number, o: { d: number; arch: boolean; panels: number; only: number }): EditMesh {
  const t = w * 0.08;
  const d = o.d;
  const all: EditMesh[] = [];
  // only: 0 the whole door, 1 the leaf, 2 the frame
  if (o.only !== 1) all.push(...frame(w, h, o.arch, t, -d / 2, d / 2).slice(1));
  if (o.only !== 2) {
    all.push(prism(opening(w, h, o.arch, t * 0.9), -d * 0.1, d * 0.3));
    const usable = (o.arch ? h - w / 2 : h) - 2 * t;
    for (let i = 0; i < o.panels; i++) {
      const y0 = -h / 2 + t + (usable * i) / o.panels + t;
      const y1 = -h / 2 + t + (usable * (i + 1)) / o.panels - t * 0.5;
      if (y1 > y0) all.push(block(-w / 2 + 2.2 * t, y0, -d * 0.25, w / 2 - 2.2 * t, y1, -d * 0.1));
    }
    const knob = t * 0.6;
    all.push(block(w / 2 - 2 * t - knob, -h * 0.06, -d * 0.55, w / 2 - 2 * t + knob * 0.2, -h * 0.06 + knob * 1.2, -d * 0.1));
  }
  return together(all);
}

/** A wall w x h x d standing on y = 0, with rectangular openings given by their middle and size. */
export function wall(w: number, h: number, d: number, holes: { x: number; y: number; w: number; h: number }[]): EditMesh {
  const cuts = (low: number, high: number, at: number[]) => [...new Set([low, high, ...at.filter((v) => v > low && v < high)])].sort((a, b) => a - b);
  const xs = cuts(-w / 2, w / 2, holes.flatMap((q) => [q.x - q.w / 2, q.x + q.w / 2]));
  const ys = cuts(0, h, holes.flatMap((q) => [q.y - q.h / 2, q.y + q.h / 2]));
  const all: EditMesh[] = [];
  for (let j = 0; j + 1 < ys.length; j++) {
    const y = (ys[j] + ys[j + 1]) / 2;
    let from: number | null = null;
    for (let i = 0; i < xs.length; i++) {
      const x = (xs[i] + xs[i + 1]) / 2;
      const solid = i + 1 < xs.length && !holes.some((q) => Math.abs(x - q.x) < q.w / 2 && Math.abs(y - q.y) < q.h / 2);
      if (solid && from === null) from = xs[i];
      if (!solid && from !== null) {
        all.push(block(from, ys[j], -d / 2, xs[i], ys[j + 1], d / 2));
        from = null;
      }
    }
  }
  return together(all);
}

/** A roof over w x d, h high, standing on y = 0; the ridge runs along x. */
export function roof(kind: 'gable' | 'hip' | 'flat', w: number, d: number, h: number, overhang: number): EditMesh {
  const x = w / 2 + overhang;
  const z = d / 2 + overhang;
  if (kind === 'flat') {
    const t = Math.min(w, d) * 0.04;
    return together([block(-x, 0, -z, x, h * 0.4, z), block(-x, h * 0.4, -z, x, h, -z + t), block(-x, h * 0.4, z - t, x, h, z), block(-x, h * 0.4, -z + t, -x + t, h, z - t), block(x - t, h * 0.4, -z + t, x, h, z - t)]);
  }
  const ridge = kind === 'gable' ? x : Math.max(0.01 * x, x - z);
  const v = [-x, 0, -z, x, 0, -z, x, 0, z, -x, 0, z, -ridge, h, 0, ridge, h, 0];
  return orient({ v, f: [[0, 1, 2, 3], [0, 4, 5, 1], [2, 5, 4, 3], [0, 3, 4], [1, 5, 2]] });
}

/** n steps filling w x h x d, climbing away from the camera, standing on y = 0. */
export function stairs(n: number, w: number, h: number, d: number): EditMesh {
  return together(Array.from({ length: n }, (_, i) => block(-w / 2, 0, -d / 2 + (d * i) / n, w / 2, (h * (i + 1)) / n, -d / 2 + (d * (i + 1)) / n)));
}

/** A sloping canopy w wide, d out from the wall (at z = 0, toward -z), dropping h. `odd`: 0 all, 1 or 2 every other stripe. */
export function awning(w: number, d: number, h: number, stripes: number, odd: number): EditMesh {
  const t = h * 0.08;
  const all: EditMesh[] = [];
  for (let i = 0; i < stripes; i++) {
    if (odd && i % 2 !== odd - 1) continue;
    const [a, b] = [-w / 2 + (w * i) / stripes, -w / 2 + (w * (i + 1)) / stripes];
    // the sloped cloth, then the flap hanging at its front edge
    const v = [a, 0, 0, b, 0, 0, a, t, 0, b, t, 0, a, -h, -d, b, -h, -d, a, -h + t, -d, b, -h + t, -d];
    all.push(orient({ v, f: [[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]] }));
    all.push(block(a, -h * 1.35, -d - t, b, -h + t, -d));
  }
  return together(all);
}

/** A railing w long and h high standing on y = 0, along x. */
export function railing(w: number, h: number, posts: number): EditMesh {
  const t = h * 0.045;
  const all = [block(-w / 2 - t, h - t * 1.6, -t, w / 2 + t, h, t), block(-w / 2, h * 0.12, -t * 0.5, w / 2, h * 0.12 + t, t * 0.5)];
  for (let i = 0; i < posts; i++) {
    const x = -w / 2 + (w * i) / (posts - 1);
    const r = i === 0 || i === posts - 1 ? t : t * 0.45;
    all.push(block(x - r, 0, -r, x + r, h - t, r));
  }
  return together(all);
}

/** Brickwork w x h standing on y = 0: raised bricks in running bond on a sunk mortar face, d deep. */
export function bricks(w: number, h: number, d: number, rows: number, cols: number): EditMesh {
  const bh = h / rows;
  const bw = w / cols;
  const gap = Math.min(bh, bw) * 0.09;
  const all = [block(-w / 2, 0, -d / 2 + gap, w / 2, h, d / 2)];
  for (let j = 0; j < rows; j++) {
    const shift = j % 2 ? bw / 2 : 0;
    for (let i = 0; i <= cols; i++) {
      const a = Math.max(-w / 2, -w / 2 + i * bw - shift);
      const b = Math.min(w / 2, -w / 2 + (i + 1) * bw - shift);
      if (b - a > gap * 2) all.push(block(a + gap / 2, j * bh + gap / 2, -d / 2, b - gap / 2, (j + 1) * bh - gap / 2, -d / 2 + gap * 1.5));
    }
  }
  return together(all);
}
