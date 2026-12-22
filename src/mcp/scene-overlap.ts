/**
 * What make_scene says about parts that cut into each other, and about wheels that do not touch the ground (or hover or sink for a stretch of the clip). It walks the graph it just
 * built (Group 3D, Model Array, Follow Path: the engine's own matrices) at a dozen moments of the clip, on the CPU. Parts of one group are
 * meant to overlap (a handle in a mug) and are left alone, except a turning part (roll, spin) against what does not turn with it.
 * Overlap depth: points of one surface found inside the other, the farthest from its surface.
 */
import { spinPhase } from '../engine/lib/gen-common';
import { applyPoint, middleOf, movePart } from '../engine/lib/place-parts';
import { bodyPoseAt, ridePoseAt } from '../engine/lib/ride';
import { groupMatrix, type GroupParams } from '../engine/nodes/mesh3d/group-3d.node';
import type { ModelPart, MotionValue, Vec3 } from '../engine/types';
import { clockAt, GROUP_BASE, type Build, type Built, type Ride } from './scene-build';

const SAMPLES = 12;
const BUDGET_MS = 1500;
const LINES = 6;
const RESTING = 0.003;

// ---- a surface to ask ------------------------------------------------------------------------------------------------------

type Tri = [number, number, number, number, number, number, number, number, number];
interface Node {
  lo: number[];
  hi: number[];
  tris?: Tri[];
  kids?: [Node, Node];
}
interface Solid {
  tree: Node;
  closed: boolean;
  /** Points spread over the surface. */
  points: Vec3[];
}

function treeOf(tris: Tri[]): Node {
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (const t of tris) for (let i = 0; i < 9; i++) (lo[i % 3] = Math.min(lo[i % 3], t[i])), (hi[i % 3] = Math.max(hi[i % 3], t[i]));
  if (tris.length <= 6) return { lo, hi, tris };
  const size = hi.map((v, i) => v - lo[i]);
  const a = size.indexOf(Math.max(...size));
  const sorted = tris.slice().sort((x, y) => x[a] + x[a + 3] + x[a + 6] - (y[a] + y[a + 3] + y[a + 6]));
  const half = sorted.length >> 1;
  return { lo, hi, kids: [treeOf(sorted.slice(0, half)), treeOf(sorted.slice(half))] };
}

const solids = new WeakMap<object, Solid>();

function solidOf(mesh: ModelPart['mesh']): Solid {
  let s = solids.get(mesh);
  if (s) return s;
  const { positions: p, indices } = mesh;
  const at = (i: number): number[] => [p[i * 3], p[i * 3 + 1], p[i * 3 + 2]];
  const size = Math.max(...mesh.bounds.max.map((v, i) => v - mesh.bounds.min[i]), 1e-9);
  const tris: Tri[] = [];
  const edges = new Map<string, number>();
  const key = (v: number[]) => v.map((x) => Math.round(x / (size * 1e-5))).join();
  let area = 0;
  for (let i = 0; i < indices.length; i += 3) {
    const [a, b, c] = [at(indices[i]), at(indices[i + 1]), at(indices[i + 2])];
    tris.push([...a, ...b, ...c] as Tri);
    const u = b.map((v, k) => v - a[k]);
    const w = c.map((v, k) => v - a[k]);
    area += Math.hypot(u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]) / 2;
    const k = [key(a), key(b), key(c)];
    for (let e = 0; e < 3; e++) {
      const [x, y] = [k[e], k[(e + 1) % 3]];
      if (x === y) continue;
      const id = x < y ? `${x}|${y}` : `${y}|${x}`;
      edges.set(id, (edges.get(id) ?? 0) + 1);
    }
  }
  // about 700 points: corners, and every triangle cut finer until its pieces are small enough
  const step = Math.max(Math.sqrt(area / 350), size / 200);
  const points = new Map<string, Vec3>();
  for (const t of tris) {
    const [a, b, c] = [t.slice(0, 3), t.slice(3, 6), t.slice(6, 9)];
    const longest = Math.max(...[[a, b], [b, c], [c, a]].map(([x, y]) => Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2])));
    const n = Math.min(24, Math.max(1, Math.ceil(longest / step)));
    for (let i = 0; i <= n; i++)
      for (let j = 0; i + j <= n; j++) {
        const q = [0, 1, 2].map((k) => a[k] + ((b[k] - a[k]) * i) / n + ((c[k] - a[k]) * j) / n) as Vec3;
        points.set(key(q), q);
      }
  }
  let list = [...points.values()];
  if (list.length > 1200) list = list.filter((_, i) => i % Math.ceil(list.length / 1200) === 0);
  s = { tree: treeOf(tris), closed: edges.size > 0 && [...edges.values()].every((n) => n % 2 === 0), points: list };
  solids.set(mesh, s);
  return s;
}

