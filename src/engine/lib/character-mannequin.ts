/**
 * The built-in character: a neutral grey mannequin made of rounded limb segments, skinned to a standard humanoid skeleton in
 * a relaxed pose (arms a little away from the body). It is built in code (no files, no outside art) and cached.
 * Its head has a face: two dark oval eyes and a mouth (a second, dark material) with face shapes named after the standard
 * expressions (eyeBlinkLeft, eyeBlinkRight, jawOpen, mouthSmileLeft, mouthSmileRight), so a wired Face Capture works at once.
 * glTF axes, 1.75 m tall, facing +z, its left side at +x, like any rigged file.
 */
import type { HumanoidMap, HumanoidSlot, ModelMorphShape, ModelRig, RigNode } from './character-rig';
import { computeBounds, type ParsedModel } from './gen-model';
import type { V3 } from './character-retarget';

interface BoneDef {
  slot: HumanoidSlot;
  name: string;
  parent: HumanoidSlot | null;
  at: V3;
}

const ARM = 22 * (Math.PI / 180);
const armDir = (s: number): V3 => [Math.sin(ARM) * s, -Math.cos(ARM), 0];
const along = (a: V3, d: V3, l: number): V3 => [a[0] + d[0] * l, a[1] + d[1] * l, a[2] + d[2] * l];

function bones(): BoneDef[] {
  const out: BoneDef[] = [
    { slot: 'hips', name: 'Hips', parent: null, at: [0, 0.95, 0] },
    { slot: 'spine', name: 'Spine', parent: 'hips', at: [0, 1.07, 0] },
    { slot: 'chest', name: 'Chest', parent: 'spine', at: [0, 1.22, 0] },
    { slot: 'neck', name: 'Neck', parent: 'chest', at: [0, 1.46, 0] },
    { slot: 'head', name: 'Head', parent: 'neck', at: [0, 1.54, 0] },
  ];
  for (const [side, s] of [['left', 1], ['right', -1]] as const) {
    const cap = side === 'left' ? 'Left' : 'Right';
    const d = armDir(s);
    const shoulder: V3 = [0.19 * s, 1.4, 0];
    const elbow = along(shoulder, d, 0.29);
    const wrist = along(elbow, d, 0.26);
    out.push(
      { slot: `${side}UpperArm`, name: `${cap}UpperArm`, parent: 'chest', at: shoulder },
      { slot: `${side}LowerArm`, name: `${cap}LowerArm`, parent: `${side}UpperArm`, at: elbow },
      { slot: `${side}Hand`, name: `${cap}Hand`, parent: `${side}LowerArm`, at: wrist },
      { slot: `${side}UpperLeg`, name: `${cap}UpperLeg`, parent: 'hips', at: [0.085 * s, 0.92, 0] },
      { slot: `${side}LowerLeg`, name: `${cap}LowerLeg`, parent: `${side}UpperLeg`, at: [0.085 * s, 0.5, 0] },
      { slot: `${side}Foot`, name: `${cap}Foot`, parent: `${side}LowerLeg`, at: [0.085 * s, 0.09, 0] },
      { slot: `${side}Toes`, name: `${cap}Toes`, parent: `${side}Foot`, at: [0.085 * s, 0.04, 0.12] },
    );
  }
  return out;
}

interface Segment {
  a: V3;
  b: V3;
  rA: number;
  rB: number;
  /** Depth of the cross section relative to its width. */
  depth: number;
  bone: HumanoidSlot;
  /** Bones the two ends blend into (a bend needs both sides to share the skin). */
  before: HumanoidSlot | null;
  after: HumanoidSlot | null;
}

