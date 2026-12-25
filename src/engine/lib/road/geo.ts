/**
 * The low poly shapes of the Endless Road, as plain triangle lists (7 numbers a corner: place, colour, glow). Flat shading takes
 * the normal from the triangle itself, so no normals are kept. Glow: 0 lit, 1 glows at night, 2 always; the car's paint adds
 * 3 head lamp, 4 glass, 5 chrome.
 */
export const STRIDE = 7;
type V = [number, number, number];

export const rgb = (hex: string): V => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as V;

interface Place {
  p?: V;
  r?: V;
  s?: V;
  fx?: number;
}

/** Scale, then turn (x, y, z order as matrices), then move. */
function place(v: V, o: Place): V {
  const [sx, sy, sz] = o.s ?? [1, 1, 1];
  const [rx, ry, rz] = o.r ?? [0, 0, 0];
  let [x, y, z] = [v[0] * sx, v[1] * sy, v[2] * sz];
  [x, y] = [x * Math.cos(rz) - y * Math.sin(rz), x * Math.sin(rz) + y * Math.cos(rz)];
  [z, x] = [z * Math.cos(ry) - x * Math.sin(ry), z * Math.sin(ry) + x * Math.cos(ry)];
  [y, z] = [y * Math.cos(rx) - z * Math.sin(rx), y * Math.sin(rx) + z * Math.cos(rx)];
  const p = o.p ?? [0, 0, 0];
  return [x + p[0], y + p[1], z + p[2]];
}

export class Mesh {
  data: number[] = [];
  /** Add triangles (corner list, three a triangle). */
  add(tris: V[], color: string, o: Place = {}): this {
    const c = rgb(color);
    for (const v of tris) this.data.push(...place(v, o), ...c, o.fx ?? 0);
    return this;
  }
  array(): Float32Array {
    return new Float32Array(this.data);
  }
}

const quad = (a: V, b: V, c: V, d: V): V[] => [a, b, c, a, c, d];

export function box(w: number, h: number, d: number): V[] {
  const [x, y, z] = [w / 2, h / 2, d / 2];
  const c = (i: number): V => [i & 1 ? x : -x, i & 2 ? y : -y, i & 4 ? z : -z];
  return [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]].flatMap(([a, b, e, f]) => quad(c(a), c(b), c(e), c(f)));
}

/** Upright cylinder or cone of radius `top` and `bottom` with `n` sides, centred. */
export function cyl(top: number, bottom: number, h: number, n = 6): V[] {
  const out: V[] = [];
  const at = (r: number, y: number, i: number): V => [Math.sin((i / n) * Math.PI * 2) * r, y, Math.cos((i / n) * Math.PI * 2) * r];
  for (let i = 0; i < n; i++) {
    out.push(...quad(at(bottom, -h / 2, i), at(bottom, -h / 2, i + 1), at(top, h / 2, i + 1), at(top, h / 2, i)));
    if (top > 0) out.push([0, h / 2, 0], at(top, h / 2, i), at(top, h / 2, i + 1));
    out.push([0, -h / 2, 0], at(bottom, -h / 2, i + 1), at(bottom, -h / 2, i));
  }
  return out;
}
export const cone = (r: number, h: number, n = 6): V[] => cyl(0, r, h, n);

/** Icosahedron of radius r, each face split `detail` times. */
export function ico(r: number, detail = 0): V[] {
  const t = (1 + Math.sqrt(5)) / 2;
  const p: V[] = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]];
  const f = [0, 11, 5, 0, 5, 1, 0, 1, 7, 0, 7, 10, 0, 10, 11, 1, 5, 9, 5, 11, 4, 11, 10, 2, 10, 7, 6, 7, 1, 8, 3, 9, 4, 3, 4, 2, 3, 2, 6, 3, 6, 8, 3, 8, 9, 4, 9, 5, 2, 4, 11, 6, 2, 10, 8, 6, 7, 9, 8, 1];
  let tris: V[] = f.map((i) => p[i]);
  const mid = (a: V, b: V): V => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
  for (let k = 0; k < detail; k++) {
    const next: V[] = [];
    for (let i = 0; i < tris.length; i += 3) {
      const [a, b, c] = [tris[i], tris[i + 1], tris[i + 2]];
      const [ab, bc, ca] = [mid(a, b), mid(b, c), mid(c, a)];
      next.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
    }
    tris = next;
  }
  return tris.map((v) => {
    const l = Math.hypot(...v);
    return [(v[0] / l) * r, (v[1] / l) * r, (v[2] / l) * r];
  });
}