/** Where a ray from `o` along `d` hits: every distance along it goes to `hit`. */
function cast(node: Node, o: number[], d: number[], hit: (t: number) => void): void {
  let near = 0, far = Infinity;
  for (let i = 0; i < 3; i++) {
    const a = (node.lo[i] - o[i]) / d[i], b = (node.hi[i] - o[i]) / d[i];
    near = Math.max(near, Math.min(a, b));
    far = Math.min(far, Math.max(a, b));
  }
  if (far < near) return;
  if (node.kids) return node.kids.forEach((k) => cast(k, o, d, hit));
  for (const t of node.tris!) {
    const e1x = t[3] - t[0], e1y = t[4] - t[1], e1z = t[5] - t[2];
    const e2x = t[6] - t[0], e2y = t[7] - t[1], e2z = t[8] - t[2];
    const hx = d[1] * e2z - d[2] * e2y, hy = d[2] * e2x - d[0] * e2z, hz = d[0] * e2y - d[1] * e2x;
    const det = e1x * hx + e1y * hy + e1z * hz;
    if (Math.abs(det) < 1e-14) continue;
    const sx = o[0] - t[0], sy = o[1] - t[1], sz = o[2] - t[2];
    const u = (sx * hx + sy * hy + sz * hz) / det;
    const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x;
    const v = (d[0] * qx + d[1] * qy + d[2] * qz) / det;
    const l = (e2x * qx + e2y * qy + e2z * qz) / det;
    if (u >= 0 && v >= 0 && u + v <= 1 && l > 0) hit(l);
  }
}

const SLANT = [0.57731, 0.57757, 0.57717];
const inside = (s: Solid, p: number[]): boolean => {
  let n = 0;
  cast(s.tree, p, SLANT, () => n++);
  return n % 2 === 1;
};

function pointTri(p: number[], t: Tri): number {
  // closest point on a triangle (Ericson, Real-Time Collision Detection)
  const ab = [t[3] - t[0], t[4] - t[1], t[5] - t[2]], ac = [t[6] - t[0], t[7] - t[1], t[8] - t[2]];
  const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const ap = [p[0] - t[0], p[1] - t[1], p[2] - t[2]];
  const d1 = dot(ab, ap), d2 = dot(ac, ap);
  const out = (v: number, w: number) => Math.hypot(ap[0] - ab[0] * v - ac[0] * w, ap[1] - ab[1] * v - ac[1] * w, ap[2] - ab[2] * v - ac[2] * w);
  if (d1 <= 0 && d2 <= 0) return out(0, 0);
  const bp = [p[0] - t[3], p[1] - t[4], p[2] - t[5]];
  const d3 = dot(ab, bp), d4 = dot(ac, bp);
  if (d3 >= 0 && d4 <= d3) return out(1, 0);
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) return out(d1 / (d1 - d3), 0);
  const cp = [p[0] - t[6], p[1] - t[7], p[2] - t[8]];
  const d5 = dot(ab, cp), d6 = dot(ac, cp);
  if (d6 >= 0 && d5 <= d6) return out(0, 1);
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) return out(0, d2 / (d2 - d6));
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    const w = (d4 - d3) / (d4 - d3 + (d5 - d6));
    return out(1 - w, w);
  }
  const k = va + vb + vc || 1;
  return out(vb / k, vc / k);
}

const boxDist = (n: Node, p: number[]) => Math.hypot(...[0, 1, 2].map((i) => Math.max(0, n.lo[i] - p[i], p[i] - n.hi[i])));

