/**
 * The built-in animals of the 3D Animal node: a cat and a dog made of rounded capsules (body, neck, head with ears, tail, four legs
 * with upper leg, lower leg and paw), skinned to a small bone tree. Built in code (no files, no outside art) and cached per look.
 * glTF axes, the animal stands on y = 0 and looks toward +x, its RIGHT side is toward +z (the side the camera sees), so a front view
 * of the picture is a side view of the animal. The joints sit where the 17 points of Animal Pose are (eyes aside), so a picture of
 * an animal can be copied bone by bone (see animal-retarget.ts).
 */
import type { ModelRig, RigNode } from './character-rig';
import { computeBounds, type ParsedModel } from './gen-model';
import type { V3 } from './character-retarget';

export type AnimalKind = 'cat' | 'dog';
export type LegId = 'fl' | 'fr' | 'bl' | 'br';
export const LEGS: readonly LegId[] = ['fl', 'fr', 'bl', 'br'];

/** What the retargeting needs to know about a built animal. */
export interface AnimalRest {
  kind: AnimalKind;
  model: ParsedModel;
  /** Bone name -> node index. */
  bone: Record<string, number>;
  /** Bone name -> rest position (world, rest rotations are all the identity). */
  at: Record<string, V3>;
  /** Where the tip of the nose is at rest (the head bone aims at it). */
  nose: V3;
  /** Radius of a paw: the lowest point of a paw is its joint minus this. */
  pawR: number;
}

interface Spec {
  /** Pelvis to chest, back height above the floor, body radius, chest radius. */
  L: number; bodyR: number; chestR: number;
  /** Half the distance between the left and right legs. */
  w: number;
  neckLen: number; neckUp: number;
  headR: number; snoutLen: number; snoutR: number;
  /** Front leg: upper, lower, paw radius. */
  fu: number; fl: number; pawR: number;
  /** Hind leg: upper, how far the knee sits forward and the paw back. */
  hu: number; kneeFwd: number; pawBack: number;
  legR: number;
  tail: { len: number; angles: number[]; r: number };
  ear: { len: number; r: number; wide: number; floppy: boolean; at: number };
  light: number;
}

const SPECS: Record<AnimalKind, Spec> = {
  cat: {
    L: 0.28, bodyR: 0.08, chestR: 0.088, w: 0.05, neckLen: 0.07, neckUp: 45,
    headR: 0.068, snoutLen: 0.015, snoutR: 0.036,
    fu: 0.09, fl: 0.09, pawR: 0.03, hu: 0.1, kneeFwd: 0.04, pawBack: 0.035, legR: 0.034,
    tail: { len: 0.11, angles: [8, 30, 60], r: 0.028 },
    ear: { len: 0.085, r: 0.036, wide: 0.35, floppy: false, at: 0.5 },
    light: 0.6,
  },
  dog: {
    L: 0.4, bodyR: 0.1, chestR: 0.118, w: 0.07, neckLen: 0.1, neckUp: 50,
    headR: 0.08, snoutLen: 0.075, snoutR: 0.046,
    fu: 0.17, fl: 0.17, pawR: 0.04, hu: 0.17, kneeFwd: 0.05, pawBack: 0.045, legR: 0.05,
    tail: { len: 0.09, angles: [40, 55, 70], r: 0.03 },
    ear: { len: 0.11, r: 0.044, wide: 0.3, floppy: true, at: 0.6 },
    light: 0.55,
  },
};

interface BoneDef { name: string; parent: string | null; at: V3 }

interface Segment {
  a: V3; b: V3; rA: number; rB: number;
  /** Width (toward the sides) relative to the radius. */
  wide: number;
  bone: string; before: string | null; after: string | null;
  material: 0 | 1 | 2;
}

const sub3 = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add3 = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const norm3 = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const cross3 = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot3 = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const smooth = (e0: number, e1: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};
const rad = (d: number) => (d * Math.PI) / 180;

