/**
 * Wire routing: wires bend around the nodes they are not connected to, so it is obvious what is wired to what.
 *
 * Pure geometry, no DOM. A wire that crosses nothing keeps today's cubic curve exactly. Otherwise it is routed through
 * the shortest path between the corners of the (grown) node rectangles in its way (a small visibility graph, A*), with a
 * short horizontal stub at each socket and rounded corners. A route that is missing or absurdly long falls back to the
 * plain curve, flagged so the view draws it above the nodes with a halo.
 */
import { wirePath, wirePoints } from '../lib/layout';

export interface Pt {
  x: number;
  y: number;
}
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
export type WireStyle = 'curved' | 'square';
export type RouteKind = 'plain' | 'routed' | 'fallback';
export interface Route {
  /** SVG path data. */
  d: string;
  /** The same path as a polyline (hit testing, cutting, drop-on-wire). */
  pts: Pt[];
  kind: RouteKind;
}

/** Clearance between a wire and a node it passes (lanes add up to 3 x LANE on top, so parallel wires do not overlap). */
export const MARGIN = 12;
export const LANE = 4;
const CORNER_R = 28;
const PAD = 180;
/** A route may not be longer than CAP_K x the direct distance + CAP_C. */
const CAP_K = 3;
const CAP_C = 700;
/** Cost discount for corners the previous route of this wire already used (keeps the side chosen while a node is dragged). */
const STICKY = 0.88;

const grow = (r: Rect, m: number): Rect => ({ x: r.x - m, y: r.y - m, w: r.w + 2 * m, h: r.h + 2 * m });
const hit = (a: Rect, b: Rect) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

/** Does the open segment p-q pass through the interior of r? (Liang-Barsky, strict). */
export function segHitsRect(p: Pt, q: Pt, r: Rect): boolean {
  const x0 = r.x + 1e-6;
  const x1 = r.x + r.w - 1e-6;
  const y0 = r.y + 1e-6;
  const y1 = r.y + r.h - 1e-6;
  if ((p.x <= x0 && q.x <= x0) || (p.x >= x1 && q.x >= x1) || (p.y <= y0 && q.y <= y0) || (p.y >= y1 && q.y >= y1)) return false;
  const dx = q.x - p.x;
  const dy = q.y - p.y;
  let t0 = 0;
  let t1 = 1;
  if (dx === 0) {
    if (p.x <= x0 || p.x >= x1) return false;
  } else {
    let ta = (x0 - p.x) / dx;
    let tb = (x1 - p.x) / dx;
    if (ta > tb) [ta, tb] = [tb, ta];
    if (ta > t0) t0 = ta;
    if (tb < t1) t1 = tb;
    if (t0 >= t1) return false;
  }
  if (dy === 0) {
    if (p.y <= y0 || p.y >= y1) return false;
  } else {
    let ta = (y0 - p.y) / dy;
    let tb = (y1 - p.y) / dy;
    if (ta > tb) [ta, tb] = [tb, ta];
    if (ta > t0) t0 = ta;
    if (tb < t1) t1 = tb;
  }
  return t1 - t0 > 1e-9;
}

export function pointInRect(p: Pt, r: Rect): boolean {
  return p.x > r.x && p.x < r.x + r.w && p.y > r.y && p.y < r.y + r.h;
}

function hashLane(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0;
  return Math.abs(h) % 4;
}

/** Sharp-cornered path data through a polyline. */
export function polyPath(pts: Pt[]): string {
  const f = (v: number) => Math.round(v * 100) / 100;
  return pts.map((p, i) => `${i ? 'L' : 'M'}${f(p.x)} ${f(p.y)}`).join('');
}

