/**
 * The shapes and deformers for organic and landscape things: sheet, loft, blob, ground, bump, bend, curl, taper, twist. PURE and
 * deterministic (our own hashed noise), and bounded by their own detail numbers. Engine space: y up.
 */
import { compact, faceNormal, type EditMesh, type V3 } from '../mesh-edit';
import { add, cross, dot, len, mul, sub, unit } from '../mesh-tools-util';
import { orient, type P2 } from './shapes';

const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

// ---- noise -----------------------------------------------------------------------------------------------------------------

function hash(x: number, y: number, z: number, seed: number): number {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 1274126177) + Math.imul(seed, 1103515245);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Smooth value noise, -1..1. */
function noise(x: number, y: number, z: number, seed: number): number {
  const [i, j, k] = [Math.floor(x), Math.floor(y), Math.floor(z)];
  const fade = (t: number) => t * t * (3 - 2 * t);
  const [u, v, w] = [fade(x - i), fade(y - j), fade(z - k)];
  const c = (a: number, b: number, d: number) => hash(i + a, j + b, k + d, seed);
  const low = mix(mix(c(0, 0, 0), c(1, 0, 0), u), mix(c(0, 1, 0), c(1, 1, 0), u), v);
  const high = mix(mix(c(0, 0, 1), c(1, 0, 1), u), mix(c(0, 1, 1), c(1, 1, 1), u), v);
  return mix(low, high, w) * 2 - 1;
}

/** Several sizes of noise added up, about -1..1. Ridged: sharp crests where the noise crosses zero. */
function fbm(x: number, y: number, z: number, seed: number, octaves: number, ridged = false): number {
  let sum = 0;
  let total = 0;
  for (let o = 0, a = 1, f = 1; o < octaves; o++, a *= 0.5, f *= 2.03) {
    const n = noise(x * f, y * f, z * f, seed + o * 17);
    sum += a * (ridged ? (1 - Math.abs(n)) ** 2 * 2 - 1 : n);
    total += a;
  }
  return sum / total;
}

// ---- sheet -----------------------------------------------------------------------------------------------------------------

/**
 * A slab lying flat in XZ (outline x stays x, outline y becomes z), cut into a fine grid so it can bend. `detail` cells along the
 * longer side, at least 8 along the other.
 */
export function sheet(outline: P2[], thickness: number, detail: number): EditMesh {
  const pts = outline.map((p): P2 => [p[0], p[1]]);
  const lo = [Math.min(...pts.map((p) => p[0])), Math.min(...pts.map((p) => p[1]))];
  const hi = [Math.max(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[1]))];
  const long = Math.max(hi[0] - lo[0], hi[1] - lo[1]);
  let pieces: number[][] = [pts.map((_, i) => i)];
  for (const axis of [0, 1] as const) {
    const span = hi[axis] - lo[axis];
    const cells = Math.min(detail, Math.max(8, Math.round((detail * span) / long)));
    for (let k = 1; k < cells; k++) {
      let c = lo[axis] + (span * k) / cells;
      // a line through a corner would cut badly: step a hair aside
      while (pts.some((p) => Math.abs(p[axis] - c) < span * 1e-6)) c += span * 3e-6;
      pieces = splitAll(pts, pieces, axis, c);
    }
  }
  const n = pts.length;
  const v: number[] = [];
  for (const y of [thickness / 2, -thickness / 2]) for (const [x, z] of pts) v.push(x, y, z);
  const f: number[][] = [];
  const edges = new Set(pieces.flatMap((p) => p.map((a, i) => `${a}>${p[(i + 1) % p.length]}`)));
  for (const p of pieces) {
    f.push(p.slice());
    f.push(p.map((i) => i + n).reverse());
    p.forEach((a, i) => {
      const b = p[(i + 1) % p.length];
      if (!edges.has(`${b}>${a}`)) f.push([b, a, a + n, b + n]);
    });
  }
  return orient(compact({ v, f }).mesh);
}

