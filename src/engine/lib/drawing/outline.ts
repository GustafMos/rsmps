/**
 * Draw node: items -> flat triangles in pixels (pure, no GPU). The renderer marks them in a stencil, so triangles may overlap freely:
 * a stroke is just one quad per segment plus round joins and caps, a fill is a fan from its first point.
 */
import type { Item, Matrix, RGBA, Sub } from './model';

/** Largest distance, in pixels, between the drawn curve or circle and the true one. */
const TOLERANCE = 0.2;

export interface Line {
  /** x, y pairs in pixels. */
  p: number[];
  /** Half the width at each point, in pixels. */
  r: number[];
  closed: boolean;
}

/** One stencil-then-cover step: `count` vertices from `first` of the triangles, painted in `color` within `box`. */
export interface Shape {
  mode: 'stroke' | 'nonzero' | 'evenodd';
  erase: boolean;
  color: RGBA;
  first: number;
  count: number;
  box: [number, number, number, number];
}
export interface Mesh {
  /** x, y per vertex, 3 vertices per triangle. */
  tri: Float32Array;
  shapes: Shape[];
}

/**
 * The two Bezier control points of the smooth curve's piece from point `i` to the next one: centripetal Catmull-Rom. `xs`, `ys`
 * hold at least 3 points, none on top of its neighbour. Also used by svg.ts, so a saved SVG is the same curve.
 */
export function curveControls(xs: number[], ys: number[], i: number, closed: boolean): [number, number, number, number] {
  const n = xs.length;
  const x1 = xs[i];
  const y1 = ys[i];
  const x2 = xs[(i + 1) % n];
  const y2 = ys[(i + 1) % n];
  // neighbours; an open end is reflected
  const has0 = closed || i > 0;
  const has3 = closed || i + 2 < n;
  const x0 = has0 ? xs[(i - 1 + n) % n] : 2 * x1 - x2;
  const y0 = has0 ? ys[(i - 1 + n) % n] : 2 * y1 - y2;
  const x3 = has3 ? xs[(i + 2) % n] : 2 * x2 - x1;
  const y3 = has3 ? ys[(i + 2) % n] : 2 * y2 - y1;
  // centripetal knot spacing (square root of the distance), as Bezier control points
  const d1 = Math.sqrt(Math.hypot(x1 - x0, y1 - y0)) || 1e-4;
  const d2 = Math.sqrt(Math.hypot(x2 - x1, y2 - y1)) || 1e-4;
  const d3 = Math.sqrt(Math.hypot(x3 - x2, y3 - y2)) || 1e-4;
  const k1 = 3 * d1 * (d1 + d2);
  const k2 = 3 * d3 * (d3 + d2);
  const m1 = 2 * d1 * d1 + 3 * d1 * d2 + d2 * d2;
  const m2 = 2 * d3 * d3 + 3 * d3 * d2 + d2 * d2;
  return [
    (d1 * d1 * x2 - d2 * d2 * x0 + m1 * x1) / k1,
    (d1 * d1 * y2 - d2 * d2 * y0 + m1 * y1) / k1,
    (d3 * d3 * x1 - d2 * d2 * x3 + m2 * x2) / k2,
    (d3 * d3 * y1 - d2 * d2 * y3 + m2 * y2) / k2,
  ];
}