function segments(b: Map<HumanoidSlot, V3>): Segment[] {
  const at = (s: HumanoidSlot) => b.get(s)!;
  const segs: Segment[] = [
    { a: [0, 0.93, 0], b: [0, 1.05, 0], rA: 0.12, rB: 0.125, depth: 0.78, bone: 'hips', before: null, after: 'spine' },
    { a: [0, 1.05, 0], b: [0, 1.22, 0], rA: 0.125, rB: 0.13, depth: 0.74, bone: 'spine', before: 'hips', after: 'chest' },
    { a: [0, 1.22, 0], b: [0, 1.4, 0], rA: 0.14, rB: 0.15, depth: 0.7, bone: 'chest', before: 'spine', after: 'neck' },
    { a: [0, 1.4, 0], b: [0, 1.53, 0], rA: 0.048, rB: 0.042, depth: 1, bone: 'neck', before: 'chest', after: 'head' },
    { a: [0, 1.6, 0], b: [0, 1.69, 0], rA: 0.092, rB: 0.092, depth: 1.08, bone: 'head', before: 'neck', after: null },
  ];
  for (const side of ['left', 'right'] as const) {
    const sh = at(`${side}UpperArm`), el = at(`${side}LowerArm`), wr = at(`${side}Hand`);
    const tip = along(wr, norm3(sub3(wr, el)), 0.085);
    const hip = at(`${side}UpperLeg`), kn = at(`${side}LowerLeg`), an = at(`${side}Foot`), toe = at(`${side}Toes`);
    segs.push(
      { a: sh, b: el, rA: 0.052, rB: 0.042, depth: 1, bone: `${side}UpperArm`, before: 'chest', after: `${side}LowerArm` },
      { a: el, b: wr, rA: 0.042, rB: 0.032, depth: 1, bone: `${side}LowerArm`, before: `${side}UpperArm`, after: `${side}Hand` },
      { a: wr, b: tip, rA: 0.034, rB: 0.024, depth: 0.5, bone: `${side}Hand`, before: `${side}LowerArm`, after: null },
      { a: hip, b: kn, rA: 0.078, rB: 0.056, depth: 1, bone: `${side}UpperLeg`, before: 'hips', after: `${side}LowerLeg` },
      { a: kn, b: an, rA: 0.054, rB: 0.04, depth: 1, bone: `${side}LowerLeg`, before: `${side}UpperLeg`, after: `${side}Foot` },
      { a: [an[0], 0.07, -0.025], b: [toe[0], 0.04, 0.14], rA: 0.046, rB: 0.034, depth: 0.85, bone: `${side}Foot`, before: `${side}LowerLeg`, after: null },
    );
  }
  return segs;
}