/** Cut every polygon (point numbers into `pts`, which grows) along the line `axis` = c. Neighbours get the same new points. */
function splitAll(pts: P2[], pieces: number[][], axis: 0 | 1, c: number): number[][] {
  const made = new Map<string, number>();
  const crossing = (a: number, b: number): number => {
    const [i, j] = a < b ? [a, b] : [b, a];
    let id = made.get(`${i},${j}`);
    if (id === undefined) {
      const t = (c - pts[i][axis]) / (pts[j][axis] - pts[i][axis]);
      const p: P2 = [mix(pts[i][0], pts[j][0], t), mix(pts[i][1], pts[j][1], t)];
      p[axis] = c;
      id = pts.push(p) - 1;
      made.set(`${i},${j}`, id);
    }
    return id;
  };
  const out: number[][] = [];
  for (const poly of pieces) {
    const side = poly.map((i) => pts[i][axis] > c);
    if (side.every((s) => s === side[0])) {
      out.push(poly);
      continue;
    }
    const ring: { id: number; cut: boolean }[] = [];
    poly.forEach((a, i) => {
      ring.push({ id: a, cut: false });
      if (side[i] !== side[(i + 1) % poly.length]) ring.push({ id: crossing(a, poly[(i + 1) % poly.length]), cut: true });
    });
    // along the line the inside runs between the 1st and 2nd crossing, the 3rd and 4th...
    const cuts = ring.map((_, i) => i).filter((i) => ring[i].cut).sort((a, b) => pts[ring[a].id][1 - axis] - pts[ring[b].id][1 - axis]);
    const partner = new Map<number, number>();
    for (let i = 0; i + 1 < cuts.length; i += 2) partner.set(cuts[i], cuts[i + 1]).set(cuts[i + 1], cuts[i]);
    const seen = new Set<number>();
    for (let start = 0; start < ring.length; start++) {
      if (ring[start].cut || seen.has(start)) continue;
      const piece: number[] = [];
      let at = start;
      do {
        seen.add(at);
        piece.push(ring[at].id);
        const next = (at + 1) % ring.length;
        if (ring[next].cut) {
          const back = partner.get(next)!;
          piece.push(ring[next].id, ring[back].id);
          at = (back + 1) % ring.length;
        } else at = next;
      } while (!seen.has(at));
      if (piece.length > 2) out.push(piece);
    }
  }
  return out;
}

// ---- loft ------------------------------------------------------------------------------------------------------------------

/** A solid through outlines (lying in XZ) at rising heights. Every outline is walked the same way, so corners stay corners. */
export function loft(layers: { outline: P2[]; y: number }[]): EditMesh {
  const walks = layers.map(({ outline }) => {
    const at = [0];
    outline.forEach((p, i) => at.push(at[i] + Math.hypot(outline[(i + 1) % outline.length][0] - p[0], outline[(i + 1) % outline.length][1] - p[1])));
    const total = at[outline.length];
    // begin where a ray from the middle towards +x leaves the outline, so the layers line up
    const cx = outline.reduce((s, p) => s + p[0], 0) / outline.length;
    const cy = outline.reduce((s, p) => s + p[1], 0) / outline.length;
    let start = 0;
    let far = -Infinity;
    outline.forEach((a, i) => {
      const b = outline[(i + 1) % outline.length];
      if (a[1] > cy === b[1] > cy) return;
      const t = (cy - a[1]) / (b[1] - a[1]);
      const x = mix(a[0], b[0], t);
      if (x > cx && x > far) (far = x), (start = at[i] + (at[i + 1] - at[i]) * t);
    });
    const point = (share: number): P2 => {
      const s = (start + share * total) % total;
      let i = 0;
      while (i + 1 < outline.length && at[i + 1] <= s) i++;
      const t = (s - at[i]) / (at[i + 1] - at[i] || 1);
      const a = outline[i];
      const b = outline[(i + 1) % outline.length];
      return [mix(a[0], b[0], t), mix(a[1], b[1], t)];
    };
    return { point, corners: outline.map((_, i) => (((at[i] - start) / total) % 1 + 1) % 1) };
  });
  const all = [...Array.from({ length: 32 }, (_, i) => i / 32), ...walks.flatMap((w) => w.corners)].sort((a, b) => a - b);
  const shares: number[] = [];
  for (const s of all) if (s < 1 - 2e-3 && (!shares.length || s - shares[shares.length - 1] > 2e-3)) shares.push(s);
  const n = shares.length;
  const v: number[] = [];
  layers.forEach(({ y }, l) => shares.forEach((s) => {
    const [x, z] = walks[l].point(s);
    v.push(x, y, z);
  }));
  const f: number[][] = [];
  for (let l = 0; l + 1 < layers.length; l++) {
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      f.push([l * n + i, l * n + j, (l + 1) * n + j, (l + 1) * n + i]);
    }
  }
  f.push(Array.from({ length: n }, (_, i) => n - 1 - i));
  f.push(Array.from({ length: n }, (_, i) => (layers.length - 1) * n + i));
  return orient({ v, f });
}