/** The points of a sub path in pixels: a smooth one is a centripetal Catmull-Rom curve cut finely enough for its size on screen. */
export function flatten(sub: Sub, smooth: boolean, m: Matrix, half = 0): Line {
  const [a, b, c, d, e, f] = m;
  const xs: number[] = [];
  const ys: number[] = [];
  const rs: number[] = [];
  for (let i = 0; i < sub.p.length; i += 2) {
    const x = a * sub.p[i] + c * sub.p[i + 1] + e;
    const y = b * sub.p[i] + d * sub.p[i + 1] + f;
    const r = half * (sub.w ? 0.25 + 0.75 * sub.w[i / 2] : 1);
    const n = xs.length;
    // points on top of each other have no direction: keep one, at the heavier pressure
    if (n && Math.abs(x - xs[n - 1]) < 0.01 && Math.abs(y - ys[n - 1]) < 0.01) rs[n - 1] = Math.max(rs[n - 1], r);
    else {
      xs.push(x);
      ys.push(y);
      rs.push(r);
    }
  }
  let n = xs.length;
  if (sub.closed && n > 2 && Math.abs(xs[0] - xs[n - 1]) < 0.01 && Math.abs(ys[0] - ys[n - 1]) < 0.01) n--;
  const closed = !!sub.closed && n > 2;
  const line: Line = { p: [], r: [], closed };
  const put = (x: number, y: number, r: number) => {
    line.p.push(x, y);
    line.r.push(r);
  };
  if (!smooth || n < 3) {
    for (let i = 0; i < n; i++) put(xs[i], ys[i], rs[i]);
    return line;
  }
  const segs = closed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const i1 = i;
    const i2 = (i + 1) % n;
    const x1 = xs[i1];
    const y1 = ys[i1];
    const x2 = xs[i2];
    const y2 = ys[i2];
    const [bx, by, cx, cy] = curveControls(xs, ys, i, closed);
    // Wang's formula: how many straight pieces keep the curve within the tolerance
    const bend = Math.max(Math.hypot(x1 - 2 * bx + cx, y1 - 2 * by + cy), Math.hypot(bx - 2 * cx + x2, by - 2 * cy + y2));
    const steps = Math.min(512, Math.max(1, Math.ceil(Math.sqrt((0.75 * bend) / TOLERANCE))));
    for (let j = 0; j < steps; j++) {
      const t = j / steps;
      const s = 1 - t;
      const q0 = s * s * s;
      const q1 = 3 * s * s * t;
      const q2 = 3 * s * t * t;
      const q3 = t * t * t;
      put(q0 * x1 + q1 * bx + q2 * cx + q3 * x2, q0 * y1 + q1 * by + q2 * cy + q3 * y2, rs[i1] + (rs[i2] - rs[i1]) * t);
    }
  }
  if (!closed) put(xs[n - 1], ys[n - 1], rs[n - 1]);
  return line;
}

export function lineLength({ p, closed }: Line): number {
  let len = 0;
  for (let i = 2; i < p.length; i += 2) len += Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]);
  if (closed && p.length > 2) len += Math.hypot(p[0] - p[p.length - 2], p[1] - p[p.length - 1]);
  return len;
}

/** The first `length` pixels of a line (no longer closed). */
export function trimLine(line: Line, length: number): Line {
  const { p, r, closed } = line;
  const n = r.length;
  const out: Line = { p: [p[0], p[1]], r: [r[0]], closed: false };
  let left = length;
  for (let i = 1; i < n + (closed ? 1 : 0); i++) {
    const a = i - 1;
    const b = i % n;
    const l = Math.hypot(p[b * 2] - p[a * 2], p[b * 2 + 1] - p[a * 2 + 1]);
    const t = l > left ? left / l : 1;
    out.p.push(p[a * 2] + (p[b * 2] - p[a * 2]) * t, p[a * 2 + 1] + (p[b * 2 + 1] - p[a * 2 + 1]) * t);
    out.r.push(r[a] + (r[b] - r[a]) * t);
    left -= l;
    if (left <= 0) break;
  }
  return out;
}

/** A growing list of vertices that keeps track of the box around the current shape. */
class Triangles {
  data = new Float32Array(1 << 14);
  n = 0;
  box: Shape['box'] = [0, 0, 0, 0];

  start() {
    this.box = [Infinity, Infinity, -Infinity, -Infinity];
  }

  add(x0: number, y0: number, x1: number, y1: number, x2: number, y2: number) {
    if (this.n + 6 > this.data.length) {
      const more = new Float32Array(this.data.length * 2);
      more.set(this.data);
      this.data = more;
    }
    const d = this.data;
    const n = this.n;
    d[n] = x0;
    d[n + 1] = y0;
    d[n + 2] = x1;
    d[n + 3] = y1;
    d[n + 4] = x2;
    d[n + 5] = y2;
    this.n = n + 6;
    const b = this.box;
    b[0] = Math.min(b[0], x0, x1, x2);
    b[1] = Math.min(b[1], y0, y1, y2);
    b[2] = Math.max(b[2], x0, x1, x2);
    b[3] = Math.max(b[3], y0, y1, y2);
  }

  /** A pie slice of radius `r` round (x, y), from angle `from` turning by `sweep`. */
  fan(x: number, y: number, r: number, from: number, sweep: number) {
    const step = 2 * Math.acos(Math.max(0, 1 - TOLERANCE / Math.max(r, TOLERANCE)));
    const k = Math.max(1, Math.ceil(Math.abs(sweep) / step));
    let px = x + Math.cos(from) * r;
    let py = y + Math.sin(from) * r;
    for (let i = 1; i <= k; i++) {
      const a = from + (sweep * i) / k;
      const nx = x + Math.cos(a) * r;
      const ny = y + Math.sin(a) * r;
      this.add(x, y, px, py, nx, ny);
      px = nx;
      py = ny;
    }
  }

