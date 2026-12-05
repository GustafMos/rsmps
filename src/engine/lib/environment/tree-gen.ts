/**
 * Tree generator: grows a tree (trunk, branches, leaf cards) as RSMPS meshes. Pure functions, no dependencies, no browser.
 *
 * The branch-growing algorithm is ported from ez-tree 1.1.0 (tree.js, branch.js, rng.js, options.js and the presets), rewritten
 * in TypeScript without three.js. ez-tree is distributed under the MIT licence:
 *
 * MIT License
 *
 * Copyright (c) 2024 Daniel Greenheck
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 *
 * What is different here: the textures of ez-tree are not used (the bark is a colour or the user's picture, the leaves are small
 * leaf-shaped polygons or the user's picture), the trellis is left out, the trunk is scaled to a height in metres, and a tree has
 * a wind that moves existing vertices without growing again.
 *
 * Space: the trunk starts at the origin and grows along +y (engine space, x right, y up). Triangles are counter-clockwise as seen
 * from outside on screen.
 */
import type { ParsedModel } from '../gen-model';

// ---------------------------------------------------------------- random numbers (ez-tree rng.js)

/** The small seeded generator of ez-tree. Same seed, same numbers. */
export class TreeRng {
  private mw: number;
  private mz: number;
  private static readonly MASK = 0xffffffff;
  constructor(seed: number) {
    this.mw = (123456789 + seed) & TreeRng.MASK;
    this.mz = (987654321 - seed) & TreeRng.MASK;
  }
  /** A number between `min` and `max` (defaults 0 and 1). */
  random(max = 1, min = 0): number {
    this.mz = (36969 * (this.mz & 65535) + (this.mz >> 16)) & TreeRng.MASK;
    this.mw = (18000 * (this.mw & 65535) + (this.mw >> 16)) & TreeRng.MASK;
    let result = ((this.mz << 16) + (this.mw & 65535)) >>> 0;
    result /= 4294967296;
    return (max - min) * result + min;
  }
}

/** A deterministic number in 0..1 from an integer (used for colour jitter, which must not disturb the growth random numbers). */
export function hash01(n: number): number {
  let h = (Math.imul(n | 0, 0x9e3779b1) ^ 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0;
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39) >>> 0;
  h = (h ^ (h >>> 15)) >>> 0;
  return h / 4294967296;
}

// ---------------------------------------------------------------- tiny vector / quaternion math (three.js semantics, Euler order XYZ)

type V3 = [number, number, number];
type Q = [number, number, number, number]; // x y z w

function quatFromEuler(e: V3): Q {
  const c1 = Math.cos(e[0] / 2), c2 = Math.cos(e[1] / 2), c3 = Math.cos(e[2] / 2);
  const s1 = Math.sin(e[0] / 2), s2 = Math.sin(e[1] / 2), s3 = Math.sin(e[2] / 2);
  return [s1 * c2 * c3 + c1 * s2 * s3, c1 * s2 * c3 - s1 * c2 * s3, c1 * c2 * s3 + s1 * s2 * c3, c1 * c2 * c3 - s1 * s2 * s3];
}
function quatMul(a: Q, b: Q): Q {
  return [
    a[0] * b[3] + a[3] * b[0] + a[1] * b[2] - a[2] * b[1],
    a[1] * b[3] + a[3] * b[1] + a[2] * b[0] - a[0] * b[2],
    a[2] * b[3] + a[3] * b[2] + a[0] * b[1] - a[1] * b[0],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ];
}
function quatAxisAngle(axis: V3, angle: number): Q {
  const h = angle / 2, s = Math.sin(h);
  return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(h)];
}
function quatNormalize(q: Q): Q {
  const l = Math.hypot(q[0], q[1], q[2], q[3]);
  return l === 0 ? [0, 0, 0, 1] : [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
}
/** The rotation that turns unit vector `a` into unit vector `b`. */
function quatFromUnitVectors(a: V3, b: V3): Q {
  const r = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + 1;
  if (r < 1e-6) {
    return Math.abs(a[0]) > Math.abs(a[2]) ? quatNormalize([-a[1], a[0], 0, 0]) : quatNormalize([0, -a[2], a[1], 0]);
  }
  return quatNormalize([a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0], r]);
}
function quatAngleTo(a: Q, b: Q): number {
  const d = Math.min(1, Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]));
  return 2 * Math.acos(d);
}
/** Spherical interpolation, the same as three.js (t outside 0..1 extrapolates). */
function quatSlerp(a: Q, b: Q, t: number): Q {
  if (t === 0) return a;
  if (t === 1) return b;
  let [x, y, z, w] = a;
  let cos = w * b[3] + x * b[0] + y * b[1] + z * b[2];
  if (cos < 0) {
    w = -w; x = -x; y = -y; z = -z;
    cos = -cos;
  } else {
    // unchanged
  }
  if (cos >= 1) return [x, y, z, w];
  const sqrSin = 1 - cos * cos;
  if (sqrSin <= Number.EPSILON) {
    const s = 1 - t;
    return quatNormalize([s * x + t * b[0], s * y + t * b[1], s * z + t * b[2], s * w + t * b[3]]);
  }
  const sin = Math.sqrt(sqrSin);
  const half = Math.atan2(sin, cos);
  const ra = Math.sin((1 - t) * half) / sin;
  const rb = Math.sin(t * half) / sin;
  return [x * ra + b[0] * rb, y * ra + b[1] * rb, z * ra + b[2] * rb, w * ra + b[3] * rb];
}
function quatRotateTowards(a: Q, b: Q, step: number): Q {
  const angle = quatAngleTo(a, b);
  if (angle === 0) return a;
  return quatSlerp(a, b, Math.min(1, step / angle));
}
/** Rotation matrix, row-major 3x3. */
function quatToMat(q: Q): number[] {
  const [x, y, z, w] = q;
  const x2 = x + x, y2 = y + y, z2 = z + z;
  const xx = x * x2, xy = x * y2, xz = x * z2, yy = y * y2, yz = y * z2, zz = z * z2, wx = w * x2, wy = w * y2, wz = w * z2;
  return [1 - (yy + zz), xy - wz, xz + wy, xy + wz, 1 - (xx + zz), yz - wx, xz - wy, yz + wx, 1 - (xx + yy)];
}
function eulerFromQuat(q: Q): V3 {
  const m = quatToMat(q);
  const m11 = m[0], m12 = m[1], m13 = m[2], m22 = m[4], m23 = m[5], m32 = m[7], m33 = m[8];
  const y = Math.asin(Math.max(-1, Math.min(1, m13)));
  if (Math.abs(m13) < 0.9999999) return [Math.atan2(-m23, m33), y, Math.atan2(-m12, m11)];
  return [Math.atan2(m32, m22), y, 0];
}
function matVec(m: number[], v: V3): V3 {
  return [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]];
}
function matMul(a: number[], b: number[]): number[] {
  const o = new Array<number>(9);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o[r * 3 + c] = a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c];
  return o;
}

