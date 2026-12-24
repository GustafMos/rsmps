/**
 * The geometry kit of the Nested Rooms: everything of one room is merged into one vertex list and lit by one shader. Pure (no GPU).
 * One vertex is FLOATS numbers: position 3, normal 3, uv 2, colour A 3, colour B 3, pattern, pattern size.
 */
export const FLOATS = 16;

/** Surface patterns, by the number the shader knows them as. Never renumber. */
export const PATTERNS = ['flat', 'checker', 'vstripe', 'spiral', 'tile', 'carpet', 'water', 'road', 'sky', 'stars', 'foil', 'padded', 'wood', 'glow', 'chrome', 'grass', 'moon', 'grid', 'rays', 'pixel', 'hstripe', 'fur', 'haze'] as const;
export type PatternName = (typeof PATTERNS)[number];
export const P = Object.fromEntries(PATTERNS.map((n, i) => [n, i])) as Record<PatternName, number>;

export type V3 = [number, number, number];
export type V2 = [number, number];
export type Col = string | readonly number[];
export interface Paint {
  c?: Col;
  c2?: Col;
  p?: number;
  s?: number;
}

export function rgbOf(c: Col): V3 {
  if (typeof c !== 'string') return [c[0] ?? 0, c[1] ?? 0, c[2] ?? 0];
  let h = c.replace('#', '');
  if (h.length === 3) h = h.split('').map((x) => x + x).join('');
  const n = parseInt(h.slice(0, 6), 16) || 0;
  return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

const PI = Math.PI;
const unit = (v: V3): V3 => {
  const l = Math.hypot(...v) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

export class Builder {
  data: number[] = [];

  get count(): number {
    return this.data.length / FLOATS;
  }

  v(p: V3, n: V3, u: V2, o: Paint): void {
    const a = rgbOf(o.c ?? '#888888');
    const b = rgbOf(o.c2 ?? o.c ?? '#888888');
    this.data.push(p[0], p[1], p[2], n[0], n[1], n[2], u[0], u[1], a[0], a[1], a[2], b[0], b[1], b[2], o.p || 0, o.s ?? 1);
  }

  /** One normal for all three corners, or one each. */
  tri(P3: V3[], N: V3 | V3[], U: V2[], o: Paint): void {
    const one = typeof N[0] === 'number';
    for (let i = 0; i < 3; i++) this.v(P3[i], (one ? N : (N as V3[])[i]) as V3, U[i], o);
  }

  /** Corners counter-clockwise seen from the lit side. */
  quad(a: V3, b: V3, c: V3, d: V3, o: Paint, uv?: V2[]): void {
    const e = sub(b, a);
    const f = sub(d, a);
    const n = unit(cross(e, f));
    const w = Math.hypot(...e);
    const h = Math.hypot(...f);
    const t = uv ?? [[0, 0], [w, 0], [w, h], [0, h]];
    const at = [a, b, c, d];
    for (const i of [0, 1, 2, 0, 2, 3]) this.v(at[i], n, t[i], o);
  }

  box(x: number, y: number, z: number, sx: number, sy: number, sz: number, o: Paint, ry = 0, rz = 0): void {
    const c = Math.cos(ry);
    const s = Math.sin(ry);
    const cz = Math.cos(rz);
    const sn = Math.sin(rz);
    const q = (i: number, j: number, k: number): V3 => {
      let px = (i * sx) / 2;
      let py = (j * sy) / 2;
      const pz = (k * sz) / 2;
      const tx = px * cz - py * sn;
      const ty = px * sn + py * cz;
      px = tx;
      py = ty;
      return [x + px * c + pz * s, y + py, z - px * s + pz * c];
    };
    this.quad(q(-1, -1, 1), q(1, -1, 1), q(1, 1, 1), q(-1, 1, 1), o);
    this.quad(q(1, -1, -1), q(-1, -1, -1), q(-1, 1, -1), q(1, 1, -1), o);
    this.quad(q(1, -1, 1), q(1, -1, -1), q(1, 1, -1), q(1, 1, 1), o);
    this.quad(q(-1, -1, -1), q(-1, -1, 1), q(-1, 1, 1), q(-1, 1, -1), o);
    this.quad(q(-1, 1, 1), q(1, 1, 1), q(1, 1, -1), q(-1, 1, -1), o);
    this.quad(q(-1, -1, -1), q(1, -1, -1), q(1, -1, 1), q(-1, -1, 1), o);
  }

  /** Cylinder or cone from point a to point b. */
  tube(a: V3, b: V3, r0: number, r1: number, o: Paint, seg = 12, cap = true): void {
    const along = sub(b, a);
    const len = Math.hypot(...along);
    const d = unit(along);
    const steep = Math.abs(d[1]) >= 0.9;
    const u = unit(cross([steep ? 1 : 0, steep ? 0 : 1, 0], d));
    const w = cross(d, u);
    const ring = (t: number, i: number, r: number): [V3, V3] => {
      const an = (i / seg) * PI * 2;
      const c = Math.cos(an);
      const s = Math.sin(an);
      const n: V3 = [u[0] * c + w[0] * s, u[1] * c + w[1] * s, u[2] * c + w[2] * s];
      const base = t ? b : a;
      return [[base[0] + n[0] * r, base[1] + n[1] * r, base[2] + n[2] * r], n];
    };
    for (let i = 0; i < seg; i++) {
      const A = ring(0, i, r0);
      const B = ring(0, i + 1, r0);
      const C = ring(1, i + 1, r1);
      const D = ring(1, i, r1);
      const u0 = (i / seg) * r0 * 6.283;
      const u1 = ((i + 1) / seg) * r0 * 6.283;
      this.tri([A[0], B[0], C[0]], [A[1], B[1], C[1]], [[u0, 0], [u1, 0], [u1, len]], o);
      this.tri([A[0], C[0], D[0]], [A[1], C[1], D[1]], [[u0, 0], [u1, len], [u0, len]], o);
      if (cap) this.tri([b, D[0], C[0]], d, [[0, 0], [r1, 0], [0, r1]], o);
    }
  }

  ball(x: number, y: number, z: number, r: number, o: Paint, seg = 14, sy = 1, facet = false): void {
    const pt = (i: number, j: number): [V3, V3] => {
      const th = (j / seg) * PI;
      const ph = (i / seg) * PI * 2;
      const n: V3 = [Math.sin(th) * Math.cos(ph), Math.cos(th), Math.sin(th) * Math.sin(ph)];
      return [[x + n[0] * r, y + n[1] * r * sy, z + n[2] * r], n];
    };
    for (let j = 0; j < seg; j++) {
      for (let i = 0; i < seg; i++) {
        const A = pt(i, j);
        const B = pt(i + 1, j);
        const C = pt(i + 1, j + 1);
        const D = pt(i, j + 1);
        const F = pt(i + 0.5, j + 0.5)[1];
        const u: V2[] = [[0, 0], [r, 0], [r, r]];
        this.tri([A[0], B[0], C[0]], facet ? F : [A[1], B[1], C[1]], u, o);
        this.tri([A[0], C[0], D[0]], facet ? F : [A[1], C[1], D[1]], u, o);
      }
    }
  }

  /** Flat disc or ring facing +z (or up). */
  disc(x: number, y: number, z: number, r: number, o: Paint, { inner = 0, seg = 40, up = false, sy = 1 } = {}): void {
    const pt = (i: number, rr: number): V3 => {
      const a = (i / seg) * PI * 2;
      return up ? [x + Math.cos(a) * rr, y, z - Math.sin(a) * rr * sy] : [x + Math.cos(a) * rr, y + Math.sin(a) * rr * sy, z];
    };
    const n: V3 = up ? [0, 1, 0] : [0, 0, 1];
    const uv = (i: number, rr: number): V2 => {
      const a = (i / seg) * PI * 2;
      return [Math.cos(a) * rr, Math.sin(a) * rr];
    };
    for (let i = 0; i < seg; i++) {
      this.tri([pt(i, inner), pt(i, r), pt(i + 1, r)], n, [uv(i, inner), uv(i, r), uv(i + 1, r)], o);
      this.tri([pt(i, inner), pt(i + 1, r), pt(i + 1, inner)], n, [uv(i, inner), uv(i + 1, r), uv(i + 1, inner)], o);
    }
  }

  /** The bezel of a screen: a thick frame whose inner hole is a superellipse (n) of half size hw, hh. */
  bezel(x: number, y: number, z: number, hw: number, hh: number, bl: number, br: number, bt: number, bb: number, depth: number, o: Paint, { n = 12, round = 8 } = {}): void {
    const N = 96;
    const sp = (a: number, ex: number): V2 => {
      const c = Math.cos(a);
      const s = Math.sin(a);
      return [Math.sign(c) * Math.abs(c) ** (2 / ex), Math.sign(s) * Math.abs(s) ** (2 / ex)];
    };
    const inner: V2[] = [];
    const outer: V2[] = [];
    for (let i = 0; i <= N; i++) {
      const a = (i / N) * PI * 2 + PI / 4;
      const q = sp(a, n);
      const r = sp(a, round);
      inner.push([x + q[0] * hw, y + q[1] * hh]);
      outer.push([x + (r[0] < 0 ? r[0] * (hw + bl) : r[0] * (hw + br)), y + (r[1] < 0 ? r[1] * (hh + bb) : r[1] * (hh + bt))]);
    }
    const zf = z + depth;
    const front: V3 = [0, 0, 1];
    for (let i = 0; i < N; i++) {
      const A = inner[i];
      const B = inner[i + 1];
      const C = outer[i + 1];
      const D = outer[i];
      const u = (p: V2): V2 => [p[0] - x, p[1] - y];
      this.tri([[A[0], A[1], zf], [D[0], D[1], zf], [C[0], C[1], zf]], front, [u(A), u(D), u(C)], o);
      this.tri([[A[0], A[1], zf], [C[0], C[1], zf], [B[0], B[1], zf]], front, [u(A), u(C), u(B)], o);
      const ni: V3 = [x - (A[0] + B[0]) / 2, y - (A[1] + B[1]) / 2, 0];
      const li = Math.hypot(...ni) || 1;
      const nn: V3 = [ni[0] / li, ni[1] / li, 0.3];
      this.tri([[A[0], A[1], z], [A[0], A[1], zf], [B[0], B[1], zf]], nn, [[0, 0], [0, depth], [0.1, depth]], o);
      this.tri([[A[0], A[1], z], [B[0], B[1], zf], [B[0], B[1], z]], nn, [[0, 0], [0.1, depth], [0.1, 0]], o);
      const no = unit([(D[0] + C[0]) / 2 - x, (D[1] + C[1]) / 2 - y, 0]);
      this.tri([[D[0], D[1], zf], [D[0], D[1], z], [C[0], C[1], z]], no, [[0, depth], [0, 0], [0.1, 0]], o);
      this.tri([[D[0], D[1], zf], [C[0], C[1], z], [C[0], C[1], zf]], no, [[0, depth], [0.1, 0], [0.1, depth]], o);
    }
  }
}