const balloon = (g: Mesh, col: string): void => {
  g.add(ico(0.62, 1), col, { p: [0, 2.3, 0], s: [1, 1.2, 1], fx: 1 }).add(cone(0.12, 0.2, 5), col, { p: [0, 1.48, 0], fx: 1 }).add(box(0.025, 1.5, 0.025), '#f4f0ff', { p: [0, 0.75, 0], fx: 1 }).add(box(0.4, 0.14, 0.4), '#2a2030', { p: [0, 0.06, 0] });
};

/** Two placements (three rows each), `b` applied first. */
export function times(a: number[], b: number[]): number[] {
  const out: number[] = [];
  for (let i = 0; i < 3; i++) for (let j = 0; j < 4; j++) out.push(a[i * 4] * b[j] + a[i * 4 + 1] * b[4 + j] + a[i * 4 + 2] * b[8 + j] + (j === 3 ? a[i * 4 + 3] : 0));
  return out;
}

/** Turn (x, y, z as matrices) and move, as three rows; `then` is applied first. */
export function rows(p: V, r: V, then?: number[]): number[] {
  const [cx, sx, cy, sy, cz, sz] = [Math.cos(r[0]), Math.sin(r[0]), Math.cos(r[1]), Math.sin(r[1]), Math.cos(r[2]), Math.sin(r[2])];
  const m = [
    cy * cz, -cy * sz, sy, p[0],
    cx * sz + sx * sy * cz, cx * cz - sx * sy * sz, -sx * cy, p[1],
    sx * sz - cx * sy * cz, sx * cz + cx * sy * sz, cx * cy, p[2],
  ];
  return then ? times(m, then) : m;
}