// ---------------------------------------------------------------- the kinds of tree (ez-tree presets)

export type TreeKind = 'oak' | 'pine' | 'birch' | 'ash' | 'bush' | 'bare';
export const TREE_KINDS: readonly TreeKind[] = ['oak', 'pine', 'birch', 'ash', 'bush', 'bare'];

/** How a tree grows. Arrays are indexed by branch level (0 = trunk). */
export interface TreeOptions {
  type: 'deciduous' | 'evergreen';
  levels: number;
  /** Angle of child branches to the parent (degrees), by level 1..3 (index 0 unused). */
  angle: number[];
  /** Number of child branches per branch of level 0..2. */
  children: number[];
  forceStrength: number;
  gnarliness: number[];
  length: number[];
  radius: number[];
  sections: number[];
  segments: number[];
  start: number[];
  taper: number[];
  twist: number[];
  leaves: { angle: number; count: number; start: number; size: number; sizeVariance: number; double: boolean; width: number; /** Thin spiky needles in a small fan (conifers) instead of a leaf-shaped polygon. */ needles?: boolean };
  /** Added to the user's seed so every kind has its own family of shapes. */
  seed: number;
}

export const TREE_PRESETS: Record<TreeKind, TreeOptions> = {
  oak: {
    type: 'deciduous', levels: 3, seed: 35729,
    angle: [0, 54, 58, 32], children: [6, 4, 3], forceStrength: -0.01,
    gnarliness: [0, -0.1, -0.15, 0.09], length: [37.24, 11.08, 12.39, 7.16], radius: [1.41, 0.9, 0.69, 1.19],
    sections: [8, 6, 3, 1], segments: [7, 5, 3, 3], start: [0, 0.49, 0.06, 0.12], taper: [0.73, 0.42, 0.69, 0.75], twist: [-0.23, 0.42, 0, 0],
    leaves: { angle: 42, count: 18, start: 0.16, size: 2.5, sizeVariance: 0.7, double: true, width: 0.95 },
  },
  pine: {
    type: 'evergreen', levels: 1, seed: 13977,
    angle: [0, 110, 16, 60], children: [82, 3, 5], forceStrength: -0.003,
    gnarliness: [0.015, 0.08, 0, 0], length: [50, 23.87, 14.08, 1], radius: [1.05, 0.36, 0.7, 0.7],
    sections: [12, 10, 8, 6], segments: [8, 6, 4, 3], start: [0, 0.27, 0.14, 0.3], taper: [0.7, 0.7, 0.7, 0.7], twist: [0, 0, 0, 0],
    leaves: { angle: 39, count: 30, start: 0.09, size: 2.3, sizeVariance: 0.2, double: true, width: 0.7, needles: true },
  },
  birch: {
    type: 'deciduous', levels: 2, seed: 18020,
    angle: [0, 75, 32, 7], children: [10, 3, 3], forceStrength: 0.0148,
    gnarliness: [0.05, 0.12, 0.12, 0.02], length: [50, 6.07, 11.19, 1], radius: [0.72, 0.41, 0.7, 0.7],
    sections: [12, 10, 8, 6], segments: [8, 6, 4, 3], start: [0, 0.59, 0.35, 0], taper: [0.37, 0.13, 0.7, 0.7], twist: [0, 0, 0, 0],
    leaves: { angle: 30, count: 26, start: 0.124, size: 1.7, sizeVariance: 0.5, double: true, width: 1.0 },
  },
  ash: {
    type: 'deciduous', levels: 3, seed: 36330,
    angle: [0, 48, 75, 60], children: [7, 4, 3], forceStrength: -0.06,
    gnarliness: [0.03, 0.25, 0.2, 0.09], length: [43.47, 27.14, 9.51, 4.6], radius: [2, 0.63, 0.76, 0.7],
    sections: [12, 8, 6, 4], segments: [12, 6, 4, 3], start: [0, 0.23, 0.33, 0], taper: [0.7, 0.7, 0.7, 0.7], twist: [0.09, -0.07, 0, 0],
    leaves: { angle: 55, count: 16, start: 0, size: 2.67, sizeVariance: 0.72, double: true, width: 0.7 },
  },
  bush: {
    type: 'deciduous', levels: 3, seed: 45590,
    angle: [0, 21.5, 62.6, 60], children: [7, 3, 2], forceStrength: -0.02,
    gnarliness: [0.11, 0.09, 0.05, 0.09], length: [0.1, 15.3, 5.59, 4.6], radius: [0.58, 0.95, 0.76, 0.7],
    sections: [6, 6, 10, 10], segments: [4, 4, 4, 3], start: [0, 0.53, 0.33, 0], taper: [0.7, 0.7, 0.7, 0.7], twist: [0.3, -0.07, 0, 0],
    leaves: { angle: 55, count: 20, start: 0, size: 1.5, sizeVariance: 0.5, double: true, width: 0.9 },
  },
  // winter: the oak without leaves
  bare: {
    type: 'deciduous', levels: 3, seed: 35729,
    angle: [0, 54, 58, 32], children: [6, 4, 3], forceStrength: -0.01,
    gnarliness: [0, -0.1, -0.15, 0.09], length: [37.24, 11.08, 12.39, 7.16], radius: [1.41, 0.9, 0.69, 1.19],
    sections: [8, 6, 3, 1], segments: [7, 5, 3, 3], start: [0, 0.49, 0.06, 0.12], taper: [0.73, 0.42, 0.69, 0.75], twist: [-0.23, 0.42, 0, 0],
    leaves: { angle: 42, count: 0, start: 0.16, size: 2.5, sizeVariance: 0.7, double: true, width: 0.95 },
  },
};