  /** A line with round caps and joins; a single point is a dot. */
  stroke({ p, r, closed }: Line) {
    const n = r.length;
    if (n === 1) return this.fan(p[0], p[1], r[0], 0, Math.PI * 2);
    const segs = closed ? n : n - 1;
    let first = 0;
    let prev = 0;
    for (let i = 0; i < segs; i++) {
      const j = (i + 1) % n;
      const x0 = p[i * 2];
      const y0 = p[i * 2 + 1];
      const x1 = p[j * 2];
      const y1 = p[j * 2 + 1];
      const dir = Math.atan2(y1 - y0, x1 - x0);
      const len = Math.hypot(x1 - x0, y1 - y0) || 1;
      const nx = -(y1 - y0) / len;
      const ny = (x1 - x0) / len;
      const r0 = r[i];
      const r1 = r[j];
      this.add(x0 + nx * r0, y0 + ny * r0, x0 - nx * r0, y0 - ny * r0, x1 + nx * r1, y1 + ny * r1);
      this.add(x1 + nx * r1, y1 + ny * r1, x0 - nx * r0, y0 - ny * r0, x1 - nx * r1, y1 - ny * r1);
      if (i === 0) first = dir;
      else this.join(x0, y0, r0, prev, dir);
      prev = dir;
    }
    if (closed) this.join(p[0], p[1], r[0], prev, first);
    else {
      this.fan(p[0], p[1], r[0], first + Math.PI / 2, Math.PI);
      this.fan(p[n * 2 - 2], p[n * 2 - 1], r[n - 1], prev - Math.PI / 2, Math.PI);
    }
  }

  /** Fill the gap on the outer side of a corner, from direction `a` to direction `b`. */
  join(x: number, y: number, r: number, a: number, b: number) {
    let turn = b - a;
    if (turn > Math.PI) turn -= Math.PI * 2;
    else if (turn < -Math.PI) turn += Math.PI * 2;
    if (Math.abs(turn) * r < 0.05) return;
    this.fan(x, y, r, a + (turn > 0 ? -Math.PI / 2 : Math.PI / 2), turn);
  }
}

/**
 * The drawing as triangles. `m` maps drawing units to pixels. `drawn` (0..1) is how much of it is there, by length over all items in
 * order: strokes grow along their line; fills and erasers appear when their item is complete.
 */
export function buildMesh(items: Item[], m: Matrix, drawn = 1): Mesh {
  const k = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));
  const flat = items.map((item) => {
    const half = ((item.width ?? 0) * k) / 2;
    const lines = item.subs.map((s) => flatten(s, !!item.smooth, m, half));
    // a dot counts as long as it is wide, so it has its own moment
    const lengths = lines.map((l) => Math.max(lineLength(l), half * 2));
    return { item, half, lines, lengths, length: lengths.reduce((a, b) => a + b, 0) };
  });
  const budget = drawn >= 1 ? Infinity : Math.max(0, drawn) * flat.reduce((n, f) => n + f.length, 0);
  const tri = new Triangles();
  const shapes: Shape[] = [];
  const shape = (mode: Shape['mode'], erase: boolean, color: RGBA, build: () => void) => {
    const first = tri.n / 2;
    tri.start();
    build();
    const count = tri.n / 2 - first;
    if (count) shapes.push({ mode, erase, color, first, count, box: tri.box });
  };
  let done = 0;
  for (const { item, half, lines, lengths, length } of flat) {
    const left = budget - done;
    done += length;
    if (left <= 0) break;
    const whole = left >= length - 1e-6;
    const erase = !!item.erase;
    if (!whole && erase) continue;
    // an eraser removes fully unless it carries a see-through colour; without a fill it erases along its line
    const fill = item.fill;
    const stroke = item.stroke ?? (erase && !fill ? ([0, 0, 0, 1] as RGBA) : undefined);
    if (fill && whole) {
      shape(item.rule === 'evenodd' ? 'evenodd' : 'nonzero', erase, fill, () => {
        for (const { p } of lines) {
          for (let i = 4; i < p.length; i += 2) tri.add(p[0], p[1], p[i - 2], p[i - 1], p[i], p[i + 1]);
        }
      });
    }
    if (stroke && half > 0) {
      shape('stroke', erase, stroke, () => {
        let room = left;
        for (let i = 0; i < lines.length && room > 0; i++) {
          tri.stroke(room >= lengths[i] - 1e-6 || lines[i].r.length < 2 ? lines[i] : trimLine(lines[i], room));
          room -= lengths[i];
        }
      });
    }
  }
  return { tri: tri.data.subarray(0, tri.n), shapes };
}