/** The nearest distance under `best`; once one at or under `enough` is found that is the answer (the caller only asks "farther?"). */
function distance(n: Node, p: number[], best: number, enough = 0): number {
  if (best <= enough || boxDist(n, p) >= best) return best;
  if (n.tris) {
    for (const t of n.tris) if ((best = Math.min(best, pointTri(p, t))) <= enough) break;
    return best;
  }
  const [a, b] = n.kids!;
  const first = boxDist(a, p) < boxDist(b, p) ? [a, b] : [b, a];
  return distance(first[1], p, distance(first[0], p, best, enough), enough);
}

// ---- where everything is -----------------------------------------------------------------------------------------------------

interface Leaf {
  label: string;
  part: ModelPart;
  /** Top part, or the nearest part with a path of its own: what moves as one. */
  assembly: string;
  turns: boolean;
}

interface Walk {
  b: Build;
  phase: number;
  from: Map<string, { port: string; node: string; into: string }[]>;
}

function walk(w: Walk, id: string, names: string[], assembly: string, turns: boolean): Leaf[] {
  const node = w.b.nodes.find((n) => n.id === id);
  if (!node || node.type === 'light-3d') return [];
  const part = w.b.outs.get(id);
  if (part) {
    names = [...names, part.name];
    turns ||= part.turns;
    if (w.b.rides.has(part.name)) assembly = names.join('.');
  }
  const wires = w.from.get(id) ?? [];
  const kids = () => wires.filter((x) => x.into.startsWith('model')).map((x) => walk(w, x.node, names, assembly, turns));
  if (node.type === 'group-3d') {
    const inner = kids().flat();
    const p = { ...GROUP_BASE, ...(node.params as Partial<GroupParams>) };
    const clock = { ...clockAt(w.phase, w.b.input.seconds ?? 4), frame: 0 };
    let motion: MotionValue | null = null;
    for (const x of wires) {
      const ride = w.b.followers.get(x.node);
      if (!ride) continue;
      if (x.into === 'motion') {
        const pose = (x.port === 'body' ? bodyPoseAt : ridePoseAt)(ride.value, ride.params, clock);
        motion = { kind: 'motion', pos: pose.pos, rot: pose.rot };
      } else if (x.into === 'distance') p.distance = ridePoseAt(ride.value, ride.params, clock).travel * ride.value.length;
    }
    const pivot = p.pivot === 'middle' ? middleOf(inner.map((l) => l.part)) : p.pivot === 'custom' ? [p.atX, p.atY, p.atZ] : [0, 0, 0];
    const spinning = p.spinX || p.spinY || p.spinZ;
    const m = groupMatrix(p, pivot, spinPhase(clock as never, (spinning ? p : {}) as never), motion);
    return inner.map((l) => ({ ...l, part: movePart(l.part, m) }));
  }
  if (node.type === 'model-array') {
    const shapes = kids();
    const copies = w.b.copies.get(id) ?? [];
    return copies.slice(0, 200).flatMap((c) => (shapes[c.shape] ?? []).map((l) => ({ ...l, part: movePart(l.part, c.matrix) })));
  }
  const local = w.b.local.get(id) ?? [];
  return local.filter((q) => !q.volume && !q.liquid && q.mesh.triangleCount > 0).map((q) => ({ label: names.join('.'), part: q, assembly, turns }));
}

// ---- the check ----------------------------------------------------------------------------------------------------------------

interface Placed extends Leaf {
  solid: Solid;
  scale: number;
  inverse: (p: number[]) => number[];
  lo: number[];
  hi: number[];
  size: number;
}

function placedLeaf(l: Leaf): Placed {
  const m = l.part.matrix;
  const solid = solidOf(l.part.mesh);
  // a copy may be stretched along its own up axis (Height variety): each column has its own length
  const s2 = [0, 4, 8].map((c) => m[c] * m[c] + m[c + 1] * m[c + 1] + m[c + 2] * m[c + 2] || 1);
  const inverse = (p: number[]) => {
    const d = [p[0] - m[12], p[1] - m[13], p[2] - m[14]];
    return [0, 1, 2].map((c) => (m[c * 4] * d[0] + m[c * 4 + 1] * d[1] + m[c * 4 + 2] * d[2]) / s2[c]);
  };
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (let k = 0; k < 8; k++) {
    const q = applyPoint(m, [0, 1, 2].map((i) => ((k >> i) & 1 ? solid.tree.hi[i] : solid.tree.lo[i])));
    for (let i = 0; i < 3; i++) (lo[i] = Math.min(lo[i], q[i])), (hi[i] = Math.max(hi[i], q[i]));
  }
  const scale = Math.sqrt(Math.min(...s2));
  return { ...l, solid, scale, inverse, lo, hi, size: Math.max(...[0, 1, 2].map((i) => solid.tree.hi[i] - solid.tree.lo[i])) * scale };
}