/** Multipliers that fine-tune a kind (all 1 = the kind as it is). */
export interface TreeTweaks {
  /** Branch layers (0..3); null = the kind's own. */
  levels: number | null;
  /** Leaves per branch tip: 0 = none, 1 = the kind's own. */
  leafAmount: number;
  leafSize: number;
  branches: number;
  spread: number;
  twist: number;
  crooked: number;
  taper: number;
  trunkLength: number;
  branchLength: number;
  trunkThickness: number;
}
export const NO_TWEAKS: TreeTweaks = { levels: null, leafAmount: 1, leafSize: 1, branches: 1, spread: 1, twist: 1, crooked: 1, taper: 1, trunkLength: 1, branchLength: 1, trunkThickness: 1 };

export type TreeDetail = 'low' | 'normal' | 'high';

/** Everything that decides the SHAPE of one tree (the cache key). Colours and height are not part of it. */
export interface TreeShape {
  kind: TreeKind;
  seed: number;
  tweaks: TreeTweaks;
  detail: TreeDetail;
  /** Leaves are rectangular cards (the user's leaf picture is drawn on them) instead of leaf-shaped polygons. */
  cards: boolean;
}

export function shapeKey(s: TreeShape): string {
  const t = s.tweaks;
  return [s.kind, s.seed, s.detail, s.cards ? 1 : 0, t.levels ?? 'x', t.leafAmount, t.leafSize, t.branches, t.spread, t.twist, t.crooked, t.taper, t.trunkLength, t.branchLength, t.trunkThickness].join('|');
}

const DETAIL_FACTOR: Record<TreeDetail, number> = { low: 0.6, normal: 1, high: 1.5 };
/** The most leaf cards a tree may have (each card is 4 triangles, 2 in Low; a leaf is one or two cards). */
const LEAF_BUDGET: Record<TreeDetail, number> = { low: 1400, normal: 3300, high: 6500 };

/** The kind's options with the tweaks applied. */
export function resolveOptions(kind: TreeKind, tw: TreeTweaks, detail: TreeDetail): TreeOptions {
  const base = TREE_PRESETS[kind];
  const o: TreeOptions = JSON.parse(JSON.stringify(base));
  const d = DETAIL_FACTOR[detail];
  if (tw.levels !== null) o.levels = Math.max(0, Math.min(3, Math.round(tw.levels)));
  o.angle = o.angle.map((a, i) => (i === 0 ? a : Math.max(0, Math.min(170, a * tw.spread))));
  o.children = o.children.map((c) => Math.max(0, Math.round(c * tw.branches)));
  o.twist = o.twist.map((v) => v * tw.twist);
  o.gnarliness = o.gnarliness.map((v) => v * tw.crooked);
  o.taper = o.taper.map((v) => Math.max(0, Math.min(1, v * tw.taper)));
  o.length = o.length.map((v, i) => v * (i === 0 ? tw.trunkLength : tw.branchLength));
  o.radius = o.radius.map((v, i) => (i === 0 ? v * tw.trunkThickness : v));
  o.sections = o.sections.map((v) => Math.max(1, Math.round(v * d)));
  o.segments = o.segments.map((v) => Math.max(3, Math.round(v * d)));
  o.leaves.size *= tw.leafSize;
  o.leaves.count = Math.max(0, Math.round(o.leaves.count * tw.leafAmount));
  return o;
}

// ---------------------------------------------------------------- growing

interface Branch {
  origin: V3;
  orientation: V3;
  length: number;
  radius: number;
  level: number;
  sectionCount: number;
  segmentCount: number;
}
interface Section {
  origin: V3;
  orientation: V3;
  radius: number;
}

export interface TreeGeometry {
  shape: TreeShape;
  bark: { positions: Float32Array; normals: Float32Array; uvs: Float32Array; colors: Uint8Array; indices: Uint32Array };
  leaves: {
    positions: Float32Array;
    normals: Float32Array;
    uvs: Float32Array;
    indices: Uint32Array;
    /** Per vertex: a random number 0..1 shared by the vertices of one leaf card (colour jitter). */
    jitter: Float32Array;
    /** Per vertex: where the leaf flutters (0 = stuck on the branch, 1 = free tip) and the phase of its flutter (radians). */
    free: Float32Array;
    phase: Float32Array;
  } | null;
  /** Highest point of the whole tree before it is scaled to metres. */
  top: number;
  triangles: number;
  /** Where every branch starts in `bark`: its branch level, its first vertex and its first index (branches follow each other). For the lighter versions. */
  branches: { level: number; v0: number; i0: number }[];
  /** The first vertex of every leaf (one or two cards) in `leaves`, ascending. */
  leafStarts: Uint32Array;
  /** Branch layers the tree was grown with. */
  levels: number;
}