/** The roadside shapes by name, and how many of each a frame holds at most. */
export function propMeshes(): Record<string, { data: Float32Array; cap: number }> {
  const m = (cap: number, build: (g: Mesh) => void) => {
    const g = new Mesh();
    build(g);
    return { data: g.array(), cap };
  };
  return {
    tree: m(90, (g) => g.add(cyl(0.22, 0.34, 2.2, 5), '#5a3a2a', { p: [0, 1.1, 0] }).add(ico(1.9), '#2f8f3c', { p: [0, 3.5, 0] }).add(ico(1.25), '#46ab3e', { p: [0.9, 4.3, 0.5] }).add(ico(1.1), '#247a3e', { p: [-1.1, 3, 0.3] })),
    poplar: m(70, (g) => g.add(cyl(0.18, 0.26, 1.4, 5), '#4a2e28', { p: [0, 0.7, 0] }).add(ico(1), '#6c6a1e', { p: [0, 4, 0], s: [1.15, 3.3, 1.15] })),
    pine: m(110, (g) => g.add(cyl(0.16, 0.26, 1.6, 5), '#5a3a28', { p: [0, 0.8, 0] }).add(cone(1.7, 2.6), '#2c5a38', { p: [0, 2.5, 0] }).add(cone(1.3, 2.3), '#356a3c', { p: [0, 3.8, 0] }).add(cone(0.85, 1.9), '#427c42', { p: [0, 5, 0] })),
    blossom: m(60, (g) => g.add(cyl(0.14, 0.26, 2.6, 5), '#6a3a4a', { p: [0, 1.3, 0] }).add(ico(1.5, 1), '#ff6fa8', { p: [0, 3.2, 0], s: [1.2, 0.8, 1.2] }).add(ico(0.9, 1), '#ffc1dc', { p: [1, 3.9, 0.3] })),
    pagoda: m(30, (g) => {
      g.add(box(3.4, 2.4, 3.4), '#b3263a', { p: [0, 1.2, 0] });
      for (let i = 0; i < 3; i++) {
        const w = 3.6 - i * 0.75;
        const y = 2.7 + i * 1.7;
        g.add(cone(w, 1, 4), '#23304f', { p: [0, y, 0], r: [0, Math.PI / 4, 0] }).add(box(w * 0.8, 0.9, w * 0.8), '#c8324a', { p: [0, y + 0.8, 0] });
      }
      g.add(cone(0.3, 1.6, 4), '#ffd03a', { p: [0, 8, 0] });
    }),
    peak: m(16, (g) => g.add(cone(14, 30), '#5f8fd0', { p: [0, 14, 0] }).add(cone(5, 10.6), '#f4f8ff', { p: [0, 24, 0] })),
    chrome: m(80, (g) => g.add(ico(1), '#dfe4ff', { p: [0, 2.4, 0], s: [1, 1.6, 1] }).add(cyl(0.08, 0.08, 2, 5), '#6a5ab0', { p: [0, 0.7, 0] })),
    pylon: m(24, (g) => g.add(box(0.5, 16, 0.5), '#2a1a5a', { p: [0, 8, 0] }).add(box(7, 0.3, 0.3), '#2a1a5a', { p: [0, 14, 0] }).add(box(5, 0.3, 0.3), '#2a1a5a', { p: [0, 12, 0] }).add(box(0.6, 0.6, 0.6), '#ff4ad0', { p: [0, 16.3, 0], fx: 2 })),
    lamp: m(30, (g) => g.add(box(0.2, 7.4, 0.2), '#2b2740', { p: [0, 3.7, 0] }).add(box(1.8, 0.14, 0.2), '#2b2740', { p: [-0.85, 7.35, 0] }).add(box(0.8, 0.2, 0.42), '#ffe6a8', { p: [-1.7, 7.24, 0], fx: 2 })),
    post: m(80, (g) => g.add(box(0.14, 0.9, 0.1), '#eef0f6', { p: [0, 0.45, 0] }).add(box(0.15, 0.18, 0.11), '#ff8a1a', { p: [0, 0.72, 0], fx: 2 })),
    rail: m(120, (g) => g.add(box(0.14, 0.34, 8.1), '#c6ccd8', { p: [0, 0.68, 0] }).add(box(0.12, 0.7, 0.12), '#6a6e7c', { p: [0, 0.35, 0] }).add(box(0.12, 0.7, 0.12), '#6a6e7c', { p: [0, 0.35, 4] })),
    slab: m(30, (g) => g.add(box(2.6, 9, 0.5), '#14182a', { p: [0, 4.5, 0] }).add(box(2.7, 1.4, 0.6), '#f0a808', { p: [0, 9.6, 0], fx: 1 })),
    tuft: m(180, (g) => {
      for (let i = 0; i < 7; i++) g.add(cone(0.09, 0.7 + (i % 3) * 0.25, 3), i % 2 ? '#d8c266' : '#8fa63a', { p: [Math.sin(i * 2.4) * 0.5, 0.35, Math.cos(i * 1.7) * 0.5], r: [Math.sin(i) * 0.4, 0, Math.cos(i * 3) * 0.4] });
    }),
    rock: m(80, (g) => g.add(ico(1), '#8a8478', { p: [0, 0.35, 0], s: [1.2, 0.8, 1], r: [0.4, 0.9, 0.2] })),
    foil: m(110, (g) => g.add(ico(1.4), '#e0a81c', { p: [0, 0.5, 0], s: [1.4, 1.1, 1.2], r: [0.5, 0.2, 0.3] }).add(ico(0.9), '#ffd858', { p: [1.3, 0.3, 0.6], r: [1, 0.4, 0], fx: 1 })),
    neon: m(24, (g) => {
      g.add(box(0.18, 4, 0.18), '#1a1020', { p: [0, 2, 0] });
      for (let i = 0; i < 4; i++) g.add(box(0.22, 3.4, 0.18), '#ffe21a', { p: [0, 5.2, 0], r: [0, 0, (i * Math.PI) / 4], fx: 2 });
      g.add(ico(0.6), '#fff6a0', { p: [0, 5.2, 0], fx: 2 });
    }),
    puff: m(130, (g) => g.add(ico(1.5, 1), '#ffc9dc', { s: [1.6, 0.7, 1], fx: 1 }).add(ico(1, 1), '#ffe0ea', { p: [1.6, 0.4, 0.2], fx: 1 }).add(ico(0.9, 1), '#f4b0d0', { p: [-1.8, -0.1, 0.4], fx: 1 })),
    rwlight: m(120, (g) => g.add(box(0.3, 0.3, 0.3), '#4ae8ff', { p: [0, 0.2, 0], fx: 2 })),
    house: m(90, (g) => {
      g.add(box(5, 3.4, 4.4), '#6d5f8e', { p: [0, 1.7, 0] }).add(cone(4, 2.2, 4), '#b0443e', { p: [0, 4.5, 0], r: [0, Math.PI / 4, 0] }).add(box(0.6, 1.4, 0.6), '#40324a', { p: [1.4, 4.8, 0] });
      for (const s of [-1, 1]) {
        for (const [y, z] of [[1.2, -1.1], [1.2, 1.1], [2.6, -1.1], [2.6, 1.1]]) {
          const dark = (y > 2 && z > 0) === s > 0;
          g.add(box(0.08, 0.75, 0.8), dark ? '#2c2a4a' : '#ffd878', { p: [s * 2.52, y, z], fx: dark ? 0 : 1 });
        }
      }
      for (const x of [-1.3, 1.3]) g.add(box(0.9, 0.9, 0.08), '#ffd878', { p: [x, 2.1, 2.22], fx: 1 });
    }),
    flag: m(12, (g) => g.add(cyl(0.06, 0.06, 4), '#d8dce8', { p: [0, 2, 0] }).add(box(1.8, 1.1, 0.06), '#e8362a', { p: [0.95, 3.4, 0], fx: 1 })),
    parked: m(14, (g) => {
      for (const [x, z, col] of [[-2.6, 0, '#2ab0ff'], [0, 0.6, '#f4f4f0'], [2.6, -0.2, '#20242c']] as const) {
        g.add(box(1.8, 0.7, 3.6), col, { p: [x, 0.7, z] }).add(box(1.6, 0.6, 1.9), '#1b2a44', { p: [x, 1.35, z + 0.3] }).add(box(1.62, 0.08, 1.7), col, { p: [x, 1.69, z + 0.3] });
        for (const s of [-1, 1]) for (const w of [-1.2, 1.2]) g.add(cyl(0.34, 0.34, 0.25, 8), '#141218', { p: [x + s * 0.85, 0.34, z + w], r: [0, 0, Math.PI / 2] });
      }
    }),
    cone: m(52, (g) => g.add(cyl(0, 0.38, 1.1, 8), '#ff6a12', { p: [0, 0.6, 0], fx: 1 }).add(cyl(0.2, 0.26, 0.22, 8), '#ffffff', { p: [0, 0.58, 0], fx: 1 }).add(box(0.82, 0.09, 0.82), '#2a2030', { p: [0, 0.05, 0] })),
    balloonA: m(32, (g) => balloon(g, '#ff3a6a')),
    balloonB: m(32, (g) => balloon(g, '#ffd21a')),
    ramp: m(6, (g) => g.add(box(3.4, 0.2, 3.2), '#ffd21a', { p: [0, 0.34, 0], r: [0.2, 0, 0], fx: 1 }).add(box(0.5, 0.22, 3.3), '#20202a', { p: [-0.7, 0.35, 0], r: [0.2, 0, 0] }).add(box(0.5, 0.22, 3.3), '#20202a', { p: [0.7, 0.35, 0], r: [0.2, 0, 0] })),
    block: m(200, (g) => g.add(box(1, 1, 1), '#2c2648')),
    bulb: m(60, (g) => g.add(box(1, 1, 1), '#fff0c4', { fx: 2 })),
  };
}