/** Drop repeated points and middle points of straight runs. */
function simplify(pts: Pt[]): Pt[] {
  const out: Pt[] = [];
  for (const p of pts) {
    const q = out[out.length - 1];
    if (q && Math.abs(q.x - p.x) < 0.01 && Math.abs(q.y - p.y) < 0.01) continue;
    out.push(p);
  }
  for (let i = out.length - 2; i > 0; i--) {
    const p = out[i - 1];
    const c = out[i];
    const n = out[i + 1];
    if ((Math.abs(p.x - c.x) < 0.01 && Math.abs(c.x - n.x) < 0.01) || (Math.abs(p.y - c.y) < 0.01 && Math.abs(c.y - n.y) < 0.01)) out.splice(i, 1);
  }
  return out;
}

const SQ_STUB = 24;
/**
 * The right-angle wire from an output `a` (leaves to the right) to an input `b` (enters from the left) when nothing is in
 * the way: one line, or three lines with the turn halfway, or (a wire that goes backwards) out, across and back in.
 */
export function squarePoints(a: Pt, b: Pt): Pt[] {
  if (Math.abs(a.y - b.y) < 0.01 && b.x >= a.x) return [a, b];
  if (b.x - a.x >= 2 * SQ_STUB) {
    const mx = (a.x + b.x) / 2;
    return simplify([a, { x: mx, y: a.y }, { x: mx, y: b.y }, b]);
  }
  const my = (a.y + b.y) / 2;
  const x1 = a.x + SQ_STUB;
  const x2 = b.x - SQ_STUB;
  return simplify([a, { x: x1, y: a.y }, { x: x1, y: my }, { x: x2, y: my }, { x: x2, y: b.y }, b]);
}
export function squarePath(a: Pt, b: Pt): string {
  return polyPath(squarePoints(a, b));
}

interface Obs {
  id: string;
  r: Rect;
}

interface Entry {
  head: string;
  sig: string;
  route: Route;
  /** Everything that can change this wire: its corridor and its path. */
  bounds: Rect;
  /** The plain curve and the routed path: the lines a node has to be near to matter. */
  guides: Pt[][];
  from: string;
  to: string;
  prev: Set<string>;
}

function bboxOf(pts: Iterable<Pt>): Rect {
  let x1 = Infinity,
    y1 = Infinity,
    x2 = -Infinity,
    y2 = -Infinity;
  for (const p of pts) {
    if (p.x < x1) x1 = p.x;
    if (p.y < y1) y1 = p.y;
    if (p.x > x2) x2 = p.x;
    if (p.y > y2) y2 = p.y;
  }
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}
function union(a: Rect, b: Rect): Rect {
  const x1 = Math.min(a.x, b.x);
  const y1 = Math.min(a.y, b.y);
  return { x: x1, y: y1, w: Math.max(a.x + a.w, b.x + b.w) - x1, h: Math.max(a.y + a.h, b.y + b.h) - y1 };
}

export class WireRouter {
  private rects = new Map<string, Rect>();
  private cache = new Map<string, Entry>();
  private dirty: Rect[] = [];
  private base = new Map<string, Rect>();
  private ghost: string | null = null;
  private style: WireStyle = 'curved';

  getStyle(): WireStyle {
    return this.style;
  }
  /** Curved or right-angled wires; every route is redone. */
  setStyle(style: WireStyle): void {
    if (style === this.style) return;
    this.style = style;
    this.cache.clear();
  }

  /** Replace every node rectangle (a full render). */
  setNodes(rects: ReadonlyMap<string, Rect>): void {
    this.rects = new Map(rects);
    this.dirty = [];
  }

  /** Move or remove (`null`) one node rectangle; remembers the old and new places so only the wires near them re-route. */
  setRect(id: string, r: Rect | null): void {
    const old = this.rects.get(id);
    if (old) this.dirty.push(old);
    if (r) {
      this.rects.set(id, r);
      this.dirty.push(r);
    } else this.rects.delete(id);
  }

  /**
   * A node that is being dragged is not in anybody's way: wires pass under it, which is how dropping it on a wire shows
   * (its own wires still go around it). `null` ends it.
   */
  setGhost(id: string | null): void {
    this.ghost = id;
  }