/** Grow one tree. Deterministic: the same shape gives the same tree. */
export function growTree(shape: TreeShape): TreeGeometry {
  const o = resolveOptions(shape.kind, shape.tweaks, shape.detail);
  const rng = new TreeRng(shape.seed * 7919 + o.seed);
  const forceQ = quatFromUnitVectors([0, 1, 0], [0, 1, 0]);

  const bv: number[] = [], bn: number[] = [], bu: number[] = [], bc: number[] = [], bi: number[] = [];
  const lv: number[] = [], ln: number[] = [], lu: number[] = [], li: number[] = [], lj: number[] = [], lf: number[] = [], lp: number[] = [];
  let cardCount = 0;
  const branchInfo: { level: number; v0: number; i0: number }[] = [];
  const leafStarts: number[] = [];

  // keep the number of leaf cards inside the budget by thinning the leaves of every branch the same
  let leafBranches = 1;
  for (let l = 1; l <= o.levels; l++) leafBranches *= (o.children[l - 1] || 0) + (o.type === 'deciduous' ? 1 : 0);
  leafBranches = Math.max(1, leafBranches);
  const perCard = o.leaves.double ? 2 : 1;
  const maxCount = Math.floor(LEAF_BUDGET[shape.detail] / (leafBranches * perCard));
  const leafCount = Math.max(0, Math.min(o.leaves.count, maxCount));

  const queue: Branch[] = [{ origin: [0, 0, 0], orientation: [0, 0, 0], length: o.length[0], radius: o.radius[0], level: 0, sectionCount: o.sections[0], segmentCount: o.segments[0] }];
  let branchNo = 0;

  const generateLeaf = (origin: V3, orientation: V3): void => {
    const size = o.leaves.size * (1 + rng.random(o.leaves.sizeVariance, -o.leaves.sizeVariance));
    const W = size, L = size;
    leafStarts.push(lv.length / 3);
    const jit = hash01(cardCount * 31 + shape.seed * 977);
    const phase = hash01(cardCount * 17 + 5 + shape.seed * 131) * Math.PI * 2;
    const Ro = quatToMat(quatFromEuler(orientation));
    const nrm = matVec(Ro, [0, 0, 1]);
    const cards = o.leaves.double ? 2 : 1;
    for (let c = 0; c < cards; c++) {
      const rot = c === 0 ? 0 : Math.PI / 2;
      const R = matMul(Ro, quatToMat(quatFromEuler([0, rot, 0])));
      const base = lv.length / 3;
      const put = (x: number, y: number, tiltX: number, u: number, v: number): void => {
        const p = matVec(R, [x * W, y * L, 0]);
        lv.push(p[0] + origin[0], p[1] + origin[1], p[2] + origin[2]);
        // a slight outward bend of the card so light rolls over it
        const n = shape.cards ? nrm : matVec(R, normalize3([tiltX * 0.35, 0, 1]));
        ln.push(n[0], n[1], n[2]);
        lu.push(u, v);
        lj.push(jit);
        lf.push(y);
        lp.push(phase + c * 1.7);
      };
      if (shape.cards) {
        put(-0.5, 1, 0, 0, 0);
        put(-0.5, 0, 0, 0, 1);
        put(0.5, 0, 0, 1, 1);
        put(0.5, 1, 0, 1, 0);
        li.push(base, base + 1, base + 2, base, base + 2, base + 3);
      } else if (o.leaves.needles) {
        // a fan of thin needles (3 in Low, 5 otherwise) fanning out from the foot of the card
        const nn = shape.detail === 'low' ? 3 : 5;
        for (let k = 0; k < nn; k++) {
          const a = (k / (nn - 1) - 0.5) * 1.3;
          const len = k % 2 === 0 ? 1 : 0.8;
          const b = lv.length / 3;
          const dx = Math.sin(a), dy = Math.cos(a);
          put(-0.07 * dy, 0.07 * dx, 0, 0, 1);
          put(0.07 * dy, -0.07 * dx, 0, 1, 1);
          put(dx * 0.75 * len, dy * len, 0, 0.5, 0);
          li.push(b, b + 2, b + 1);
        }
      } else if (shape.detail === 'low') {
        const w = o.leaves.width;
        put(0, 0, 0, 0.5, 1);
        put(-0.5 * w, 0.4, -1, 0, 0.6);
        put(0.5 * w, 0.4, 1, 1, 0.6);
        put(0, 1, 0, 0.5, 0);
        li.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
      } else {
        const w = o.leaves.width;
        const a = 0.5 * w * 0.95, b = 0.5 * w * 0.7;
        put(0, 0, 0, 0.5, 1);
        put(-a, 0.28, -1, 0.5 - a, 0.72);
        put(a, 0.28, 1, 0.5 + a, 0.72);
        put(-b, 0.62, -1, 0.5 - b, 0.38);
        put(b, 0.62, 1, 0.5 + b, 0.38);
        put(0, 1, 0, 0.5, 0);
        li.push(base, base + 2, base + 1, base + 1, base + 2, base + 4, base + 1, base + 4, base + 3, base + 3, base + 4, base + 5);
      }
    }
    cardCount++;
  };

  const sectionAt = (sections: Section[], t: number): { origin: V3; orientation: V3; radius: number; alpha: number } => {
    const idx = Math.floor(t * (sections.length - 1));
    const a = sections[idx];
    const b = idx === sections.length - 1 ? a : sections[idx + 1];
    const alpha = (t - idx / (sections.length - 1)) / (1 / (sections.length - 1));
    const origin: V3 = [a.origin[0] + (b.origin[0] - a.origin[0]) * alpha, a.origin[1] + (b.origin[1] - a.origin[1]) * alpha, a.origin[2] + (b.origin[2] - a.origin[2]) * alpha];
    // like ez-tree: B slerped towards A by alpha
    const q = quatSlerp(quatFromEuler(b.orientation), quatFromEuler(a.orientation), alpha);
    return { origin, orientation: eulerFromQuat(q), radius: (1 - alpha) * a.radius + alpha * b.radius, alpha };
  };

  const childOrientation = (parent: V3, angleDeg: number, radial: number): V3 => {
    const q1 = quatAxisAngle([1, 0, 0], angleDeg / (180 / Math.PI));
    const q2 = quatAxisAngle([0, 1, 0], radial);
    const q3 = quatFromEuler(parent);
    return eulerFromQuat(quatMul(q3, quatMul(q2, q1)));
  };

  const generateLeaves = (sections: Section[]): void => {
    const radialOffset = rng.random();
    for (let i = 0; i < leafCount; i++) {
      const start = rng.random(1.0, o.leaves.start);
      const s = sectionAt(sections, start);
      const radial = 2 * Math.PI * (radialOffset + i / leafCount);
      generateLeaf(s.origin, childOrientation(s.orientation, o.leaves.angle, radial));
    }
  };

  const generateChildBranches = (count: number, level: number, sections: Section[]): void => {
    const radialOffset = rng.random();
    for (let i = 0; i < count; i++) {
      const start = rng.random(1.0, o.start[level]);
      const s = sectionAt(sections, start);
      const radial = 2 * Math.PI * (radialOffset + i / count);
      const length = o.length[level] * (o.type === 'evergreen' ? 1 - start : 1);
      queue.push({
        origin: s.origin,
        orientation: childOrientation(s.orientation, o.angle[level], radial),
        length,
        radius: o.radius[level] * s.radius,
        level,
        sectionCount: o.sections[level],
        segmentCount: o.segments[level],
      });
    }
  };

  const generateBranch = (branch: Branch): void => {
    const indexOffset = bv.length / 3;
    branchInfo.push({ level: branch.level, v0: indexOffset, i0: bi.length });
    const shadeBase = 0.84 + 0.16 * (o.levels > 0 ? Math.min(1, branch.level / o.levels) : 0);
    const shade = Math.min(1, shadeBase + (hash01(branchNo * 13 + shape.seed) - 0.5) * 0.12);
    branchNo++;
    let orientation: V3 = [...branch.orientation];
    const origin: V3 = [...branch.origin];
    const sectionLength = branch.length / branch.sectionCount;
    const sections: Section[] = [];
    const N = branch.segmentCount + 1;

    for (let i = 0; i <= branch.sectionCount; i++) {
      let radius = branch.radius;
      if (i === branch.sectionCount && branch.level === o.levels) radius = 0.001;
      else if (o.type === 'deciduous') radius *= 1 - o.taper[branch.level] * (i / branch.sectionCount);
      else radius *= 1 - i / branch.sectionCount;

      const R = quatToMat(quatFromEuler(orientation));
      const v = i % 2 === 0 ? 0 : 1;
      // slightly darker toward the foot of the trunk
      const ring = branch.level === 0 ? shade * (0.88 + 0.12 * Math.min(1, origin[1] / Math.max(1, o.length[0]) * 2)) : shade;
      // birch: a few dark horizontal marks on the trunk and the thick branches
      const mark = shape.kind === 'birch' && branch.level <= 1 && i > 0 && i < branch.sectionCount && hash01(branchNo * 53 + i * 7 + shape.seed * 13) < (branch.level === 0 ? 0.55 : 0.2) ? 0.28 : 1;
      const c8 = Math.round(Math.max(0, Math.min(1, ring * mark)) * 255);
      for (let j = 0; j <= branch.segmentCount; j++) {
        const jj = j % branch.segmentCount;
        const angle = (2 * Math.PI * jj) / branch.segmentCount;
        const dir = matVec(R, [Math.cos(angle), 0, Math.sin(angle)]);
        bv.push(dir[0] * radius + origin[0], dir[1] * radius + origin[1], dir[2] * radius + origin[2]);
        bn.push(dir[0], dir[1], dir[2]);
        bu.push(j === branch.segmentCount ? 1 : jj / branch.segmentCount, v);
        bc.push(c8, c8, c8, 255);
      }
      sections.push({ origin: [...origin], orientation: [...orientation], radius });

      const step = matVec(R, [0, sectionLength, 0]);
      origin[0] += step[0]; origin[1] += step[1]; origin[2] += step[2];

      const gnarl = Math.max(1, 1 / Math.sqrt(radius)) * o.gnarliness[branch.level];
      const nx = rng.random(gnarl, -gnarl);
      const nz = rng.random(gnarl, -gnarl);
      if (i === branch.sectionCount) break; // ez-tree turns the end of the branch too, but nothing reads it
      orientation = [orientation[0] + nx, orientation[1], orientation[2] + nz];
      let q = quatFromEuler(orientation);
      q = quatMul(q, quatAxisAngle([0, 1, 0], o.twist[branch.level]));
      q = quatRotateTowards(q, forceQ, o.forceStrength / radius);
      orientation = eulerFromQuat(q);
    }

    for (let i = 0; i < branch.sectionCount; i++) {
      for (let j = 0; j < branch.segmentCount; j++) {
        const v1 = indexOffset + i * N + j;
        const v2 = v1 + 1;
        const v3 = v1 + N;
        const v4 = v2 + N;
        bi.push(v1, v3, v2, v2, v3, v4);
      }
    }

    if (o.type === 'deciduous') {
      const last = sections[sections.length - 1];
      if (branch.level < o.levels) {
        queue.push({
          origin: last.origin,
          orientation: last.orientation,
          length: o.length[branch.level + 1],
          radius: last.radius,
          level: branch.level + 1,
          sectionCount: branch.sectionCount,
          segmentCount: branch.segmentCount,
        });
      } else if (leafCount > 0) generateLeaf(last.origin, last.orientation);
    }
    if (branch.level === o.levels) generateLeaves(sections);
    else generateChildBranches(o.children[branch.level], branch.level + 1, sections);
  };

  while (queue.length > 0) generateBranch(queue.shift()!);

  // to engine winding: swap two corners of every triangle (the tree is seen from outside, counter-clockwise on screen)
  const flip = (idx: number[]): Uint32Array => {
    const out = new Uint32Array(idx.length);
    for (let i = 0; i < idx.length; i += 3) {
      out[i] = idx[i];
      out[i + 1] = idx[i + 2];
      out[i + 2] = idx[i + 1];
    }
    return out;
  };
  const bark = { positions: new Float32Array(bv), normals: new Float32Array(bn), uvs: new Float32Array(bu), colors: new Uint8Array(bc), indices: flip(bi) };
  const leaves =
    lv.length > 0
      ? { positions: new Float32Array(lv), normals: new Float32Array(ln), uvs: new Float32Array(lu), indices: flip(li), jitter: new Float32Array(lj), free: new Float32Array(lf), phase: new Float32Array(lp) }
      : null;
  let top = 0;
  for (let i = 1; i < bark.positions.length; i += 3) if (bark.positions[i] > top) top = bark.positions[i];
  if (leaves) for (let i = 1; i < leaves.positions.length; i += 3) if (leaves.positions[i] > top) top = leaves.positions[i];
  return { shape, bark, leaves, top: top > 0 ? top : 1, triangles: bark.indices.length / 3 + (leaves ? leaves.indices.length / 3 : 0), branches: branchInfo, leafStarts: Uint32Array.from(leafStarts), levels: o.levels };
}