/* ------------------------------------------------------------------ the car (a small hatchback, faces -z) */

type P2 = [number, number];

/** Ear clipping of a simple polygon, as index triples. */
function earClip(p: P2[]): number[] {
  const area = p.reduce((a, v, i) => a + v[0] * p[(i + 1) % p.length][1] - p[(i + 1) % p.length][0] * v[1], 0);
  const idx = p.map((_, i) => i);
  if (area < 0) idx.reverse();
  const cross = (a: P2, b: P2, c: P2) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const out: number[] = [];
  for (let guard = 0; idx.length > 2 && guard < 2000; guard++) {
    const n = idx.length;
    let cut = -1;
    for (let i = 0; i < n && cut < 0; i++) {
      const [a, b, c] = [p[idx[(i + n - 1) % n]], p[idx[i]], p[idx[(i + 1) % n]]];
      if (cross(a, b, c) <= 1e-9) continue;
      const inside = idx.some((j) => {
        const q = p[j];
        return q !== a && q !== b && q !== c && cross(a, b, q) >= 0 && cross(b, c, q) >= 0 && cross(c, a, q) >= 0;
      });
      if (!inside) cut = i;
    }
    if (cut < 0) cut = 0;
    out.push(idx[(cut + n - 1) % n], idx[cut], idx[(cut + 1) % n]);
    idx.splice(cut, 1);
  }
  return out;
}