  /** Nodes dragged by these offsets from where they were when the drag started. */
  drag(offsets: ReadonlyMap<string, { dx: number; dy: number }>): void {
    this.dirty = [];
    for (const [id, o] of offsets) {
      const cur = this.rects.get(id);
      if (!cur) continue;
      let base = this.base.get(id);
      if (!base) this.base.set(id, (base = cur));
      this.setRect(id, { x: base.x + o.dx, y: base.y + o.dy, w: base.w, h: base.h });
    }
  }

  /** Back to the places the nodes were before the drag (the store brings the new ones with the next render). */
  endDrag(): void {
    for (const [id, r] of this.base) this.rects.set(id, r);
    this.base.clear();
    this.ghost = null;
    this.dirty = [];
  }

  /** Does the wire need a new route because a node moved into or out of its way since `clearDirty`? */
  touched(edgeId: string): boolean {
    const e = this.cache.get(edgeId);
    if (!e) return true;
    for (const d of this.dirty) if (hit(e.bounds, d)) return true;
    return false;
  }
  clearDirty(): void {
    this.dirty = [];
  }
  forget(edgeId: string): void {
    this.cache.delete(edgeId);
  }
  /** Drop cache entries of wires that no longer exist. */
  retain(ids: ReadonlySet<string>): void {
    for (const id of this.cache.keys()) if (!ids.has(id)) this.cache.delete(id);
  }

  route(edgeId: string, a: Pt, b: Pt, fromId: string, toId: string): Route {
    const lane = hashLane(edgeId);
    const head = `${this.style},${a.x},${a.y},${b.x},${b.y},${lane}`;
    const cached = this.cache.get(edgeId);
    if (cached && cached.head === head && this.signature(cached.bounds, cached.guides, cached.from, cached.to) === cached.sig) return cached.route;

    const res = this.compute(a, b, fromId, toId, lane, cached?.prev);
    // a node that moves into the curve's hull or the routed path (or out of it) can change this wire; nothing else can
    const dx = Math.max(48, Math.abs(b.x - a.x) * 0.5);
    const square = this.style === 'square';
    const plainPts = square ? squarePoints(a, b) : wirePoints(a, b, 32);
    const hull = square ? bboxOf(plainPts) : bboxOf([a, b, { x: a.x + dx, y: a.y }, { x: b.x - dx, y: b.y }]);
    const bounds = grow(union(hull, bboxOf(res.route.pts)), MARGIN + 3 * LANE + 6);
    const guides = [plainPts, res.route.pts];
    this.cache.set(edgeId, { head, sig: this.signature(bounds, guides, fromId, toId), route: res.route, bounds, guides, from: fromId, to: toId, prev: res.prev });
    return res.route;
  }

  /** The nodes (id and place) near the wire's curves: while it is unchanged, so is the route. */
  private signature(bounds: Rect, guides: Pt[][], from: string, to: string): string {
    let s = '';
    const reach = MARGIN + 3 * LANE + 4;
    for (const [id, r] of this.rects) {
      if (!hit(r, bounds)) continue;
      let near = id === from || id === to;
      if (id === this.ghost && !near) continue;
      if (!near) {
        const g = grow(r, reach);
        near = guides.some((pts) => pts.some((p, i) => i > 0 && segHitsRect(pts[i - 1], p, g)));
      }
      if (near) s += `|${id}:${r.x},${r.y},${r.w},${r.h}`;
    }
    return s;
  }