function normalize3(v: V3): V3 {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}

// ---------------------------------------------------------------- colours

type RGB = [number, number, number];

function rgbToHsl([r, g, b]: RGB): RGB {
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h /= 6;
  return [h, s, l];
}
function hslToRgb([h, s, l]: RGB): RGB {
  if (s === 0) return [l, l, l];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const f = (t: number): number => {
    let x = t;
    if (x < 0) x += 1;
    if (x > 1) x -= 1;
    if (x < 1 / 6) return p + (q - p) * 6 * x;
    if (x < 1 / 2) return q;
    if (x < 2 / 3) return p + (q - p) * (2 / 3 - x) * 6;
    return p;
  };
  return [f(h + 1 / 3), f(h), f(h - 1 / 3)];
}

/** The colours the Tree node has as defaults (a colour left exactly at these is replaced by the kind's own). */
export const DEFAULT_LEAF_COLOR: readonly number[] = [0.28, 0.55, 0.18, 1];
export const DEFAULT_BARK_COLOR: readonly number[] = [0.52, 0.38, 0.26, 1];
const KIND_COLORS: Partial<Record<TreeKind, { leaf?: readonly number[]; bark?: readonly number[] }>> = {
  pine: { leaf: [0.09, 0.28, 0.2, 1], bark: [0.42, 0.22, 0.15, 1] },
  birch: { leaf: [0.6, 0.74, 0.24, 1], bark: [0.97, 0.95, 0.9, 1] },
  ash: { leaf: [0.34, 0.52, 0.24, 1], bark: [0.46, 0.44, 0.41, 1] },
  bush: { leaf: [0.16, 0.5, 0.14, 1] },
  bare: { bark: [0.4, 0.34, 0.3, 1] },
};
const sameColor = (a: readonly number[], b: readonly number[]): boolean => a.length === b.length && a.every((v, i) => v === b[i]);
/** The leaf and bark colour to grow with: the user's own if they changed it, otherwise the kind's own (oak keeps the defaults). */
export function kindColors(kind: TreeKind, leaf: readonly number[], bark: readonly number[]): { leaf: readonly number[]; bark: readonly number[] } {
  const k = KIND_COLORS[kind] ?? {};
  return {
    leaf: sameColor(leaf, DEFAULT_LEAF_COLOR) && k.leaf ? k.leaf : leaf,
    bark: sameColor(bark, DEFAULT_BARK_COLOR) && k.bark ? k.bark : bark,
  };
}