// ---- blob ------------------------------------------------------------------------------------------------------------------

export interface Ball {
  c: V3;
  r: number;
}

/** Smooth union of balls as one closed skin: marching tetrahedra on a grid of `detail` cells, then settled onto the surface. */
export function blob(balls: Ball[], blend: number, detail: number): EditMesh {
  const k = blend * (balls.reduce((s, b) => s + b.r, 0) / balls.length);
  const field = (x: number, y: number, z: number): number => {
    let d = Infinity;
    for (const b of balls) {
      const e = Math.hypot(x - b.c[0], y - b.c[1], z - b.c[2]) - b.r;
      const h = k > 0 && d < Infinity ? Math.max(k - Math.abs(d - e), 0) / k : 0;
      d = Math.min(d, e) - (h * h * k) / 4;
    }
    return d;
  };
  const min = [0, 1, 2].map((a) => Math.min(...balls.map((b) => b.c[a] - b.r)) - k / 2);
  const max = [0, 1, 2].map((a) => Math.max(...balls.map((b) => b.c[a] + b.r)) + k / 2);
  const cell = Math.max(...[0, 1, 2].map((a) => max[a] - min[a])) / detail;
  const count = [0, 1, 2].map((a) => Math.ceil((max[a] - min[a]) / cell) + 3);
  const [nx, ny, nz] = count;
  const origin = min.map((m) => m - cell * 1.13);
  const at = (i: number): V3 => [origin[0] + (i % nx) * cell, origin[1] + (Math.floor(i / nx) % ny) * cell, origin[2] + Math.floor(i / (nx * ny)) * cell];
  const values = new Float64Array(nx * ny * nz);
  for (let i = 0; i < values.length; i++) values[i] = field(...at(i));
  const v: number[] = [];
  const onEdge = new Map<number, number>();
  const vertex = (a: number, b: number): number => {
    const [i, j] = a < b ? [a, b] : [b, a];
    const key = i * values.length + j;
    let id = onEdge.get(key);
    if (id === undefined) {
      const t = clamp(values[i] / (values[i] - values[j]), 0.08, 0.92);
      const p = at(i);
      const q = at(j);
      id = v.push(mix(p[0], q[0], t), mix(p[1], q[1], t), mix(p[2], q[2], t)) / 3 - 1;
      onEdge.set(key, id);
    }
    return id;
  };
  const f: number[][] = [];
  const point = (i: number): V3 => [v[i * 3], v[i * 3 + 1], v[i * 3 + 2]];
  const face = (tri: number[], out: V3) => {
    const [a, b, c] = tri.map(point);
    f.push(dot(cross(sub(b, a), sub(c, a)), out) < 0 ? [tri[0], tri[2], tri[1]] : tri);
  };
  // the six tetrahedra round a cell's long diagonal, the same in every cell, so neighbours meet exactly
  const step = [1, nx, nx * ny];
  const orders = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
  for (let z = 0; z + 1 < nz; z++) {
    for (let y = 0; y + 1 < ny; y++) {
      for (let x = 0; x + 1 < nx; x++) {
        const base = x + nx * (y + ny * z);
        for (const o of orders) {
          const tet = [base, base + step[o[0]], base + step[o[0]] + step[o[1]], base + step[0] + step[1] + step[2]];
          const inside = tet.filter((i) => values[i] < 0);
          const outside = tet.filter((i) => values[i] >= 0);
          if (!inside.length || !outside.length) continue;
          const mean = (ids: number[]): V3 => mul(ids.reduce((s, i) => add(s, at(i)), [0, 0, 0] as V3), 1 / ids.length);
          const out = sub(mean(outside), mean(inside));
          if (inside.length === 1) face(outside.map((o2) => vertex(inside[0], o2)), out);
          else if (outside.length === 1) face(inside.map((i2) => vertex(outside[0], i2)), out);
          else {
            const q = [vertex(inside[0], outside[0]), vertex(inside[0], outside[1]), vertex(inside[1], outside[1]), vertex(inside[1], outside[0])];
            face([q[0], q[1], q[2]], out);
            face([q[0], q[2], q[3]], out);
          }
        }
      }
    }
  }
  settle(v, f, field, cell);
  return orient(compact({ v, f }).mesh);
}