/** How deep `a`'s surface goes into the closed `b` (0: not at all). */
function into(a: Placed, b: Placed, atLeast: number, late: () => boolean): { d: number; at: Vec3 } {
  let at: Vec3 = [0, 0, 0];
  if (!b.solid.closed) return { d: 0, at };
  let worst = atLeast;
  for (let i = 0; i < a.solid.points.length; i++) {
    if (!(i % 64) && late()) break;
    const world = applyPoint(a.part.matrix, a.solid.points[i]);
    if (world.some((v, k) => v < b.lo[k] + worst || v > b.hi[k] - worst)) continue;
    const q = b.inverse(world);
    // one ray says whether it is inside at all; only then how deep, and only past the deepest so far
    if (!inside(b.solid, q)) continue;
    const d = distance(b.solid.tree, q, Infinity, worst / b.scale) * b.scale;
    if (d > worst) (worst = d), (at = world as Vec3);
  }
  return { d: worst > atLeast ? worst : 0, at };
}

const meshIds = new WeakMap<object, number>();
const meshId = (m: object): number => meshIds.get(m) ?? (meshIds.set(m, ++meshCount), meshCount);
let meshCount = 0;

/** What the depth of two placed parts depends on: the two shapes, where one stands seen from the other, and the sizes. */
function pairKey(p: Placed, q: Placed): string {
  const m = p.part.matrix;
  const columns = [0, 1, 2].map((c) => q.inverse(applyPoint(m, [c === 0 ? 1 : 0, c === 1 ? 1 : 0, c === 2 ? 1 : 0])));
  const at = q.inverse(applyPoint(m, [0, 0, 0]));
  return `${meshId(p.part.mesh)} ${meshId(q.part.mesh)} ${q.scale.toPrecision(4)} ${[...columns.flat(), ...at].map((v) => Math.round(v * 2000)).join()}`;
}

/** A turning part's sibling that holds its axle (it goes through the middle) is meant to be there. */
function axle(wheel: Placed, other: Placed): boolean {
  const mid = applyPoint(wheel.part.matrix, [0, 1, 2].map((i) => (wheel.solid.tree.lo[i] + wheel.solid.tree.hi[i]) / 2));
  const q = other.inverse(mid);
  return inside(other.solid, q) || distance(other.solid.tree, q, Infinity) * other.scale < wheel.size * 0.12;
}

const fmt = (v: number) => String(Number(v.toFixed(Math.abs(v) >= 100 ? 0 : Math.abs(v) >= 1 ? 1 : 3)) || 0);