export interface TreeLook {
  /** Straight sRGB 0..1. */
  barkColor: readonly number[];
  leafColor: readonly number[];
  /** Leaves come from the user's picture: only the brightness is jittered, the hue stays. */
  leafPicture: boolean;
  /** How far the leaf colour moves between variants and leaf to leaf (0..1). */
  variation: number;
  /** Which of the Variants this is (0 keeps the colour as chosen). */
  variant: number;
  /** Height of the tree in metres. */
  height: number;
}

/** The colour shift of one variant: hue, saturation factor and lightness factor (all 0 for variant 0). */
export function variantShift(variant: number, variation: number): { hue: number; sat: number; light: number } {
  if (variant <= 0 || variation <= 0) return { hue: 0, sat: 1, light: 1 };
  return {
    hue: (hash01(variant * 101 + 3) - 0.5) * 2 * variation * 0.12,
    sat: 1 + (hash01(variant * 57 + 11) - 0.5) * variation * 0.5,
    light: 1 + (hash01(variant * 29 + 7) - 0.5) * variation * 0.6,
  };
}

/** Per-vertex leaf colours (rgba8). */
export function leafColors(g: TreeGeometry, look: Pick<TreeLook, 'leafColor' | 'leafPicture' | 'variation' | 'variant'>): Uint8Array {
  const l = g.leaves;
  if (!l) return new Uint8Array(0);
  const n = l.jitter.length;
  const out = new Uint8Array(n * 4);
  const shift = variantShift(look.variant, look.variation);
  const hsl = rgbToHsl([look.leafColor[0], look.leafColor[1], look.leafColor[2]]);
  const a = Math.round((look.leafColor[3] ?? 1) * 255);
  for (let i = 0; i < n; i++) {
    const j = l.jitter[i];
    // leaves near the tip of the branch lean slightly lighter, every leaf has its own small colour shift
    let rgb: RGB;
    if (look.leafPicture) {
      const k = Math.min(1, Math.max(0, (0.88 + (j - 0.5) * 0.2) * shift.light));
      rgb = [k, k, k];
    } else {
      const h = hsl[0] + shift.hue + (j - 0.5) * (0.025 + look.variation * 0.04);
      const s = Math.min(1, Math.max(0, hsl[1] * shift.sat));
      const lt = Math.min(0.95, Math.max(0.03, hsl[2] * shift.light * (1 + (j - 0.5) * (0.28 + look.variation * 0.3))));
      rgb = hslToRgb([(h + 1) % 1, s, lt]);
    }
    out[i * 4] = Math.round(rgb[0] * 255);
    out[i * 4 + 1] = Math.round(rgb[1] * 255);
    out[i * 4 + 2] = Math.round(rgb[2] * 255);
    out[i * 4 + 3] = a;
  }
  return out;
}

// ---------------------------------------------------------------- ParsedModel meshes

function boundsOf(p: Float32Array): ParsedModel['bounds'] {
  const min: V3 = [Infinity, Infinity, Infinity], max: V3 = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < p.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      const v = p[i + k];
      if (v < min[k]) min[k] = v;
      if (v > max[k]) max[k] = v;
    }
  }
  return isFinite(min[0]) ? { min, max } : { min: [0, 0, 0], max: [0, 0, 0] };
}

function scaled(src: Float32Array, k: number): Float32Array {
  const out = new Float32Array(src.length);
  for (let i = 0; i < src.length; i++) out[i] = src[i] * k;
  return out;
}

export interface TreeMeshes {
  bark: ParsedModel;
  /** null = no leaves. */
  leaves: ParsedModel | null;
  /** ez units to metres. */
  scale: number;
}

const modelOf = (positions: Float32Array, normals: Float32Array, uvs: Float32Array, colors: Uint8Array, indices: Uint32Array, material: ParsedModel['materials'][number]): ParsedModel => ({
  positions,
  normals,
  uvs,
  colors,
  indices,
  groups: [{ start: 0, count: indices.length, material: 0 }],
  materials: [material],
  bounds: boundsOf(positions),
  vertexCount: positions.length / 3,
  triangleCount: indices.length / 3,
  hasUVs: true,
  hasColors: true,
  notes: [],
});

/** The still meshes of a grown tree in metres, coloured as the look says. A picture for the bark or the leaves is attached by the caller (as the part's Material). */
export function treeMeshes(g: TreeGeometry, look: TreeLook): TreeMeshes {
  const scale = look.height / g.top;
  const b = look.barkColor;
  const bark = modelOf(scaled(g.bark.positions, scale), g.bark.normals, g.bark.uvs, g.bark.colors, g.bark.indices, {
    baseColor: [b[0], b[1], b[2], 1],
    doubleSided: true,
    alphaMode: 'opaque',
    alphaCutoff: 0.5,
    texture: null,
  });
  let leaves: ParsedModel | null = null;
  if (g.leaves) {
    leaves = modelOf(scaled(g.leaves.positions, scale), g.leaves.normals, g.leaves.uvs, leafColors(g, look), g.leaves.indices, {
      baseColor: [1, 1, 1, 1],
      doubleSided: true,
      alphaMode: 'mask',
      alphaCutoff: 0.5,
      texture: null,
    });
  }
  return { bark, leaves, scale };
}