/** The rest skeleton and the pieces of one animal. */
function layout(s: Spec) {
  const bones: BoneDef[] = [];
  const at: Record<string, V3> = {};
  const put = (name: string, parent: string | null, p: V3) => {
    bones.push({ name, parent, at: p });
    at[name] = p;
  };
  const { L } = s;
  const H = s.fu + s.fl + 0.03 + s.pawR; // back height: the front legs reach the floor
  put('root', null, [0, 0, 0]);
  put('pelvis', 'root', [-L / 2, H, 0]);
  put('spine', 'pelvis', [0, H, 0]);
  put('chest', 'spine', [L / 2, H, 0]);
  put('neckBase', 'chest', [L / 2 + 0.01, H + 0.005, 0]);
  const head: V3 = [L / 2 + 0.01 + s.neckLen * Math.cos(rad(s.neckUp)), H + 0.005 + s.neckLen * Math.sin(rad(s.neckUp)), 0];
  put('head', 'neckBase', head);
  const hr = s.headR;
  // ears: root on the top of the head, pointing up (cat) or hanging down (dog)
  for (const [id, z] of [['earL', -1], ['earR', 1]] as const) put(id, 'head', [head[0] + hr * (s.ear.floppy ? 0.15 : 0.45), head[1] + hr * (s.ear.floppy ? 0.7 : 0.85), z * hr * (s.ear.floppy ? 0.8 : s.ear.at)]);
  // tail
  let tp: V3 = [-L / 2 - 0.04, H + 0.015, 0];
  const tailPts: V3[] = [];
  put('tail1', 'pelvis', tp);
  tailPts.push(tp);
  s.tail.angles.forEach((a, i) => {
    tp = [tp[0] - s.tail.len * Math.cos(rad(a)), tp[1] + s.tail.len * Math.sin(rad(a)), 0];
    tailPts.push(tp);
    if (i < s.tail.angles.length - 1) put(`tail${i + 2}`, `tail${i + 1}`, tp);
  });
  // legs: the paw joints sit on the floor (y = paw radius)
  for (const leg of LEGS) {
    const front = leg[0] === 'f';
    const z = (leg[1] === 'l' ? -1 : 1) * s.w;
    if (front) {
      const sh: V3 = [L / 2 - 0.02, H - 0.03, z];
      const el: V3 = add3(sh, [-0.012, -s.fu, 0]);
      put(`${leg}Up`, 'chest', sh);
      put(`${leg}Low`, `${leg}Up`, el);
      put(`${leg}Paw`, `${leg}Low`, [el[0] + 0.012, s.pawR, z]);
    } else {
      const hip: V3 = [-L / 2 + 0.03, H - 0.03, z];
      const kn: V3 = add3(hip, [s.kneeFwd, -Math.sqrt(s.hu * s.hu - s.kneeFwd * s.kneeFwd), 0]);
      put(`${leg}Up`, 'pelvis', hip);
      put(`${leg}Low`, `${leg}Up`, kn);
      put(`${leg}Paw`, `${leg}Low`, [kn[0] - s.pawBack, s.pawR, z]);
    }
  }
  return { bones, at, head, tailPts };
}