/** The outline moved inwards by `by`. */
function inset(p: P2[], by: number): P2[] {
  const n = p.length;
  const area = p.reduce((a, v, i) => a + v[0] * p[(i + 1) % n][1] - p[(i + 1) % n][0] * v[1], 0);
  const sign = area > 0 ? 1 : -1;
  const normal = (a: P2, b: P2): P2 => {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [(-(b[1] - a[1]) / l) * sign, ((b[0] - a[0]) / l) * sign];
  };
  return p.map((v, i) => {
    const a = normal(p[(i + n - 1) % n], v);
    const b = normal(v, p[(i + 1) % n]);
    const k = by / Math.max(0.35, 1 + a[0] * b[0] + a[1] * b[1]);
    return [v[0] + (a[0] + b[0]) * k, v[1] + (a[1] + b[1]) * k];
  });
}

/** A side profile (forward, up) pushed out to `width`, its edges bevelled. `arches` = wheel wells cut from the bottom edge (forward, up, radius). */
export function extrude(pts: P2[], width: number, bevel = 0.06, arches: V[] = []): V[] {
  const shape: P2[] = [...pts];
  for (const [cx, cy, r] of arches) {
    const a = Math.asin((pts[0][1] - cy) / r);
    for (let i = 0; i <= 8; i++) {
      const t = a + ((Math.PI - 2 * a) * i) / 8;
      shape.push([cx + Math.cos(t) * r, cy + Math.sin(t) * r]);
    }
  }
  const small = inset(shape, bevel);
  const h = width / 2;
  const at = (p: P2, x: number): V => [x, p[1], -p[0]];
  const rings: [P2[], number][] = [[small, -h], [shape, -h + bevel], [shape, h - bevel], [small, h]];
  const out: V[] = [];
  for (let r = 0; r < 3; r++) {
    const [p, x] = rings[r];
    const [q, y] = rings[r + 1];
    for (let i = 0; i < shape.length; i++) {
      const j = (i + 1) % shape.length;
      out.push(...quad(at(p[i], x), at(p[j], x), at(q[j], y), at(q[i], y)));
    }
  }
  for (const i of earClip(small)) out.push(at(small[i], -h));
  for (const i of earClip(small)) out.push(at(small[i], h));
  return out;
}