export function overlapReport(b: Build, tops: Built[]): string[] {
  const start = Date.now();
  let cut = false;
  const late = () => (cut ||= Date.now() - start > BUDGET_MS);
  const from: Walk['from'] = new Map();
  for (const wire of b.wires) {
    const [a, z] = wire.split('->').map((x) => x.trim().split('.'));
    if (!z) continue;
    from.set(z[0], [...(from.get(z[0]) ?? []), { node: a[0], port: a[1] ?? '', into: z[1] ?? '' }]);
  }
  const top = new Map(tops.map((t) => [t.name, t]));
  const moving = b.rides.size > 0 || tops.some((t) => b.input.parts[t.name]?.spin);
  const seconds = b.input.seconds ?? 4;
  const terrain = (name: string) => !!b.input.parts[name]?.terrain;
  const found = new Map<string, { score: number; text: string }>();
  const keep = (key: string, score: number, text: string) => {
    if (score > (found.get(key)?.score ?? 0)) found.set(key, { score, text });
  };
  const depths = new Map<string, { d: number; at: Vec3 }>();
  const rest = new Map<string, Rest[]>();
  const samples = moving ? SAMPLES : 1;
  for (let s = 0; s < samples; s++) {
    // the moving things are still followed to the end when time is short: the cuts between parts are what is left out
    const phase = s / (SAMPLES - 1);
    const w: Walk = { b, phase, from };
    const leaves = tops.filter((t) => !t.hidden && !t.floats).flatMap((t) => walk(w, t.out, [], t.name, false)).slice(0, 600).map(placedLeaf);
    const travels = (l: Placed) => l.turns || [...b.rides.keys()].some((n) => l.assembly === n || l.assembly.endsWith(`.${n}`));
    const goes = new Map(leaves.map((l) => [l, travels(l)]));
    const at = (l: Placed) => (goes.get(l) ? ` at ${fmt(Math.min(phase, 0.9999) * seconds)} s` : '');

    // wheels (or two axles) that do not reach what is under them, or go into it
    for (const [name, ride] of b.rides) {
      const mine = leaves.filter((l) => l.assembly === name || l.assembly.endsWith(`.${name}`));
      const wheels = mine.filter((l) => l.turns);
      if (!mine.length || (!wheels.length && !ride.params.wheelbase)) continue;
      const others = leaves.filter((l) => !mine.includes(l));
      const feet = (wheels.length ? wheels : mine).flatMap((l) => l.solid.points.filter((_, i) => i % 3 === 0).map((v) => applyPoint(l.part.matrix, v)));
      if (!feet.length) continue;
      const size = Math.max(...mine.map((l) => l.size));
      const reach = wheels.length ? Math.max(...wheels.map((l) => l.size)) : size * 0.25;
      let gap = Infinity;
      let on = '';
      // every point is asked: on a slope the one that touches is not the lowest one
      for (const foot of feet) {
        for (const o of others) {
          if (foot[0] < o.lo[0] || foot[0] > o.hi[0] || foot[2] < o.lo[2] || foot[2] > o.hi[2] || o.lo[1] > foot[1] + reach * 0.5) continue;
          // from a little above the foot, so ground it has sunk into is found too
          const a = o.inverse([foot[0], foot[1] + reach * 0.5, foot[2]]);
          const d = o.inverse([foot[0], foot[1] + reach * 0.5 - 1, foot[2]]).map((v, i) => v - a[i]);
          // a distance along d, whose length is one unit of the world's
          cast(o.solid.tree, a, d, (t) => {
            if (t - reach * 0.5 < gap) (gap = t - reach * 0.5), (on = o.label);
          });
        }
      }
      const list = rest.get(name) ?? [];
      list.push({ s, gap: Number.isFinite(gap) ? gap : 0, on, enough: Math.max(1e-9, Math.min(size * 0.01, reach * 0.1)), wheels: wheels.length > 0 });
      rest.set(name, list);
    }

    if (late()) continue;
    // pairs whose boxes meet, found by sweeping along x; the moving ones first
    const order = leaves.slice().sort((x, y) => x.lo[0] - y.lo[0]);
    const pairs: [Placed, Placed][] = [];
    for (let i = 0; i < order.length; i++) {
      for (let j = i + 1; j < order.length && order[j].lo[0] < order[i].hi[0]; j++) {
        const [p, q] = [order[i], order[j]];
        if (p.label === q.label && p.assembly === q.assembly) continue;
        // still things do not change: once is enough
        if (s && !goes.get(p) && !goes.get(q)) continue;
        if (p.lo[1] >= q.hi[1] || q.lo[1] >= p.hi[1] || p.lo[2] >= q.hi[2] || q.lo[2] >= p.hi[2]) continue;
        pairs.push([p, q]);
      }
    }
    pairs.sort((x, y) => Number(!!(goes.get(y[0]) || goes.get(y[1]))) - Number(!!(goes.get(x[0]) || goes.get(x[1]))));
    for (let n = 0; n < pairs.length && !late(); n++) {
      let [p, q] = pairs[n];
      const tol = Math.max(Math.min(p.size, q.size) * RESTING, 1e-9);
      if ([0, 1, 2].some((k) => Math.min(p.hi[k], q.hi[k]) - Math.max(p.lo[k], q.lo[k]) <= tol)) continue;
      const [tp, tq] = [p.assembly.split('.')[0], q.assembly.split('.')[0]];
      if (p.assembly === q.assembly) {
        if (p.turns === q.turns) continue;
        if (axle(p.turns ? p : q, p.turns ? q : p)) continue;
      } else if (tp !== tq) {
        // things stood on land or sunk into it are meant to be there
        if ((terrain(tp) || terrain(tq)) && !goes.get(p) && !goes.get(q)) continue;
        const [x, y] = [top.get(tp)!, top.get(tq)!];
        if ((x.on === tq && (terrain(tq) || b.input.parts[tp].copies)) || (y.on === tp && (terrain(tp) || b.input.parts[tq].copies))) continue;
      }
      // the turning one, else the smaller, is the one that "cuts"
      if ((!p.turns && q.turns) || (p.turns === q.turns && q.size < p.size)) [p, q] = [q, p];
      // the same two shapes standing the same way to each other (copies, a rigid thing as it travels) are asked once;
      // where it was is kept as seen from q, so each copy says its own place
      const key = pairKey(p, q);
      let hit = depths.get(key);
      if (hit === undefined) {
        const [x, y] = [into(p, q, tol, late), into(q, p, tol, late)];
        const best = x.d >= y.d ? x : y;
        hit = { d: best.d, at: q.inverse(best.at) as Vec3 };
        depths.set(key, hit);
      }
      const d = hit.d;
      if (d) keep(`${p.label}|${q.label}`, d / Math.min(p.size, q.size), `${p.label} cuts ${fmt(d)} into ${q.label} near [${applyPoint(q.part.matrix, hit.at).map(fmt).join(', ')}]${at(goes.get(p) ? p : q)}`);
    }
  }

  const resting = [...rest].flatMap(([name, list]) => restingLines(name, list, b.rides.get(name)!, seconds));
  const worst = [...found.values()].sort((a, c) => c.score - a.score).slice(0, Math.max(0, LINES - resting.length));
  return [...resting.map((t) => `! ${t}`), ...worst.map((f) => `! ${f.text}${/ at [\d.]+ s$/.test(f.text) ? ' (deepest)' : ''}`), ...(cut ? ['(the overlap check ran out of time: it may have missed some)'] : [])];
}