/** The pieces (capsules) that make the body, skinned to the bones. */
function segments(s: Spec, at: Record<string, V3>, head: V3, tailPts: V3[]): Segment[] {
  const { L } = s;
  const H = at.pelvis[1];
  const hr = s.headR;
  const segs: Segment[] = [
    { a: [-L / 2 - 0.01, H, 0], b: at.spine, rA: s.bodyR * 0.95, rB: s.bodyR, wide: 0.92, bone: 'pelvis', before: null, after: 'spine', material: 0 },
    { a: at.spine, b: at.chest, rA: s.bodyR, rB: s.chestR, wide: 0.88, bone: 'spine', before: 'pelvis', after: 'chest', material: 0 },
    { a: at.chest, b: at.neckBase, rA: s.chestR, rB: s.chestR * 0.85, wide: 0.85, bone: 'chest', before: 'spine', after: 'neckBase', material: 0 },
    { a: at.neckBase, b: head, rA: s.chestR * 0.78, rB: hr * 0.72, wide: 0.9, bone: 'neckBase', before: 'chest', after: 'head', material: 0 },
    // head: skull, snout
    { a: [head[0] + hr * 0.3, head[1] + hr * 0.1, 0], b: [head[0] + hr * 0.5, head[1] + hr * 0.1, 0], rA: hr, rB: hr, wide: 0.95, bone: 'head', before: 'neckBase', after: null, material: 0 },
    { a: [head[0] + hr * 1.25, head[1] - hr * 0.2, 0], b: [head[0] + hr * 1.25 + s.snoutLen, head[1] - hr * 0.28, 0], rA: s.snoutR, rB: s.snoutR * 0.85, wide: 0.9, bone: 'head', before: null, after: null, material: 2 },
  ];
  const tipX = head[0] + hr * 1.25 + s.snoutLen + s.snoutR * 0.55;
  // nose pad and eyes (dark)
  segs.push({ a: [tipX, head[1] - hr * 0.26, 0], b: [tipX + 0.002, head[1] - hr * 0.26, 0], rA: s.snoutR * 0.38, rB: s.snoutR * 0.38, wide: 1, bone: 'head', before: null, after: null, material: 1 });
  for (const z of [-1, 1]) {
    segs.push({ a: [head[0] + hr * 1.0, head[1] + hr * 0.38, z * hr * 0.62], b: [head[0] + hr * 1.02, head[1] + hr * 0.38, z * hr * 0.62], rA: hr * 0.2, rB: hr * 0.2, wide: 1, bone: 'head', before: null, after: null, material: 1 });
  }
  // ears
  for (const [id, z] of [['earL', -1], ['earR', 1]] as const) {
    const root = at[id];
    const tip: V3 = s.ear.floppy ? [root[0] - 0.035, root[1] - s.ear.len * 0.9, z * hr * 1.05] : [root[0] - 0.012, root[1] + s.ear.len, z * hr * 0.12];
    segs.push({ a: root, b: tip, rA: s.ear.r, rB: s.ear.floppy ? s.ear.r * 0.6 : s.ear.r * 0.12, wide: s.ear.wide, bone: id, before: 'head', after: null, material: 0 });
  }
  // tail
  const names = ['tail1', 'tail2', 'tail3'];
  for (let i = 0; i + 1 < tailPts.length; i++) {
    segs.push({ a: tailPts[i], b: tailPts[i + 1], rA: s.tail.r * (1 - i * 0.12), rB: s.tail.r * (1 - (i + 1) * 0.12), wide: 1, bone: names[i], before: i === 0 ? 'pelvis' : names[i - 1], after: names[i + 1] && i + 2 < tailPts.length ? names[i + 1] : null, material: 0 });
  }
  // legs
  for (const leg of LEGS) {
    const up = at[`${leg}Up`], low = at[`${leg}Low`], paw = at[`${leg}Paw`];
    segs.push(
      { a: up, b: low, rA: s.legR * 1.25, rB: s.legR, wide: 1, bone: `${leg}Up`, before: leg[0] === 'f' ? 'chest' : 'pelvis', after: `${leg}Low`, material: 0 },
      { a: low, b: paw, rA: s.legR, rB: s.legR * 0.7, wide: 1, bone: `${leg}Low`, before: `${leg}Up`, after: `${leg}Paw`, material: 0 },
      { a: [paw[0] - 0.003, paw[1], paw[2]], b: [paw[0] + s.pawR * 1.3, paw[1], paw[2]], rA: s.pawR, rB: s.pawR * 0.9, wide: 0.9, bone: `${leg}Paw`, before: `${leg}Low`, after: null, material: 2 },
    );
  }
  return segs;
}

const SIDES = 14;
const CAP_RINGS = 4;
const MID_RINGS = 2;
const cache = new Map<string, AnimalRest>();