  private compute(a: Pt, b: Pt, fromId: string, toId: string, lane: number, prev: Set<string> | undefined) {
    const m = MARGIN + lane * LANE;
    const square = this.style === 'square';
    const plainPts = square ? squarePoints(a, b) : wirePoints(a, b, 32);
    const plain: Route = { d: square ? polyPath(plainPts) : wirePath(a, b), pts: plainPts, kind: 'plain' };
    const own = (id: string) => id === fromId || id === toId;
    const crosses = (pts: Pt[], r: Rect) => pts.some((p, i) => i > 0 && segHitsRect(pts[i - 1], p, r));
    /** The nodes whose grown rectangle the polyline passes through (the endpoints' own nodes by their bodies). */
    const inWay = (pts: Pt[], skip?: (id: string) => boolean): Obs[] => {
      const area = grow(bboxOf(pts), m);
      const out: Obs[] = [];
      for (const [id, r] of this.rects) if (hit(r, area) && !skip?.(id) && (id !== this.ghost || own(id)) && crosses(pts, own(id) ? grow(r, -1) : grow(r, m - 1))) out.push({ id, r });
      return out;
    };
    const first = inWay(plainPts);
    if (!first.length) return { route: plain, prev: new Set<string>() };

    // Start with the nodes in the way of the plain curve (and the endpoints' own nodes); each route is checked against every
    // node, and the ones it runs into are added for the next try.
    let obs: Obs[] = [...first];
    for (const id of [fromId, toId]) {
      const r = this.rects.get(id);
      if (r && !obs.some((o) => o.id === id)) obs.push({ id, r });
    }
    for (let attempt = 0; attempt < 6; attempt++) {
      const res = square ? routeSquare(a, b, obs, fromId, toId, m) : routeAround(a, b, obs, fromId, toId, m, prev);
      if (!res) break;
      const have = new Set(obs.map((o) => o.id));
      const extra = inWay(res.route.pts, (id) => have.has(id));
      if (!extra.length) return res;
      obs = [...obs, ...extra];
    }
    return { route: { ...plain, kind: 'fallback' as RouteKind }, prev: new Set<string>() };
  }
}

interface Vtx extends Pt {
  key: string;
}

interface Grown {
  id: string;
  raw: Rect;
  r: Rect;
}

/** The obstacles grown by the clearance; null when a node is too close to a socket's stub to pass. */
function growObstacles(obs: Obs[], a: Pt, b: Pt, s1: Pt, e1: Pt, fromId: string, toId: string, m: number): Grown[] | null {
  const grown = obs.map((o) => ({ id: o.id, raw: o.r, r: grow(o.r, m) }));
  // stubs: from the socket straight out. A node closer than the clearance only gets as much room as there is.
  const rawDist = (p: Pt, r: Rect) => Math.max(r.x - p.x, p.x - (r.x + r.w), r.y - p.y, p.y - (r.y + r.h));
  const stubs: [Pt, Pt, string][] = [
    [a, s1, fromId],
    [e1, b, toId],
  ];
  for (const g of grown) {
    let d = Infinity;
    for (const [p, q, selfId] of stubs) {
      if (g.id === selfId) continue;
      for (let k = 0; k <= 4; k++) d = Math.min(d, rawDist({ x: p.x + ((q.x - p.x) * k) / 4, y: p.y + ((q.y - p.y) * k) / 4 }, g.raw));
    }
    if (d < 5.5) return null;
    if (d - 1.5 < m) g.r = grow(g.raw, Math.max(0, d - 1.5));
  }
  return grown;
}