/** Even out the marching triangles: move each point to the middle of its neighbours, then back onto the surface. */
function settle(v: number[], f: number[][], field: (x: number, y: number, z: number) => number, cell: number): void {
  const near: Set<number>[] = Array.from({ length: v.length / 3 }, () => new Set());
  for (const t of f) t.forEach((a, i) => (near[a].add(t[(i + 1) % t.length]), near[t[(i + 1) % t.length]].add(a)));
  const e = cell * 0.1;
  for (let pass = 0; pass < 3; pass++) {
    const old = v.slice();
    near.forEach((ns, i) => {
      if (!ns.size) return;
      const p = [0, 1, 2].map((a) => [...ns].reduce((s, j) => s + old[j * 3 + a], 0) / ns.size) as V3;
      for (let n = 0; n < 2; n++) {
        const d = field(...p);
        const g: V3 = [field(p[0] + e, p[1], p[2]) - d, field(p[0], p[1] + e, p[2]) - d, field(p[0], p[1], p[2] + e) - d];
        const l = dot(g, g);
        if (l < 1e-18) break;
        for (let a = 0; a < 3; a++) p[a] -= (d * g[a] * e) / l;
      }
      for (let a = 0; a < 3; a++) v[i * 3 + a] = p[a];
    });
  }
}

// ---- ground ----------------------------------------------------------------------------------------------------------------

export interface GroundOptions {
  detail: number;
  height: number;
  scale: number;
  seed: number;
  cliff: number;
  edge: number;
}

/**
 * A block of landscape with a flat bottom. Hills and ridges of about 0.2 x the shorter side x `height`; `scale` sizes the features.
 * `edge` puts the sea level at y = 0 and sinks the rim under it along a ragged coast; `cliff` makes that coast a sheer, ledged face
 * and steps the hills into strata.
 */