/** The animal (built once per kind and colour, shared; its arrays are never changed: posing writes into copies). */
export function animalMannequin(kind: AnimalKind, color: readonly number[]): AnimalRest {
  const col: [number, number, number] = [color[0] ?? 0.86, color[1] ?? 0.52, color[2] ?? 0.2];
  const key = `${kind}|${col.map((c) => Math.round(c * 255)).join(',')}`;
  const hit = cache.get(key);
  if (hit) return hit;
  if (cache.size > 24) cache.delete(cache.keys().next().value as string);
  const s = SPECS[kind];
  const { bones, at, head, tailPts } = layout(s);
  const index: Record<string, number> = {};
  bones.forEach((b, i) => (index[b.name] = i));
  const nodes: RigNode[] = bones.map((b) => {
    const pa = b.parent ? at[b.parent] : ([0, 0, 0] as V3);
    return { name: b.name, parent: b.parent ? index[b.parent] : -1, t: sub3(b.at, pa), r: [0, 0, 0, 1], s: [1, 1, 1] };
  });
  const rig: ModelRig = { nodes, order: bones.map((_, i) => i) };

  const P: number[] = [], N: number[] = [], J: number[] = [], W: number[] = [];
  const I: number[][] = [[], [], []];
  for (const seg of segments(s, at, head, tailPts)) {
    const len = Math.hypot(...sub3(seg.b, seg.a)) || 1e-4;
    const d = norm3(sub3(seg.b, seg.a));
    let u = sub3([0, 0, 1], [d[0] * d[2], d[1] * d[2], d[2] * d[2]]); // sideways, across the capsule
    if (Math.hypot(...u) < 0.2) u = sub3([1, 0, 0], [d[0] * d[0], d[1] * d[0], d[2] * d[0]]);
    u = norm3(u);
    const v = cross3(d, u);
    const prof: [number, number][] = [];
    for (let k = 0; k <= CAP_RINGS; k++) {
      const f = (k / CAP_RINGS) * (Math.PI / 2);
      prof.push([-seg.rA * Math.cos(f), seg.rA * Math.sin(f)]);
    }
    for (let k = 1; k < MID_RINGS; k++) {
      const t = k / MID_RINGS;
      prof.push([len * t, seg.rA + (seg.rB - seg.rA) * t]);
    }
    prof.push([len, seg.rB]);
    for (let k = CAP_RINGS - 1; k >= 0; k--) {
      const f = (k / CAP_RINGS) * (Math.PI / 2);
      prof.push([len + seg.rB * Math.cos(f), seg.rB * Math.sin(f)]);
    }
    const base = P.length / 3;
    const bi = seg.before ? index[seg.before] : -1;
    const ai = seg.after ? index[seg.after] : -1;
    for (let r = 0; r < prof.length; r++) {
      const [t, rd] = prof[r];
      const p0 = prof[Math.max(0, r - 1)], p1 = prof[Math.min(prof.length - 1, r + 1)];
      const dA = p1[0] - p0[0], dR = p1[1] - p0[1];
      const sl = Math.hypot(dA, dR) || 1;
      const nA = -dR / sl, nR = dA / sl;
      const wBefore = bi >= 0 ? 0.5 * (1 - smooth(0, len * 0.35, t)) : 0;
      const wAfter = ai >= 0 ? 0.5 * smooth(len * 0.65, len, t) : 0;
      for (let k = 0; k < SIDES; k++) {
        const th = (k / SIDES) * Math.PI * 2;
        const c = Math.cos(th), sn = Math.sin(th);
        const ox = c * rd * seg.wide, oy = sn * rd;
        P.push(seg.a[0] + d[0] * t + u[0] * ox + v[0] * oy, seg.a[1] + d[1] * t + u[1] * ox + v[1] * oy, seg.a[2] + d[2] * t + u[2] * ox + v[2] * oy);
        const nr: [number, number] = [c / seg.wide, sn];
        const nl = Math.hypot(nr[0], nr[1]) || 1;
        const rx = (nr[0] / nl) * nR, ry = (nr[1] / nl) * nR;
        const nv = norm3([d[0] * nA + u[0] * rx + v[0] * ry, d[1] * nA + u[1] * rx + v[1] * ry, d[2] * nA + u[2] * rx + v[2] * ry]);
        N.push(nv[0], nv[1], nv[2]);
        J.push(index[seg.bone], Math.max(bi, 0), Math.max(ai, 0), 0);
        W.push(1 - wBefore - wAfter, wBefore, wAfter, 0);
      }
    }
    const out = I[seg.material];
    for (let r = 0; r + 1 < prof.length; r++) {
      for (let k = 0; k < SIDES; k++) {
        const a = base + r * SIDES + k, b = base + r * SIDES + ((k + 1) % SIDES), c = base + (r + 1) * SIDES + k, e = base + (r + 1) * SIDES + ((k + 1) % SIDES);
        // wind so the face normal points out (checked against the stored normals below)
        out.push(a, b, c, b, e, c);
      }
    }
  }
  // keep the triangle winding consistent with the normals: flip a triangle whose face normal points against its vertex normals
  for (const list of I) {
    for (let i = 0; i < list.length; i += 3) {
      const [a, b, c] = [list[i], list[i + 1], list[i + 2]];
      const pa: V3 = [P[a * 3], P[a * 3 + 1], P[a * 3 + 2]], pb: V3 = [P[b * 3], P[b * 3 + 1], P[b * 3 + 2]], pc: V3 = [P[c * 3], P[c * 3 + 1], P[c * 3 + 2]];
      const fn = cross3(sub3(pb, pa), sub3(pc, pa));
      const vn: V3 = [N[a * 3] + N[b * 3] + N[c * 3], N[a * 3 + 1] + N[b * 3 + 1] + N[c * 3 + 1], N[a * 3 + 2] + N[b * 3 + 2] + N[c * 3 + 2]];
      if (dot3(fn, vn) < 0) {
        list[i + 1] = c;
        list[i + 2] = b;
      }
    }
  }
  const all = [...I[0], ...I[1], ...I[2]];
  const count = P.length / 3;
  const raw = Float32Array.from(P);
  const rawN = Float32Array.from(N);
  const positions = new Float32Array(count * 3);
  const normals = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    positions.set([raw[i * 3], raw[i * 3 + 1], -raw[i * 3 + 2]], i * 3);
    normals.set([rawN[i * 3], rawN[i * 3 + 1], -rawN[i * 3 + 2]], i * 3);
  }
  const ibm = new Float32Array(bones.length * 16);
  bones.forEach((b, i) => ibm.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -b.at[0], -b.at[1], -b.at[2], 1], i * 16));
  const lighter = (k: number): [number, number, number, number] => [col[0] + (1 - col[0]) * k, col[1] + (1 - col[1]) * k, col[2] + (1 - col[2]) * k, 1];
  const indices = Uint32Array.from(all);
  const groups = [] as ParsedModel['groups'];
  let start = 0;
  I.forEach((list, material) => {
    if (list.length) groups.push({ start, count: list.length, material });
    start += list.length;
  });
  const model: ParsedModel = {
    positions,
    normals,
    uvs: new Float32Array(count * 2),
    colors: new Uint8Array(count * 4).fill(255),
    indices,
    groups,
    materials: [
      { baseColor: [col[0], col[1], col[2], 1], doubleSided: false, alphaMode: 'opaque', alphaCutoff: 0.5, texture: null },
      { baseColor: [0.07, 0.06, 0.06, 1], doubleSided: false, alphaMode: 'opaque', alphaCutoff: 0.5, texture: null },
      { baseColor: lighter(s.light), doubleSided: false, alphaMode: 'opaque', alphaCutoff: 0.5, texture: null },
    ],
    bounds: computeBounds(positions),
    vertexCount: count,
    triangleCount: indices.length / 3,
    hasUVs: false,
    hasColors: false,
    notes: [],
    rig,
    skin: {
      joints: bones.map((_, i) => i),
      inverseBind: ibm,
      jointIndices: Uint16Array.from(J),
      weights: Float32Array.from(W),
      skinned: new Uint8Array(count).fill(1),
      rawPositions: raw,
      rawNormals: rawN,
    },
    clips: [],
  };
  const hr = s.headR;
  const nose: V3 = [head[0] + hr * 1.25 + s.snoutLen + s.snoutR * 0.55, head[1] - hr * 0.26, 0];
  const rest: AnimalRest = { kind, model, bone: index, at, nose, pawR: s.pawR };
  cache.set(key, rest);
  return rest;
}

export const ANIMAL_KINDS: readonly AnimalKind[] = ['cat', 'dog'];