/** Right-angle route: A* over a sparse grid of lines along the grown nodes' edges, with a price on every turn. */
function routeSquare(a: Pt, b: Pt, all: Obs[], fromId: string, toId: string, m: number): { route: Route; prev: Set<string> } | null {
  const stub = m + 14;
  const s1: Pt = { x: a.x + stub, y: a.y };
  const e1: Pt = { x: b.x - stub, y: b.y };
  const grown = growObstacles(all, a, b, s1, e1, fromId, toId, m);
  if (!grown) return null;
  const rects = grown.map((g) => g.r);

  const lines = (base: number[], lo: (r: Rect) => number, hi: (r: Rect) => number) => {
    const v = [...base];
    for (const r of rects) v.push(lo(r) - 0.5, hi(r) + 0.5);
    v.sort((p, q) => p - q);
    const u: number[] = [];
    for (const x of v) if (!u.length || x - u[u.length - 1] > 0.4) u.push(x);
    const out = [...u];
    for (let i = 1; i < u.length; i++) out.push((u[i] + u[i - 1]) / 2);
    return out.sort((p, q) => p - q);
  };
  const xs = lines([s1.x, e1.x], (r) => r.x, (r) => r.x + r.w);
  const ys = lines([a.y, b.y], (r) => r.y, (r) => r.y + r.h);
  const nx = xs.length;
  const ny = ys.length;
  const ix = (x: number) => xs.findIndex((v) => Math.abs(v - x) < 0.5);
  const iy = (y: number) => ys.findIndex((v) => Math.abs(v - y) < 0.5);
  const si = ix(s1.x);
  const sj = iy(s1.y);
  const ei = ix(e1.x);
  const ej = iy(e1.y);
  if (si < 0 || sj < 0 || ei < 0 || ej < 0) return null;

  const BEND = 40;
  const DX = [1, 0, -1, 0];
  const DY = [0, 1, 0, -1];
  const inside = (i: number, j: number) => {
    const p = { x: xs[i], y: ys[j] };
    return rects.some((r) => pointInRect(p, r));
  };
  if (inside(si, sj) || inside(ei, ej)) return null;
  const N = nx * ny * 4;
  const g = new Float64Array(N).fill(Infinity);
  const par = new Int32Array(N).fill(-1);
  const done = new Uint8Array(N);
  const state = (i: number, j: number, d: number) => (j * nx + i) * 4 + d;
  const h = (i: number, j: number) => Math.abs(xs[i] - xs[ei]) + Math.abs(ys[j] - ys[ej]);
  // binary heap of [f, state]
  const heap: [number, number][] = [];
  const push = (f: number, st: number) => {
    heap.push([f, st]);
    let k = heap.length - 1;
    while (k > 0) {
      const p = (k - 1) >> 1;
      if (heap[p][0] <= heap[k][0]) break;
      [heap[p], heap[k]] = [heap[k], heap[p]];
      k = p;
    }
  };
  const pop = () => {
    const top = heap[0];
    const last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      let k = 0;
      for (;;) {
        let c = 2 * k + 1;
        if (c >= heap.length) break;
        if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++;
        if (heap[k][0] <= heap[c][0]) break;
        [heap[k], heap[c]] = [heap[c], heap[k]];
        k = c;
      }
    }
    return top;
  };
  const s0 = state(si, sj, 0);
  g[s0] = 0;
  push(h(si, sj), s0);
  let best = Infinity;
  let bestState = -1;
  while (heap.length) {
    const [f, st] = pop();
    if (f >= best) break;
    if (done[st]) continue;
    done[st] = 1;
    const d = st & 3;
    const cell = st >> 2;
    const i = cell % nx;
    const j = (cell - i) / nx;
    for (let nd = 0; nd < 4; nd++) {
      if (nd === ((d + 2) & 3)) continue; // no turning back on itself
      const ni = i + DX[nd];
      const nj = j + DY[nd];
      if (ni < 0 || nj < 0 || ni >= nx || nj >= ny || inside(ni, nj)) continue;
      const p = { x: xs[i], y: ys[j] };
      const q = { x: xs[ni], y: ys[nj] };
      if (rects.some((r) => segHitsRect(p, q, r))) continue;
      const g2 = g[st] + Math.abs(q.x - p.x) + Math.abs(q.y - p.y) + (nd !== d ? BEND : 0);
      const ns = state(ni, nj, nd);
      if (g2 >= g[ns]) continue;
      g[ns] = g2;
      par[ns] = st;
      push(g2 + h(ni, nj), ns);
      // arriving at the last stub point: the wire has to go on to the right, so coming from the right does not do
      if (ni === ei && nj === ej && nd !== 2) {
        const tot = g2 + (nd === 0 ? 0 : BEND);
        if (tot < best) {
          best = tot;
          bestState = ns;
        }
      }
    }
  }
  if (bestState < 0) return null;

  const mid: Pt[] = [];
  for (let st = bestState; st !== -1; st = par[st]) {
    const cell = st >> 2;
    const i = cell % nx;
    mid.push({ x: xs[i], y: ys[(cell - i) / nx] });
  }
  mid.reverse();
  const poly = simplify([a, ...mid, b]);
  const direct = Math.hypot(b.x - a.x, b.y - a.y);
  let len = 0;
  for (let i = 1; i < poly.length; i++) len += Math.abs(poly[i].x - poly[i - 1].x) + Math.abs(poly[i].y - poly[i - 1].y);
  if (!(len <= CAP_K * direct + CAP_C)) return null;
  return { route: { d: polyPath(poly), pts: poly, kind: 'routed' }, prev: new Set<string>() };
}