export function ground(w: number, d: number, o: GroundOptions): EditMesh {
  const short = Math.min(w, d);
  const tall = short * 0.2 * o.height;
  const f0 = 3 / (Math.max(w, d) * o.scale);
  const long = Math.max(w, d);
  const nx = Math.max(4, Math.round((o.detail * w) / long));
  const nz = Math.max(4, Math.round((o.detail * d) / long));
  const cell = long / o.detail;
  const seed = o.seed * 101;
  const height = (x: number, z: number): number => {
    const u = x * f0 + 0.35 * fbm(x * f0 * 2, 0, z * f0 * 2, seed + 1, 3);
    const t = z * f0 + 0.35 * fbm(x * f0 * 2, 3.7, z * f0 * 2, seed + 2, 3);
    const hills = clamp(0.5 + 0.9 * fbm(u, 0, t, seed + 3, 4));
    const ridge = clamp(0.5 + 0.5 * fbm(u * 1.3, 5.1, t * 1.3, seed + 4, 4, true));
    // mountains stand on the higher parts of the hills
    const peaks = 1.25 * ridge ** 3 * smooth(0.25, 0.75, hills);
    let h = tall * (0.08 + 0.5 * hills * hills + peaks);
    if (o.edge > 0) {
      const [a, b] = [Math.abs((2 * x) / w), Math.abs((2 * z) / d)];
      // bays and headlands, then smaller coves; nothing finer than the grid can draw
      const ragged = 0.6 * fbm(x * f0 * 1.4, 9.2, z * f0 * 1.4, seed + 6, 3) + 0.09 * fbm(x * f0 * 4.5, 2.2, z * f0 * 4.5, seed + 7, 2);
      const inland = 1 - 0.2 * o.edge - (a ** 3 + b ** 3) ** (1 / 3) + ragged;
      const land = smooth(0, mix(0.5, 0.15, o.cliff), inland) * (1 - smooth(0.9, 0.99, Math.max(a, b)));
      const bed = -tall * 0.35 * o.edge - 0.02 * short;
      // where the coast is a cliff the land already stands high at the water; the mountains rise further in
      const shore = tall * (0.08 + 0.5 * hills * hills + peaks * smooth(0.05, 0.5, inland)) + tall * o.cliff * clamp(0.3 + 1.2 * fbm(x * f0 * 2, 4.4, z * f0 * 2, seed + 8, 3), 0.04, 0.8);
      h = mix(bed, o.cliff > 0 ? shore : h * smooth(0, 0.6, inland), land);
    }
    if (o.cliff > 0 && h > 0) {
      // strata: flat ledges with steep risers between them
      const step = tall * 0.3;
      const wave = 0.6 * fbm(u * 2.5, 1.3, t * 2.5, seed + 5, 2);
      const q = h / step + wave;
      const soft = 0.08 + 0.42 * (1 - o.cliff);
      const stepped = (Math.floor(q) + smooth(0.5 - soft, 0.5 + soft, q - Math.floor(q)) - wave) * step;
      h = mix(h, stepped, o.cliff * 0.8);
    }
    return h;
  };

  const at = (i: number, k: number) => k * (nx + 1) + i;
  const p: V3[] = [];
  for (let k = 0; k <= nz; k++) for (let i = 0; i <= nx; i++) {
    const [x, z] = [(i / nx - 0.5) * w, (k / nz - 0.5) * d];
    p.push([x, height(x, z), z]);
  }
  const inner = (i: number, k: number) => i > 0 && k > 0 && i < nx && k < nz;
  // slide points towards the neighbours they are far from (in 3D) and drop them back on the land: steep faces then get their share of the grid
  for (let pass = 0; pass < (o.cliff > 0 || o.edge > 0 ? 16 : 3); pass++) {
    for (let k = 1; k < nz; k++) for (let i = 1; i < nx; i++) {
      const q = p[at(i, k)];
      let [x, z, total] = [0, 0, 0];
      for (const n of [p[at(i - 1, k)], p[at(i + 1, k)], p[at(i, k - 1)], p[at(i, k + 1)]]) {
        const l = len(sub(n, q)) + cell * 0.1;
        x += n[0] * l;
        z += n[2] * l;
        total += l;
      }
      const nextX = mix(q[0], x / total, 0.6);
      const nextZ = mix(q[2], z / total, 0.6);
      p[at(i, k)] = [nextX, height(nextX, nextZ), nextZ];
    }
  }
  // rock: push steep faces in and out, in bands (ledges) and in lumps (buttresses and gullies)
  const rough = p.map((q) => q.slice() as V3);
  for (let k = 0; k <= nz; k++) for (let i = 0; i <= nx; i++) {
    if (!inner(i, k)) continue;
    const q = p[at(i, k)];
    const gx = sub(p[at(i + 1, k)], p[at(i - 1, k)]);
    const gz = sub(p[at(i, k + 1)], p[at(i, k - 1)]);
    let n = unit(cross(gz, gx));
    if (n[1] < 0) n = mul(n, -1);
    const steep = smooth(0.08, 0.5, 1 - n[1]);
    if (steep <= 0) continue;
    const side = unit([n[0], 0, n[2]]);
    const r = (cell * 0.6 + tall * 0.04) * steep * (0.35 + 0.65 * o.cliff);
    const lump = fbm(q[0] / (cell * 6), q[1] / (cell * 8), q[2] / (cell * 6), seed + 9, 3, true);
    const band = noise((q[1] / tall) * 5 + 0.6 * lump, 0.5, 0.5, seed + 10);
    const push = r * (1.2 * lump + 0.6 * band * o.cliff);
    rough[at(i, k)] = [q[0] + side[0] * push, q[1] + r * 0.25 * fbm(q[0] / cell / 2, q[1] / cell / 2, q[2] / cell / 2, seed + 11, 2), q[2] + side[2] * push];
  }

  const v = rough.flat();
  const faces: number[][] = [];
  for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) faces.push([at(i, k), at(i + 1, k), at(i + 1, k + 1), at(i, k + 1)]);
  const rim = [
    ...Array.from({ length: nx }, (_, i) => at(i, 0)),
    ...Array.from({ length: nz }, (_, k) => at(nx, k)),
    ...Array.from({ length: nx }, (_, i) => at(nx - i, nz)),
    ...Array.from({ length: nz }, (_, k) => at(0, nz - k)),
  ];
  const floor = rough.reduce((m, q) => Math.min(m, q[1]), Infinity) - short * 0.04;
  const low = rim.map((i) => v.push(v[i * 3], floor, v[i * 3 + 2]) / 3 - 1);
  const centre = v.push(0, floor, 0) / 3 - 1;
  rim.forEach((a, i) => {
    const j = (i + 1) % rim.length;
    faces.push([rim[j], a, low[i], low[j]]);
    faces.push([low[j], low[i], centre]);
  });
  return orient({ v, f: faces });
}