// ---------------------------------------------------------------- wind

export interface WindClock {
  /** The angle (radians) of a sway with `hz` cycles per second at this moment; whole cycles per loop when the project loops. */
  angle(hz: number): number;
}

/** A clock that is never read (wind 0): lets a node build its clock without touching `ctx.time`. */
export const STILL_TIME = { seconds: 0, phase: 0, loop: false, duration: 0 };

export function windClock(time: { seconds: number; phase: number; loop: boolean; duration: number }): WindClock {
  return {
    angle: (hz) => {
      if (time.loop && time.duration > 0) return Math.PI * 2 * Math.max(1, Math.round(hz * time.duration)) * time.phase;
      return Math.PI * 2 * hz * time.seconds;
    },
  };
}

/**
 * The moving positions of a tree at one moment: the tree leans and sways with height (the top most), twigs shake a little, and each
 * leaf flutters on its own. Only positions change; counts and triangles stay. `wind` is 0..10 (0 = the still positions are returned).
 */
export function windPositions(still: Float32Array, kind: 'bark' | 'leaves', g: TreeGeometry, scale: number, height: number, wind: number, clock: WindClock): Float32Array {
  if (wind <= 0) return still;
  const amp = (wind / 10) * 0.1 * height;
  const a1 = clock.angle(0.3), a2 = clock.angle(0.7) + 1.3, a3 = clock.angle(1.9), a4 = clock.angle(2.6);
  const sway = 0.38 + 0.55 * Math.sin(a1) + 0.3 * Math.sin(a2);
  const sideSway = 0.35 * Math.sin(clock.angle(0.4) + 0.8) + 0.2 * Math.sin(clock.angle(0.9));
  const out = new Float32Array(still.length);
  const flutter = kind === 'leaves' ? g.leaves : null;
  const leafSize = g.shape.tweaks.leafSize * TREE_PRESETS[g.shape.kind].leaves.size * scale;
  for (let i = 0, n = still.length / 3; i < n; i++) {
    const x = still[i * 3], y = still[i * 3 + 1], z = still[i * 3 + 2];
    const h = Math.max(0, y / height);
    const lean = amp * h * h;
    let dx = lean * sway;
    let dz = lean * sideSway;
    // twigs shake: a small, quicker movement that grows with height
    const shake = amp * 0.08 * h * Math.sin(a3 + x * 2.1 + z * 1.7);
    dx += shake;
    dz += shake * 0.6;
    let dy = -Math.abs(lean * sway) * 0.15; // the top dips a little as it leans (the branch keeps its length)
    if (flutter) {
      const w = flutter.free[i];
      const f = Math.sin(a4 + flutter.phase[i]) * (wind / 10) * leafSize * 0.35 * w;
      dx += flutter.normals[i * 3] * f;
      dy += flutter.normals[i * 3 + 1] * f;
      dz += flutter.normals[i * 3 + 2] * f;
    }
    out[i * 3] = x + dx;
    out[i * 3 + 1] = y + dy;
    out[i * 3 + 2] = z + dz;
  }
  return out;
}

/** A mesh with new positions (same everything else); `bounds` stays the still tree's so a scene's camera does not shake. */
export function withPositions(mesh: ParsedModel, positions: Float32Array, liveKey: string): ParsedModel {
  return { ...mesh, positions, liveKey };
}


// ---------------------------------------------------------------- lighter versions (for copies far away)

/** One lighter version of a grown tree: its meshes, and a geometry whose per-vertex wind arrays match the lighter leaf mesh. */
export interface TreeLod {
  bark: ParsedModel;
  leaves: ParsedModel | null;
  /** Pass this as `g` to `windPositions` for `leaves` (and for `bark`, where it is unused). */
  wind: TreeGeometry;
}

interface LodRecipe {
  /** Keep every n-th leaf. */
  leafEvery: number;
  /** The kept leaves grow by this factor around their middle, so the crown keeps its fullness. */
  grow: number;
  /** A leaf shape of 6 corners becomes a 4 corner diamond (half the triangles). */
  diamond: boolean;
  /** The finest branch layer kept (0 = trunk only). */
  maxLevel: (levels: number) => number;
}

/** [medium (about a third of the triangles), far (about a tenth)] */
const LOD_RECIPES: LodRecipe[] = [
  { leafEvery: 3, grow: 1.45, diamond: false, maxLevel: (l) => (l >= 2 ? l - 1 : l) },
  { leafEvery: 7, grow: 2.2, diamond: true, maxLevel: (l) => Math.max(0, Math.min(1, l - 1)) },
];

function barkLod(g: TreeGeometry, bark: ParsedModel, maxLevel: number): ParsedModel {
  const br = g.branches;
  const nv = bark.vertexCount;
  const ni = bark.indices.length;
  const remap = new Int32Array(nv).fill(-1);
  let outV = 0, outI = 0;
  for (let b = 0; b < br.length; b++) {
    if (br[b].level > maxLevel) continue;
    const v1 = b + 1 < br.length ? br[b + 1].v0 : nv;
    const i1 = b + 1 < br.length ? br[b + 1].i0 : ni;
    for (let v = br[b].v0; v < v1; v++) remap[v] = outV++;
    outI += i1 - br[b].i0;
  }
  const positions = new Float32Array(outV * 3), normals = new Float32Array(outV * 3), uvs = new Float32Array(outV * 2), colors = new Uint8Array(outV * 4);
  for (let v = 0; v < nv; v++) {
    const o = remap[v];
    if (o < 0) continue;
    positions.set(bark.positions.subarray(v * 3, v * 3 + 3), o * 3);
    normals.set(bark.normals.subarray(v * 3, v * 3 + 3), o * 3);
    uvs.set(bark.uvs.subarray(v * 2, v * 2 + 2), o * 2);
    colors.set(bark.colors.subarray(v * 4, v * 4 + 4), o * 4);
  }
  const indices = new Uint32Array(outI);
  let w = 0;
  for (let b = 0; b < br.length; b++) {
    if (br[b].level > maxLevel) continue;
    const i1 = b + 1 < br.length ? br[b + 1].i0 : ni;
    for (let i = br[b].i0; i < i1; i++) indices[w++] = remap[bark.indices[i]];
  }
  return modelOf(positions, normals, uvs, colors, indices, bark.materials[0]);
}

