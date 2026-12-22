/**
 * The solids, outlines and paths a recipe can make. PURE and deterministic. Solids are EditMesh in engine space; winding is made
 * outward at the end (orient), so the builders only have to be consistent.
 */
import { compact, type EditMesh, type V3 } from '../mesh-edit';
import { add, cross, dot, len, mul, sub, unit } from '../mesh-tools-util';

export type P2 = [number, number];

/** Positive when a closed shape's faces look outward (engine space is mirrored, hence the minus). */
export function signedVolume(m: EditMesh): number {
  let v = 0;
  for (const f of m.f) {
    const a = f[0] * 3;
    for (let i = 1; i + 1 < f.length; i++) {
      const b = f[i] * 3;
      const c = f[i + 1] * 3;
      v -=
        (m.v[a] * (m.v[b + 1] * m.v[c + 2] - m.v[b + 2] * m.v[c + 1]) +
          m.v[a + 1] * (m.v[b + 2] * m.v[c] - m.v[b] * m.v[c + 2]) +
          m.v[a + 2] * (m.v[b] * m.v[c + 1] - m.v[b + 1] * m.v[c])) /
        6;
    }
  }
  return v;
}

export const orient = (m: EditMesh): EditMesh => (signedVolume(m) < 0 ? { v: m.v, f: m.f.map((f) => f.slice().reverse()) } : m);

export function box(w: number, h: number, d: number): EditMesh {
  const v: number[] = [];
  for (let i = 0; i < 8; i++) v.push(i & 1 ? w / 2 : -w / 2, i & 2 ? h / 2 : -h / 2, i & 4 ? d / 2 : -d / 2);
  // consistent winding: every edge is run once each way
  return orient({ v, f: [[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]] });
}

/** A cylinder or cone along Y, flat n-gon caps; a radius of 0 gives a point. */
export function cone(r1: number, r2: number, h: number, sides: number): EditMesh {
  const v: number[] = [];
  const ring = (r: number, y: number): number[] => {
    if (r <= 0) {
      v.push(0, y, 0);
      return [v.length / 3 - 1];
    }
    return Array.from({ length: sides }, (_, i) => {
      const a = (i / sides) * Math.PI * 2;
      v.push(r * Math.cos(a), y, r * Math.sin(a));
      return v.length / 3 - 1;
    });
  };
  const lo = ring(r1, -h / 2);
  const hi = ring(r2, h / 2);
  const f: number[][] = [];
  for (let i = 0; i < sides; i++) {
    const j = (i + 1) % sides;
    const face = [lo[i % lo.length], lo[j % lo.length], hi[j % hi.length], hi[i % hi.length]].filter((x, k, a) => x !== a[(k + 1) % a.length]);
    f.push(face);
  }
  if (lo.length > 1) f.push(lo.slice().reverse());
  if (hi.length > 1) f.push(hi.slice());
  return orient({ v, f });
}

/** A closed outline of (radius, y) points turned round the Y axis. Points on the axis stay single points. */
export function lathe(outline: P2[], steps: number): EditMesh {
  const v: number[] = [];
  const rings = outline.map(([x, y]) => {
    if (x <= 1e-9) {
      v.push(0, y, 0);
      return [v.length / 3 - 1];
    }
    return Array.from({ length: steps }, (_, s) => {
      const a = (s / steps) * Math.PI * 2;
      v.push(x * Math.cos(a), y, x * Math.sin(a));
      return v.length / 3 - 1;
    });
  });
  const f: number[][] = [];
  rings.forEach((a, i) => {
    const b = rings[(i + 1) % rings.length];
    if (a.length === 1 && b.length === 1) return;
    for (let s = 0; s < steps; s++) {
      const t = (s + 1) % steps;
      f.push([a[s % a.length], b[s % b.length], b[t % b.length], a[t % a.length]].filter((x, k, l) => x !== l[(k + 1) % l.length]));
    }
  });
  return orient({ v, f });
}