/** One moment of a thing on a path: how far its lowest points are above (or, below 0, inside) what is under them. */
interface Rest {
  s: number;
  gap: number;
  on: string;
  enough: number;
  wheels: boolean;
}

/**
 * The stretches where it hovers or sinks. With "lift" moves a hop is meant: only a hover to the end of the clip, or one over
 * 1.5 seconds, is said.
 */
function restingLines(name: string, list: Rest[], ride: Ride, seconds: number): string[] {
  const hops = /[1-9]/.test(ride.params.poses.split('\n').map((l) => l.split(' ')[4] ?? '').join());
  const when = (s: number) => fmt(Math.min(s / (SAMPLES - 1), 0.9999) * seconds);
  const lines: string[] = [];
  for (const side of [1, -1]) {
    const off = (r: Rest) => r.gap * side > r.enough;
    let best: { from: number; to: number; worst: Rest } | null = null;
    for (let i = 0; i < list.length; i++) {
      if (!off(list[i])) continue;
      let j = i;
      let worst = list[i];
      while (j + 1 < list.length && off(list[j + 1])) {
        j++;
        if (list[j].gap * side > worst.gap * side) worst = list[j];
      }
      const run = { from: list[i].s, to: list[j].s, worst };
      const toEnd = run.to === list[list.length - 1].s && run.to > run.from;
      const long = ((run.to - run.from) / (SAMPLES - 1)) * seconds > 1.5;
      if ((!hops || side < 0 || toEnd || long) && (!best || run.to - run.from > best.to - best.from || (run.to - run.from === best.to - best.from && worst.gap * side > best.worst.gap * side))) best = run;
      i = j;
    }
    // sinking while a move lifts or tips it is the move's own business
    if (!best || !best.worst.on || (side < 0 && hops && best.from === best.to)) continue;
    const end = list[list.length - 1].s;
    const span = best.from === best.to ? `at ${when(best.from)} s` : best.to === end && end > 0 ? `from ${when(best.from)} s to the end` : `from ${when(best.from)} s to ${when(best.to)} s`;
    lines.push(`${name}: ${best.worst.wheels ? 'wheels ' : ''}${fmt(best.worst.gap * side)} ${side > 0 ? 'above' : 'below the top of'} ${best.worst.on} ${span}`);
  }
  return lines;
}