function leavesLod(g: TreeGeometry, leaves: ParsedModel, r: LodRecipe): { mesh: ParsedModel; src: Uint32Array } {
  const starts = g.leafStarts;
  const nLeaf = starts.length;
  const nv = leaves.vertexCount;
  const preset = TREE_PRESETS[g.shape.kind].leaves;
  const diamond = r.diamond && !g.shape.cards && !preset.needles && g.shape.detail !== 'low';
  const leafOf = (v: number): number => {
    let lo = 0, hi = nLeaf - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= v) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  };
  const end = (l: number): number => (l + 1 < nLeaf ? starts[l + 1] : nv);
  const src: number[] = [];
  const remap = new Int32Array(nv).fill(-1);
  const pos: number[] = [];
  const idx: number[] = [];
  for (let l = 0; l < nLeaf; l += r.leafEvery) {
    const a = starts[l], e = end(l);
    // the middle of the leaf, to grow it around
    let cx = 0, cy = 0, cz = 0;
    for (let v = a; v < e; v++) {
      cx += leaves.positions[v * 3];
      cy += leaves.positions[v * 3 + 1];
      cz += leaves.positions[v * 3 + 2];
    }
    const k = 1 / Math.max(1, e - a);
    cx *= k; cy *= k; cz *= k;
    const take = (v: number): number => {
      if (remap[v] >= 0) return remap[v];
      const o = src.length;
      remap[v] = o;
      src.push(v);
      pos.push(cx + (leaves.positions[v * 3] - cx) * r.grow, cy + (leaves.positions[v * 3 + 1] - cy) * r.grow, cz + (leaves.positions[v * 3 + 2] - cz) * r.grow);
      return o;
    };
    if (diamond) {
      // a leaf is two cards of 6 corners (0 foot, 1-2 widest, 3-4 narrower, 5 tip): keep the foot, the widest pair and the tip
      for (let c = a; c + 6 <= e; c += 6) idx.push(take(c), take(c + 1), take(c + 2), take(c + 1), take(c + 5), take(c + 2));
    } else {
      for (let v = a; v < e; v++) take(v);
    }
  }
  if (!diamond) {
    // the triangles of the kept leaves (they follow the leaves in order)
    for (let i = 0; i < leaves.indices.length; i += 3) {
      const l = leafOf(leaves.indices[i]);
      if (l % r.leafEvery !== 0) continue;
      idx.push(remap[leaves.indices[i]], remap[leaves.indices[i + 1]], remap[leaves.indices[i + 2]]);
    }
  }
  const n = src.length;
  const normals = new Float32Array(n * 3), uvs = new Float32Array(n * 2), colors = new Uint8Array(n * 4);
  for (let o = 0; o < n; o++) {
    const v = src[o];
    normals.set(leaves.normals.subarray(v * 3, v * 3 + 3), o * 3);
    uvs.set(leaves.uvs.subarray(v * 2, v * 2 + 2), o * 2);
    colors.set(leaves.colors.subarray(v * 4, v * 4 + 4), o * 4);
  }
  return { mesh: modelOf(Float32Array.from(pos), normals, uvs, colors, Uint32Array.from(idx), leaves.materials[0]), src: Uint32Array.from(src) };
}

const lodCache = new WeakMap<TreeMeshes, TreeLod[]>();

/**
 * The lighter versions of a tree's meshes, medium first then far, made once and kept with the meshes. Same colours, same material, the
 * crown keeps its size: fewer leaves (bigger), no thinnest twigs.
 */
export function getTreeLods(g: TreeGeometry, m: TreeMeshes): TreeLod[] {
  const hit = lodCache.get(m);
  if (hit) return hit;
  const out = LOD_RECIPES.map((r): TreeLod => {
    const bark = barkLod(g, m.bark, r.maxLevel(g.levels));
    if (!m.leaves || !g.leaves || !g.leafStarts.length) return { bark, leaves: null, wind: g };
    const { mesh, src } = leavesLod(g, m.leaves, r);
    const pick3 = (a: Float32Array, k: number): Float32Array => {
      const o = new Float32Array(src.length * k);
      for (let i = 0; i < src.length; i++) for (let j = 0; j < k; j++) o[i * k + j] = a[src[i] * k + j];
      return o;
    };
    const wind: TreeGeometry = { ...g, leaves: { ...g.leaves, normals: pick3(g.leaves.normals, 3), free: pick3(g.leaves.free, 1), phase: pick3(g.leaves.phase, 1) } };
    return { bark, leaves: mesh, wind };
  });
  lodCache.set(m, out);
  return out;
}

// ---------------------------------------------------------------- caches (pure functions of their key)

const geometryCache = new Map<string, TreeGeometry>();
const meshCache = new Map<string, TreeMeshes>();
const MAX_GEOMETRIES = 40;
const MAX_MESHES = 40;

function remember<T>(map: Map<string, T>, key: string, max: number, make: () => T): T {
  const hit = map.get(key);
  if (hit !== undefined) {
    map.delete(key);
    map.set(key, hit);
    return hit;
  }
  const v = make();
  map.set(key, v);
  while (map.size > max) map.delete(map.keys().next().value as string);
  return v;
}

/** Grow a tree, or take the one grown before with the same shape. */
export function getTreeGeometry(shape: TreeShape): TreeGeometry {
  return remember(geometryCache, shapeKey(shape), MAX_GEOMETRIES, () => growTree(shape));
}

/** The still meshes, kept while the shape, colours and height stay the same. */
export function getTreeMeshes(shape: TreeShape, look: TreeLook): TreeMeshes {
  const key = [shapeKey(shape), look.height, look.barkColor.join(','), look.leafColor.join(','), look.leafPicture ? 1 : 0, look.variation, look.variant].join('#');
  return remember(meshCache, key, MAX_MESHES, () => treeMeshes(getTreeGeometry(shape), look));
}

export function clearTreeCaches(): void {
  geometryCache.clear();
  meshCache.clear();
}