/** Sphere rows from pole to pole. */
export function sphere(r: number, segs: number): EditMesh {
  const rows = Math.max(2, Math.round(segs / 2));
  const half: P2[] = Array.from({ length: rows + 1 }, (_, i) => {
    const t = (i / rows) * Math.PI;
    return [i === 0 || i === rows ? 0 : r * Math.sin(t), -r * Math.cos(t)];
  });
  return lathe(half, segs);
}

export const torus = (R: number, r: number, segs: number, sides: number): EditMesh =>
  lathe(
    Array.from({ length: sides }, (_, i): P2 => [R + r * Math.cos((i / sides) * Math.PI * 2), r * Math.sin((i / sides) * Math.PI * 2)]),
    segs,
  );

export const tube = (r: number, wall: number, h: number, sides: number): EditMesh => lathe([[r - wall, -h / 2], [r, -h / 2], [r, h / 2], [r - wall, h / 2]], sides);

/** An outline pushed out along Z, centred. */
export function slab(outline: P2[], depth: number): EditMesh {
  const n = outline.length;
  const v: number[] = [];
  for (const z of [-depth / 2, depth / 2]) for (const [x, y] of outline) v.push(x, y, z);
  const f: number[][] = [];
  f.push(Array.from({ length: n }, (_, i) => n - 1 - i));
  f.push(Array.from({ length: n }, (_, i) => n + i));
  for (let i = 0; i < n; i++) f.push([i, (i + 1) % n, n + ((i + 1) % n), n + i]);
  return orient({ v, f });
}

// ---- outlines --------------------------------------------------------------------------------------------------------------

export const rect = (w: number, h: number): P2[] => [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]];

export function rrect(w: number, h: number, r: number, steps = 6): P2[] {
  const rr = Math.min(r, w / 2, h / 2);
  if (rr <= 0) return rect(w, h);
  const out: P2[] = [];
  const STEPS = steps;
  const corners: [number, number, number][] = [[w / 2 - rr, -h / 2 + rr, -90], [w / 2 - rr, h / 2 - rr, 0], [-w / 2 + rr, h / 2 - rr, 90], [-w / 2 + rr, -h / 2 + rr, 180]];
  for (const [cx, cy, a0] of corners) {
    for (let i = 0; i <= STEPS; i++) {
      const a = ((a0 + (90 * i) / STEPS) * Math.PI) / 180;
      const p: P2 = [cx + rr * Math.cos(a), cy + rr * Math.sin(a)];
      const last = out[out.length - 1];
      if (!last || Math.hypot(p[0] - last[0], p[1] - last[1]) > 1e-7) out.push(p);
    }
  }
  if (Math.hypot(out[0][0] - out[out.length - 1][0], out[0][1] - out[out.length - 1][1]) <= 1e-7) out.pop();
  return out;
}

export const ellipse = (w: number, h: number, n: number): P2[] => Array.from({ length: n }, (_, i): P2 => [(w / 2) * Math.cos((i / n) * Math.PI * 2), (h / 2) * Math.sin((i / n) * Math.PI * 2)]);

/** The points of an arc from a0 to a1 degrees, closed by its chord. A whole turn is a circle. */
export function arc(r: number, a0: number, a1: number, n: number): P2[] {
  const full = Math.abs(a1 - a0) >= 360 - 1e-9;
  const count = full ? n : n + 1;
  return Array.from({ length: count }, (_, i): P2 => {
    const a = ((a0 + ((a1 - a0) * i) / n) * Math.PI) / 180;
    return [r * Math.cos(a), r * Math.sin(a)];
  });
}

export const area2 = (pts: P2[]): number => pts.reduce((s, [x, y], i) => s + x * pts[(i + 1) % pts.length][1] - pts[(i + 1) % pts.length][0] * y, 0) / 2;

/** Does a closed outline cross or touch itself? */
/** The first two edges that cross (edge i runs from point i to the next), or null. */
export function selfCrossing(pts: P2[]): [number, number] | null {
  const side = (a: P2, b: P2, c: P2) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      const [a, b, c, d] = [pts[i], pts[(i + 1) % n], pts[j], pts[(j + 1) % n]];
      if (side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0) return [i, j];
    }
  }
  return null;
}