/** The cabin's sides lean in towards the roof. */
const lean = (x: number, y: number) => x * (1 - Math.max(0, y - 1) * 0.26);
const tumble = (t: V[]): V[] => t.map(([x, y, z]) => [lean(x, y), y, z]);
const soft = (w: number, h: number, d: number, b = 0.03): V[] => extrude([[-d / 2, -h / 2], [-d / 2, h / 2], [d / 2, h / 2], [d / 2, -h / 2]], w, Math.min(b, w / 3, h / 3, d / 3));

export function carBody(paint: string): Float32Array {
  const DARK = '#15131a';
  const GLASS = '#1b2a44';
  const CHROME = '#dfe6f0';
  const g = new Mesh();
  g.add(extrude([[-1.88, 0.38], [-1.93, 0.62], [-1.9, 1.0], [-1.8, 1.05], [0.62, 1.04], [1.82, 0.9], [1.91, 0.62], [1.88, 0.38]], 1.66, 0.09, [[1.22, 0.31, 0.42], [-1.2, 0.31, 0.42]]), paint, { fx: 1 });
  g.add(tumble(extrude([[-1.86, 1.0], [-1.66, 1.5], [-1.45, 1.57], [-0.1, 1.57], [0.16, 1.5], [0.74, 1.02]], 1.6, 0.07)), paint, { fx: 1 });
  for (const s of [-1, 1]) {
    const X = (y: number) => lean(s * 0.806, y);
    const win = (f0: number, f1: number, f2: number, f3: number) => g.add(quad([X(1.09), 1.09, -f0], [X(1.45), 1.45, -f1], [X(1.45), 1.45, -f2], [X(1.09), 1.09, -f3]), GLASS, { fx: 4 });
    win(-1.62, -1.5, -0.86, -0.86);
    win(-0.74, -0.74, 0.1, 0.55);
    g.add(soft(0.05, 0.1, 3.0), DARK, { p: [s * 0.835, 0.66, 0.02] });
    g.add(soft(0.04, 0.035, 2.45), DARK, { p: [s * 0.815, 1.05, 0.55] });
    g.add(soft(0.2, 0.12, 0.16), paint, { p: [s * 0.93, 1.12, -0.66], fx: 1 });
    g.add(soft(0.18, 0.09, 0.02), GLASS, { p: [s * 0.93, 1.12, -0.575], fx: 4 });
    for (const w of [1.22, -1.2]) {
      for (let i = 0; i < 7; i++) {
        const a = Math.PI * (i / 6) * 0.86 + Math.PI * 0.07;
        g.add(soft(0.07, 0.06, 0.23), DARK, { p: [s * 0.825, 0.31 + Math.sin(a) * 0.45, -(w + Math.cos(a) * 0.45)], r: [a - Math.PI / 2, 0, 0] });
      }
    }
    g.add(soft(0.36, 0.22, 0.07, 0.025), '#ff2a14', { p: [s * 0.6, 0.82, 1.915], fx: 2 });
    g.add(soft(0.1, 0.22, 0.075, 0.02), '#ff9a1a', { p: [s * 0.73, 0.82, 1.915], fx: 2 });
    g.add(soft(0.1, 0.1, 0.08, 0.02), '#fff3da', { p: [s * 0.47, 0.77, 1.915], fx: 3 });
    for (const x of [0.62, 0.38]) g.add(cyl(0.1, 0.1, 0.06, 12), '#fff6d8', { p: [s * x, 0.76, -1.92], r: [Math.PI / 2, 0, 0], fx: 3 });
  }
  g.add(quad([-0.62, 1.12, 1.868], [0.62, 1.12, 1.868], [0.55, 1.45, 1.738], [-0.55, 1.45, 1.738]), GLASS, { fx: 4 });
  g.add(quad([0.68, 1.08, -0.69], [-0.68, 1.08, -0.69], [-0.6, 1.47, -0.215], [0.6, 1.47, -0.215]), GLASS, { fx: 4 });
  g.add(soft(0.5, 0.02, 0.03), DARK, { p: [-0.2, 1.15, 1.875], r: [0, 0, 0.25] });
  g.add(soft(1.16, 0.045, 0.26), paint, { p: [0, 1.555, 1.6], r: [0.16, 0, 0], fx: 1 });
  g.add(soft(0.34, 0.055, 0.03), DARK, { p: [0, 1.53, 1.74] });
  g.add(soft(0.16, 0.03, 0.035), '#ff2a14', { p: [0, 1.525, 1.745], fx: 2 });
  g.add(soft(1.7, 0.2, 0.24, 0.06), DARK, { p: [0, 0.5, 1.88] });
  g.add(soft(1.76, 0.2, 0.24, 0.06), DARK, { p: [0, 0.46, -1.86] });
  g.add(soft(1.5, 0.025, 0.02), CHROME, { p: [0, 0.5, 2.005], fx: 5 });
  g.add(soft(1.5, 0.27, 0.05), DARK, { p: [0, 0.76, -1.91] });
  g.add(soft(1.46, 0.018, 0.02), '#ff2a14', { p: [0, 0.865, -1.94] });
  for (let i = 0; i < 3; i++) g.add(soft(0.44, 0.015, 0.02), CHROME, { p: [0, 0.72 + i * 0.045, -1.94], fx: 5 });
  g.add(soft(0.56, 0.26, 0.02), DARK, { p: [0, 0.79, 1.925] });
  g.add(cyl(0.055, 0.055, 0.16, 8), CHROME, { p: [-0.52, 0.37, 1.92], r: [Math.PI / 2, 0, 0], fx: 5 });
  g.add(soft(1.1, 0.2, 3.0), DARK, { p: [0, 0.46, 0] });
  return g.array();
}