// ---- deformers -------------------------------------------------------------------------------------------------------------

const points = (m: EditMesh): V3[] => Array.from({ length: m.v.length / 3 }, (_, i) => [m.v[i * 3], m.v[i * 3 + 1], m.v[i * 3 + 2]]);
const moved = (m: EditMesh, move: (p: V3, i: number) => V3): EditMesh => ({ v: points(m).flatMap(move), f: m.f });
const range = (m: EditMesh, a: number): [number, number] => points(m).reduce(([lo, hi], p) => [Math.min(lo, p[a]), Math.max(hi, p[a])], [Infinity, -Infinity]);

/** Move points along their normals by noise whose lumps are `scale` across. */
export function bump(m: EditMesh, amount: number, scale: number, seed: number, ridge: boolean): EditMesh {
  const normals: V3[] = Array.from({ length: m.v.length / 3 }, () => [0, 0, 0]);
  m.f.forEach((face, fi) => {
    const n = faceNormal(m, fi);
    for (const i of face) normals[i] = add(normals[i], n);
  });
  return moved(m, (p, i) => (len(normals[i]) < 1e-9 ? p : add(p, mul(unit(normals[i]), amount * fbm(p[0] / scale, p[1] / scale, p[2] / scale, seed, ridge ? 4 : 3, ridge)))));
}