// ---- pipe ------------------------------------------------------------------------------------------------------------------

/** Replace each corner of a path by a short curve reaching at most `round` (and half of each leg) back along it. */
export function roundPath(pts: V3[], round: number, closed: boolean, steps = 6): V3[] {
  const out: V3[] = [];
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const p = pts[i];
    if (!closed && (i === 0 || i === n - 1)) {
      out.push(p);
      continue;
    }
    const a = pts[(i + n - 1) % n];
    const b = pts[(i + 1) % n];
    const t = Math.min(round, len(sub(a, p)) / 2, len(sub(b, p)) / 2);
    const straight = dot(unit(sub(p, a)), unit(sub(b, p))) > 0.9999;
    if (t <= 1e-9 || straight) {
      out.push(p);
      continue;
    }
    const s = add(p, mul(unit(sub(a, p)), t));
    const e = add(p, mul(unit(sub(b, p)), t));
    const STEPS = steps;
    for (let k = 0; k <= STEPS; k++) {
      const u = k / STEPS;
      out.push(add(add(mul(s, (1 - u) * (1 - u)), mul(p, 2 * u * (1 - u))), mul(e, u * u)));
    }
  }
  // two curves that meet in the middle of a leg give the same point twice
  const clean = out.filter((p, i) => i === 0 || len(sub(p, out[i - 1])) > 1e-6);
  if (closed && clean.length > 1 && len(sub(clean[0], clean[clean.length - 1])) <= 1e-6) clean.pop();
  return clean;
}

/** One flowing curve through every point (centripetal Catmull-Rom, so it never loops or overshoots badly), `steps` pieces per leg. */
export function splinePath(pts: V3[], steps: number, closed: boolean): V3[] {
  const n = pts.length;
  if (n < 3) return pts;
  const at = (i: number): V3 => (closed ? pts[(i + n) % n] : i < 0 ? sub(mul(pts[0], 2), pts[1]) : i >= n ? sub(mul(pts[n - 1], 2), pts[n - 2]) : pts[i]);
  const out: V3[] = [];
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    const gap = (p: V3, q: V3) => Math.max(1e-9, Math.sqrt(len(sub(q, p))));
    const t1 = gap(a, b), t2 = t1 + gap(b, c), t3 = t2 + gap(c, d);
    const mixAt = (p: V3, q: V3, u: number, v: number, t: number): V3 => add(mul(p, (v - t) / (v - u)), mul(q, (t - u) / (v - u)));
    for (let k = 0; k < steps; k++) {
      const t = t1 + ((t2 - t1) * k) / steps;
      const ab = mixAt(a, b, 0, t1, t), bc = mixAt(b, c, t1, t2, t), cd = mixAt(c, d, t2, t3, t);
      out.push(mixAt(mixAt(ab, bc, 0, t2, t), mixAt(bc, cd, t1, t3, t), t1, t2, t));
    }
  }
  if (!closed) out.push(pts[n - 1]);
  return out;
}