export function carWheel(): Float32Array {
  const g = new Mesh();
  const prof: P2[] = [[0.19, -0.12], [0.27, -0.125], [0.31, -0.085], [0.315, 0.085], [0.27, 0.125], [0.19, 0.12]];
  const at = (p: P2, i: number): V => [Math.sin((i / 16) * Math.PI * 2) * p[0], p[1], Math.cos((i / 16) * Math.PI * 2) * p[0]];
  const tyre: V[] = [];
  for (let i = 0; i < 16; i++) for (let k = 0; k < prof.length - 1; k++) tyre.push(...quad(at(prof[k], i), at(prof[k], i + 1), at(prof[k + 1], i + 1), at(prof[k + 1], i)));
  g.add(tyre, '#1a1820', { r: [0, 0, Math.PI / 2] });
  g.add(cyl(0.2, 0.2, 0.18, 16), '#c9d0dc', { r: [0, 0, Math.PI / 2], fx: 5 });
  const disc = (r: number, n: number): V[] => Array.from({ length: n }, (_, i) => [[0, 0, 0], [Math.cos((i / n) * 6.2832) * r, Math.sin((i / n) * 6.2832) * r, 0], [Math.cos(((i + 1) / n) * 6.2832) * r, Math.sin(((i + 1) / n) * 6.2832) * r, 0]] as V[]).flat();
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    for (const s of [-1, 1]) g.add(disc(0.047, 8), '#2a2832', { p: [s * 0.094, Math.sin(a) * 0.12, Math.cos(a) * 0.12], r: [0, (s * Math.PI) / 2, 0] });
  }
  for (const s of [-1, 1]) g.add(disc(0.05, 10), '#e8ecf4', { p: [s * 0.095, 0, 0], r: [0, (s * Math.PI) / 2, 0], fx: 5 });
  return g.array();
}