function routeAround(a: Pt, b: Pt, all: Obs[], fromId: string, toId: string, m: number, prev: Set<string> | undefined): { route: Route; prev: Set<string> } | null {
  const stub = m + 14;
  const s1: Vtx = { x: a.x + stub, y: a.y, key: 'S' };
  const e1: Vtx = { x: b.x - stub, y: b.y, key: 'E' };
  const direct = Math.hypot(b.x - a.x, b.y - a.y);

  const grown = growObstacles(all, a, b, s1, e1, fromId, toId, m);
  if (!grown) return null;

  const verts: Vtx[] = [s1, e1];
  const eps = 0.75;
  for (const g of grown) {
    const { x, y, w, h } = g.r;
    const cs: [number, number][] = [
      [x - eps, y - eps],
      [x + w + eps, y - eps],
      [x + w + eps, y + h + eps],
      [x - eps, y + h + eps],
    ];
    cs.forEach(([cx, cy], i) => {
      const p = { x: cx, y: cy };
      if (grown.some((o) => o !== g && pointInRect(p, o.r))) return;
      verts.push({ x: cx, y: cy, key: `${g.id}:${i}` });
    });
  }

  const n = verts.length;
  const vis = new Int8Array(n * n); // 0 unknown, 1 visible, 2 blocked
  const visible = (i: number, j: number): boolean => {
    const k = i < j ? i * n + j : j * n + i;
    let v = vis[k];
    if (v === 0) {
      v = 1;
      for (let o = 0; o < grown.length; o++) {
        if (segHitsRect(verts[i], verts[j], grown[o].r)) {
          v = 2;
          break;
        }
      }
      vis[k] = v;
    }
    return v === 1;
  };

  // A*
  const gScore = new Float64Array(n).fill(Infinity);
  const from = new Int32Array(n).fill(-1);
  const closed = new Uint8Array(n);
  const fScore = new Float64Array(n).fill(Infinity);
  const open: number[] = [0];
  gScore[0] = 0;
  fScore[0] = Math.hypot(s1.x - e1.x, s1.y - e1.y);
  while (open.length) {
    let bi = 0;
    for (let k = 1; k < open.length; k++) if (fScore[open[k]] < fScore[open[bi]]) bi = k;
    const cur = open[bi];
    if (cur === 1) break;
    open[bi] = open[open.length - 1];
    open.pop();
    closed[cur] = 1;
    for (let j = 0; j < n; j++) {
      if (j === cur || closed[j]) continue;
      let c = Math.hypot(verts[j].x - verts[cur].x, verts[j].y - verts[cur].y);
      if (prev?.has(verts[j].key) && (prev.has(verts[cur].key) || cur === 0)) c *= STICKY;
      const g2 = gScore[cur] + c;
      if (g2 >= gScore[j] || !visible(cur, j)) continue;
      if (g2 < gScore[j]) {
        if (gScore[j] === Infinity) open.push(j);
        gScore[j] = g2;
        from[j] = cur;
        fScore[j] = g2 + Math.hypot(verts[j].x - e1.x, verts[j].y - e1.y);
      }
    }
  }
  if (!isFinite(gScore[1])) return null;

  const idx: number[] = [];
  for (let i = 1; i !== -1; i = from[i]) idx.push(i);
  idx.reverse();
  const poly: Pt[] = [a, ...idx.map((i) => verts[i]), b];
  const keys = new Set(idx.map((i) => verts[i].key).filter((k) => k !== 'S' && k !== 'E'));

  let len = 0;
  for (let i = 1; i < poly.length; i++) len += Math.hypot(poly[i].x - poly[i - 1].x, poly[i].y - poly[i - 1].y);
  if (!(len <= CAP_K * direct + CAP_C) || poly.some((p) => !isFinite(p.x) || !isFinite(p.y))) return null;

  const sm = smooth(poly, m, grown.map((g) => grow(g.raw, (g.raw.x - g.r.x) * 0.5)));
  return { route: { d: sm.d, pts: sm.pts, kind: 'routed' }, prev: keys };
}