/** One "right" and "up" per point of a path, carried along it without sudden turns. `seam` is the twist that closes a loop. Null when the path doubles back. */
function frames(pts: V3[], closed: boolean): { u: V3[]; w: V3[]; seam: number } | null {
  const n = pts.length;
  if (n < 2 || (closed && n < 3)) return null;
  const legs: V3[] = [];
  for (let i = 0; i < (closed ? n : n - 1); i++) legs.push(unit(sub(pts[(i + 1) % n], pts[i])));
  const tangent: V3[] = pts.map((_, i) => {
    const before = closed ? legs[(i + n - 1) % n] : legs[Math.max(0, i - 1)];
    const after = closed ? legs[i] : legs[Math.min(n - 2, i)];
    return unit(add(before, after));
  });
  for (let i = 0; i < legs.length; i++) {
    const prev = i ? legs[i - 1] : closed ? legs[legs.length - 1] : null;
    if (prev && dot(prev, legs[i]) < -0.985) return null;
  }
  // carry one "up" direction along the path, so the tube does not twist
  const first = unit(cross(Math.abs(tangent[0][1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], tangent[0]));
  const normals: V3[] = [first];
  for (let i = 1; i < n; i++) {
    const prev = normals[i - 1];
    normals.push(unit(sub(prev, mul(tangent[i], dot(prev, tangent[i])))));
  }
  let seam = 0;
  if (closed) {
    const back = unit(sub(normals[n - 1], mul(tangent[0], dot(normals[n - 1], tangent[0]))));
    seam = Math.atan2(dot(cross(back, first), tangent[0]), dot(back, first));
  }
  return { u: normals, w: normals.map((u, i) => cross(tangent[i], u)), seam };
}

/** Rings of points joined up, with flat ends when the path is open. */
function skin(v: number[], n: number, sides: number, closed: boolean): EditMesh {
  const f: number[][] = [];
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const a = i * sides;
    const b = ((i + 1) % n) * sides;
    for (let s = 0; s < sides; s++) {
      const t = (s + 1) % sides;
      f.push([a + s, a + t, b + t, b + s]);
    }
  }
  if (!closed) {
    f.push(Array.from({ length: sides }, (_, s) => sides - 1 - s));
    f.push(Array.from({ length: sides }, (_, s) => (n - 1) * sides + s));
  }
  return orient(compact({ v, f }).mesh);
}

/** A round tube along the points. Closed paths make a loop with no ends; open ones get flat caps. Returns null when the path doubles back. */
export function pipe(r: number, pts: V3[], sides: number, closed: boolean): EditMesh | null {
  const frame = frames(pts, closed);
  if (!frame) return null;
  const n = pts.length;
  const v: number[] = [];
  for (let i = 0; i < n; i++) {
    for (let s = 0; s < sides; s++) {
      const a = (s / sides) * Math.PI * 2 + (frame.seam * i) / n;
      const p = add(pts[i], add(mul(frame.u[i], r * Math.cos(a)), mul(frame.w[i], r * Math.sin(a))));
      v.push(p[0], p[1], p[2]);
    }
  }
  return skin(v, n, sides, closed);
}

/** Extra points on long legs, so a twist or a change of size runs smoothly along them. */
export function divide(pts: V3[], pieces: number): V3[] {
  const total = pts.reduce((s, p, i) => (i ? s + len(sub(p, pts[i - 1])) : 0), 0);
  const out: V3[] = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const n = Math.max(1, Math.round((len(sub(pts[i], pts[i - 1])) / total) * pieces));
    for (let k = 1; k <= n; k++) out.push(add(pts[i - 1], mul(sub(pts[i], pts[i - 1]), k / n)));
  }
  return out;
}

/** Any outline pushed along a path: outline x is to the side, y is up on a level path. `end` = size at the end, `twist` degrees over the whole length. */
export function sweep(outline: P2[], pts: V3[], closed: boolean, twist: number, end: number): EditMesh | null {
  const frame = frames(pts, closed);
  if (!frame) return null;
  const n = pts.length;
  const along = [0];
  for (let i = 1; i < n; i++) along.push(along[i - 1] + len(sub(pts[i], pts[i - 1])));
  const total = along[n - 1] + (closed ? len(sub(pts[0], pts[n - 1])) : 0);
  const v: number[] = [];
  for (let i = 0; i < n; i++) {
    const t = along[i] / total;
    const a = (frame.seam * i) / n + ((twist * Math.PI) / 180) * t;
    const k = 1 + (end - 1) * t;
    for (const [x, y] of outline) {
      const [rx, ry] = [(x * Math.cos(a) - y * Math.sin(a)) * k, (x * Math.sin(a) + y * Math.cos(a)) * k];
      const p = add(pts[i], add(mul(frame.u[i], rx), mul(frame.w[i], ry)));
      v.push(p[0], p[1], p[2]);
    }
  }
  return skin(v, n, outline.length, closed);
}