const sub3 = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const norm3 = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const cross3 = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const smooth = (e0: number, e1: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

// The head: a capsule from y 1.6 to 1.69, 0.092 wide, 1.08 deep (see `segments`). The face sits on its front, facing +z.
const HEAD_BOTTOM = 1.6, HEAD_TOP = 1.69, HEAD_R = 0.092, HEAD_DEPTH = 1.08;
/** Depth (z) of the front of the head at a point of the face, plus a little so the face is never inside the head. */
function headFront(x: number, y: number): number {
  const t = y < HEAD_BOTTOM ? HEAD_BOTTOM - y : y > HEAD_TOP ? y - HEAD_TOP : 0;
  const rad = Math.sqrt(Math.max(0, HEAD_R * HEAD_R - t * t));
  return HEAD_DEPTH * Math.sqrt(Math.max(0, rad * rad - x * x)) + 0.004;
}
const EYE = { x: 0.037, y: 1.662, rx: 0.021, ry: 0.029 };
const MOUTH = { x: 0, y: 1.572, rx: 0.03, ry: 0.0045 };

const SIDES = 16;
const CAP_RINGS = 5;
const MID_RINGS = 3;

export interface Mannequin {
  model: ParsedModel;
  map: HumanoidMap;
}

let cached: Mannequin | null = null;

/** The mannequin (built once, shared; its arrays are never changed: posing writes into copies). */
export function mannequin(): Mannequin {
  if (cached) return cached;
  const defs = bones();
  const index = new Map<HumanoidSlot, number>();
  defs.forEach((d, i) => index.set(d.slot, i));
  const worldAt = new Map<HumanoidSlot, V3>(defs.map((d) => [d.slot, d.at]));
  const nodes: RigNode[] = defs.map((d) => {
    const pa = d.parent ? worldAt.get(d.parent)! : ([0, 0, 0] as V3);
    return { name: d.name, parent: d.parent ? index.get(d.parent)! : -1, t: [d.at[0] - pa[0], d.at[1] - pa[1], d.at[2] - pa[2]], r: [0, 0, 0, 1], s: [1, 1, 1] };
  });
  const rig: ModelRig = { nodes, order: defs.map((_, i) => i) };
  const map: HumanoidMap = {};
  defs.forEach((d, i) => (map[d.slot] = i));

  const P: number[] = [];
  const N: number[] = [];
  const J: number[] = [];
  const W: number[] = [];
  const I: number[] = [];
  for (const seg of segments(worldAt)) {
    const len = Math.hypot(...sub3(seg.b, seg.a));
    const d = norm3(sub3(seg.b, seg.a));
    const h: V3 = Math.abs(d[0]) < 0.9 ? [1, 0, 0] : [0, 0, 1];
    const u = norm3(sub3(h, [d[0] * (h[0] * d[0] + h[1] * d[1] + h[2] * d[2]), d[1] * (h[0] * d[0] + h[1] * d[1] + h[2] * d[2]), d[2] * (h[0] * d[0] + h[1] * d[1] + h[2] * d[2])]));
    const v = cross3(d, u);
    // profile: (distance along the segment, radius), start cap, middle, end cap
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
    // the two ends of the profile are the poles; keep the first and last as true points
    const base = P.length / 3;
    const boneIdx = index.get(seg.bone)!;
    const bi = seg.before ? index.get(seg.before)! : -1;
    const ai = seg.after ? index.get(seg.after)! : -1;
    for (let r = 0; r < prof.length; r++) {
      const [t, rad] = prof[r];
      const p0 = prof[Math.max(0, r - 1)], p1 = prof[Math.min(prof.length - 1, r + 1)];
      const dA = p1[0] - p0[0], dR = p1[1] - p0[1];
      const sl = Math.hypot(dA, dR) || 1;
      const nA = -dR / sl, nR = dA / sl; // normal in the (axis, radius) plane
      // weights: the end of the segment is shared 50/50 with the neighbouring bone, blending in over a quarter of the length
      const wBefore = bi >= 0 ? 0.5 * (1 - smooth(0, len * 0.3, t)) : 0;
      const wAfter = ai >= 0 ? 0.5 * smooth(len * 0.7, len, t) : 0;
      for (let s = 0; s < SIDES; s++) {
        const th = (s / SIDES) * Math.PI * 2;
        const c = Math.cos(th), sn = Math.sin(th);
        // ellipse: x radius = rad, depth radius = rad * depth
        const ox = c * rad, oy = sn * rad * seg.depth;
        P.push(seg.a[0] + d[0] * t + u[0] * ox + v[0] * oy, seg.a[1] + d[1] * t + u[1] * ox + v[1] * oy, seg.a[2] + d[2] * t + u[2] * ox + v[2] * oy);
        const nr: [number, number] = [c * seg.depth, sn]; // ellipse normal direction (b cos, a sin)
        const nl = Math.hypot(nr[0], nr[1]) || 1;
        const rx = (nr[0] / nl) * nR, ry = (nr[1] / nl) * nR;
        const nv: V3 = norm3([d[0] * nA + u[0] * rx + v[0] * ry, d[1] * nA + u[1] * rx + v[1] * ry, d[2] * nA + u[2] * rx + v[2] * ry]);
        N.push(nv[0], nv[1], nv[2]);
        J.push(boneIdx, Math.max(bi, 0), Math.max(ai, 0), 0);
        W.push(1 - wBefore - wAfter, wBefore, wAfter, 0);
      }
    }
    for (let r = 0; r + 1 < prof.length; r++) {
      for (let s = 0; s < SIDES; s++) {
        const a = base + r * SIDES + s, b = base + r * SIDES + ((s + 1) % SIDES), c = base + (r + 1) * SIDES + s, e = base + (r + 1) * SIDES + ((s + 1) % SIDES);
        I.push(a, b, c, b, e, c);
      }
    }
  }
  // --- the face: three dark ovals lying on the front of the head, each with a bit of its own shape change ---
  const bodyIndices = I.length;
  const headBone = index.get('head')!;
  const faceVerts: { x: number; y: number; part: 'eyeL' | 'eyeR' | 'mouth'; cx: number; cy: number; v: number }[] = [];
  const patch = (cx: number, cy: number, rx: number, ry: number, part: 'eyeL' | 'eyeR' | 'mouth', rings: number, sides: number) => {
    const base = P.length / 3;
    const put = (x: number, y: number) => {
      const z = headFront(x, y);
      P.push(x, y, z);
      const n = norm3([x / (HEAD_R * HEAD_R), (y - 1.645) / (0.137 * 0.137), z / (HEAD_R * HEAD_DEPTH * HEAD_R * HEAD_DEPTH)]);
      N.push(n[0], n[1], n[2]);
      J.push(headBone, 0, 0, 0);
      W.push(1, 0, 0, 0);
      faceVerts.push({ x, y, part, cx, cy, v: P.length / 3 - 1 });
    };
    put(cx, cy);
    for (let r = 1; r <= rings; r++) {
      for (let k = 0; k < sides; k++) {
        const th = (k / sides) * Math.PI * 2;
        put(cx + Math.cos(th) * rx * (r / rings), cy + Math.sin(th) * ry * (r / rings));
      }
    }
    for (let k = 0; k < sides; k++) I.push(base, base + 1 + k, base + 1 + ((k + 1) % sides));
    for (let r = 1; r < rings; r++) {
      for (let k = 0; k < sides; k++) {
        const a = base + 1 + (r - 1) * sides + k, b = base + 1 + (r - 1) * sides + ((k + 1) % sides), c = a + sides, e = b + sides;
        I.push(a, c, b, b, c, e);
      }
    }
  };
  patch(EYE.x, EYE.y, EYE.rx, EYE.ry, 'eyeL', 2, 12);
  patch(-EYE.x, EYE.y, EYE.rx, EYE.ry, 'eyeR', 2, 12);
  patch(MOUTH.x, MOUTH.y, MOUTH.rx, MOUTH.ry, 'mouth', 4, 16);
  const faceShape = (name: string, part: string, move: (x: number, y: number, cx: number, cy: number) => [number, number]): ModelMorphShape => {
    const vs = faceVerts.filter((f) => f.part === part);
    const dPos = new Float32Array(vs.length * 3);
    vs.forEach((f, i) => {
      const [nx, ny] = move(f.x, f.y, f.cx, f.cy);
      dPos.set([nx - f.x, ny - f.y, headFront(nx, ny) - headFront(f.x, f.y)], i * 3);
    });
    return { name, mesh: 0, index: 0, verts: Uint32Array.from(vs.map((f) => f.v)), dPos, dNrm: null, defaultWeight: 0 };
  };
  const smile = (name: string, part: 'mouth', side: number) => {
    const sh = faceShape(name, part, (x, y) => {
      const k = x * side > 0 ? Math.min(1, Math.abs(x) / MOUTH.rx) : 0;
      return [x + side * 0.006 * k, y + 0.013 * k * k];
    });
    return sh;
  };
  const closeEye = (name: string, part: 'eyeL' | 'eyeR') => faceShape(name, part, (x, y, _cx, cy) => [x, cy + (y - cy) * 0.1]);
  const shapes: ModelMorphShape[] = [
    closeEye('eyeBlinkLeft', 'eyeL'),
    closeEye('eyeBlinkRight', 'eyeR'),
    faceShape('jawOpen', 'mouth', (x, y, _cx, cy) => [x * 0.82, cy + (y - cy) * 6 - 0.018]),
    smile('mouthSmileLeft', 'mouth', 1),
    smile('mouthSmileRight', 'mouth', -1),
  ].map((sh, i) => ({ ...sh, index: i }));
  const count = P.length / 3;
  const raw = Float32Array.from(P);
  const rawN = Float32Array.from(N);
  const positions = new Float32Array(count * 3);
  const normals = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    positions.set([raw[i * 3], raw[i * 3 + 1], -raw[i * 3 + 2]], i * 3);
    normals.set([rawN[i * 3], rawN[i * 3 + 1], -rawN[i * 3 + 2]], i * 3);
  }
  const indices = Uint32Array.from(I);
  const ibm = new Float32Array(defs.length * 16);
  defs.forEach((d, i) => ibm.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -d.at[0], -d.at[1], -d.at[2], 1], i * 16));
  const model: ParsedModel = {
    positions,
    normals,
    uvs: new Float32Array(count * 2),
    colors: new Uint8Array(count * 4).fill(255),
    indices,
    groups: [
      { start: 0, count: bodyIndices, material: 0 },
      { start: bodyIndices, count: indices.length - bodyIndices, material: 1 },
    ],
    materials: [
      { baseColor: [0.74, 0.75, 0.78, 1], doubleSided: false, alphaMode: 'opaque', alphaCutoff: 0.5, texture: null },
      { baseColor: [0.09, 0.09, 0.11, 1], doubleSided: false, alphaMode: 'opaque', alphaCutoff: 0.5, texture: null },
    ],
    bounds: computeBounds(positions),
    vertexCount: count,
    triangleCount: indices.length / 3,
    hasUVs: false,
    hasColors: false,
    notes: [],
    rig,
    skin: {
      joints: defs.map((_, i) => i),
      inverseBind: ibm,
      jointIndices: Uint16Array.from(J),
      weights: Float32Array.from(W),
      skinned: new Uint8Array(count).fill(1),
      rawPositions: raw,
      rawNormals: rawN,
    },
    clips: [],
    morph: { shapes, expressions: [] },
  };
  cached = { model, map };
  return cached;
}

/** The radius of every limb piece the mannequin is built with (average of its two ends, a flat piece counted at its mean depth), so a solid made from it matches the picture. */
export function mannequinRadii(): Partial<Record<HumanoidSlot, number>> {
  const at = new Map<HumanoidSlot, V3>(bones().map((d) => [d.slot, d.at]));
  const out: Partial<Record<HumanoidSlot, number>> = {};
  for (const s of segments(at)) out[s.bone] = ((s.rA + s.rB) / 2) * ((1 + s.depth) / 2);
  return out;
}