/** Curve the part past `from` (towards `to`) by `deg`, straight beyond `to`. `axis` is the length; positive lifts towards +y (+x). */
function bendPart(m: EditMesh, axis: number, deg: number, from: number, to: number): EditMesh {
  const up = axis === 1 ? 0 : 1;
  // the line that keeps its length runs through the middle of the shape where the curve starts (not of the whole, which an earlier bend has moved)
  const all = points(m);
  const near = all.reduce((d, p) => Math.min(d, Math.abs(p[axis] - from)), Infinity);
  const here = all.filter((p) => Math.abs(p[axis] - from) <= near * 1.01 + 1e-6).map((p) => p[up]);
  const y0 = (here.reduce((a, b) => Math.min(a, b), Infinity) + here.reduce((a, b) => Math.max(a, b), -Infinity)) / 2;
  const dir = to >= from ? 1 : -1;
  const length = Math.abs(to - from);
  const turn = (deg * Math.PI) / 180;
  if (!(length > 0) || Math.abs(turn) < 1e-9) return m;
  const radius = length / turn;
  return moved(m, (p) => {
    const d = (p[axis] - from) * dir;
    if (d <= 0) return p;
    const h = p[up] - y0;
    const a = Math.min(d, length) / radius;
    const past = Math.max(0, d - length);
    const q = p.slice() as V3;
    q[axis] = from + dir * ((radius - h) * Math.sin(a) + past * Math.cos(a));
    q[up] = y0 + radius - (radius - h) * Math.cos(a) + past * Math.sin(a);
    return q;
  });
}

export function bend(m: EditMesh, axis: number, deg: number, from?: number, to?: number): EditMesh {
  const [lo, hi] = range(m, axis);
  const mid = (lo + hi) / 2;
  // without from: both halves, so the whole shape makes an arc of `deg`
  if (from === undefined) return bendPart(bendPart(m, axis, deg / 2, mid, hi), axis, deg / 2, mid, lo);
  return bendPart(m, axis, deg, from, to ?? (from >= mid ? Math.max(hi, from) : Math.min(lo, from)));
}

/** Concave across the width: the two long edges rise by `amount` above the middle line. */
export function curl(m: EditMesh, axis: number, amount: number): EditMesh {
  const across = axis === 2 ? 0 : axis === 1 ? 0 : 2;
  const up = axis === 1 ? 2 : 1;
  const [lo, hi] = range(m, across);
  const half = (hi - lo) / 2 || 1;
  return moved(m, (p) => {
    const q = p.slice() as V3;
    q[up] += amount * ((p[across] - (lo + hi) / 2) / half) ** 2;
    return q;
  });
}

/** Along y: the top is `s` times as wide as the bottom. */
export function taper(m: EditMesh, s: number): EditMesh {
  const [x, y, z] = [range(m, 0), range(m, 1), range(m, 2)];
  const [cx, cz] = [(x[0] + x[1]) / 2, (z[0] + z[1]) / 2];
  return moved(m, (p) => {
    const k = mix(1, s, (p[1] - y[0]) / (y[1] - y[0] || 1));
    return [cx + (p[0] - cx) * k, p[1], cz + (p[2] - cz) * k];
  });
}

/** Along y: the top is turned `deg` against the bottom. */
export function twist(m: EditMesh, deg: number): EditMesh {
  const [x, y, z] = [range(m, 0), range(m, 1), range(m, 2)];
  const [cx, cz] = [(x[0] + x[1]) / 2, (z[0] + z[1]) / 2];
  return moved(m, (p) => {
    const a = ((deg * Math.PI) / 180) * ((p[1] - y[0]) / (y[1] - y[0] || 1));
    const [dx, dz] = [p[0] - cx, p[2] - cz];
    return [cx + dx * Math.cos(a) - dz * Math.sin(a), p[1], cz + dx * Math.sin(a) + dz * Math.cos(a)];
  });
}