/** Round the corners of a polyline with quadratic curves; returns the path data and a sampled polyline. */
export function smooth(poly: Pt[], m: number, avoid: Rect[] = []): { d: string; pts: Pt[] } {
  const p = poly.filter((q, i) => i === 0 || Math.hypot(q.x - poly[i - 1].x, q.y - poly[i - 1].y) > 0.5);
  const f = (v: number) => Math.round(v * 100) / 100;
  let d = `M${f(p[0].x)} ${f(p[0].y)}`;
  const pts: Pt[] = [p[0]];
  for (let i = 1; i < p.length - 1; i++) {
    const c = p[i];
    const l1 = Math.hypot(c.x - p[i - 1].x, c.y - p[i - 1].y);
    const l2 = Math.hypot(p[i + 1].x - c.x, p[i + 1].y - c.y);
    const u = { x: (c.x - p[i - 1].x) / l1, y: (c.y - p[i - 1].y) / l1 };
    const v = { x: (p[i + 1].x - c.x) / l2, y: (p[i + 1].y - c.y) / l2 };
    const turn = Math.hypot(v.x - u.x, v.y - u.y);
    let r = Math.min(CORNER_R, l1 * 0.5, l2 * 0.5);
    if (turn > 1e-6) r = Math.min(r, ((m - 3) * 4) / turn);
    // the rounded corner may not cut into a node: shrink it until it clears them
    let arc: Pt[] = [];
    for (let tries = 0; tries < 5; tries++, r *= 0.5) {
      const p0 = { x: c.x - u.x * r, y: c.y - u.y * r };
      const p2 = { x: c.x + v.x * r, y: c.y + v.y * r };
      arc = [p0];
      for (let k = 1; k < 6; k++) {
        const t = k / 6;
        const w = 1 - t;
        arc.push({ x: w * w * p0.x + 2 * w * t * c.x + t * t * p2.x, y: w * w * p0.y + 2 * w * t * c.y + t * t * p2.y });
      }
      arc.push(p2);
      if (!avoid.some((rc) => arc.some((q, k) => k > 0 && segHitsRect(arc[k - 1], q, rc)))) break;
      if (tries === 4) arc = [c];
    }
    if (arc.length === 1) {
      d += `L${f(c.x)} ${f(c.y)}`;
      pts.push(c);
    } else {
      d += `L${f(arc[0].x)} ${f(arc[0].y)}Q${f(c.x)} ${f(c.y)} ${f(arc[6].x)} ${f(arc[6].y)}`;
      pts.push(...arc);
    }
  }
  const last = p[p.length - 1];
  d += `L${f(last.x)} ${f(last.y)}`;
  pts.push(last);
  return { d, pts };
}
