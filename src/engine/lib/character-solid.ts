/**
 * The Solid of a character: a rounded stand-in of the body for 3D Boolean and the other solid nodes. One capsule per bone piece
 * (hips, spine, chest, neck, head, arms, hands, legs, feet) placed on the bones of the CURRENT pose and joined with a smooth union,
 * so it reads as one body and follows the picture. Radii come from the mannequin's own build, or, for a file, from the vertices that
 * follow each bone (worked out once per file, a pure function of the parsed model).
 */
import type { HumanoidMap, HumanoidSlot } from './character-rig';
import type { ParsedModel } from './gen-model';
import { newPose, worldMatrices } from './character-skin';
import { sdfCombine, sdfMove, sdfShape } from './sdf-scene';
import type { ModelBody, SdfNode, Vec3 } from '../types';

type V3 = [number, number, number];

/** The pieces: from a bone to the bone it leads to (null = the piece ends in a tip made from the bone before it). */
const PIECES: { slot: HumanoidSlot; to: HumanoidSlot[] | 'head' | 'hand' | 'foot' }[] = [
  { slot: 'hips', to: ['spine', 'chest'] },
  { slot: 'spine', to: ['chest', 'upperChest', 'neck'] },
  { slot: 'chest', to: ['upperChest', 'neck', 'head'] },
  { slot: 'upperChest', to: ['neck', 'head'] },
  { slot: 'neck', to: ['head'] },
  { slot: 'head', to: 'head' },
  ...(['left', 'right'] as const).flatMap((s) => [
    { slot: `${s}UpperArm` as HumanoidSlot, to: [`${s}LowerArm`] as HumanoidSlot[] },
    { slot: `${s}LowerArm` as HumanoidSlot, to: [`${s}Hand`] as HumanoidSlot[] },
    { slot: `${s}Hand` as HumanoidSlot, to: 'hand' as const },
    { slot: `${s}UpperLeg` as HumanoidSlot, to: [`${s}LowerLeg`] as HumanoidSlot[] },
    { slot: `${s}LowerLeg` as HumanoidSlot, to: [`${s}Foot`] as HumanoidSlot[] },
    { slot: `${s}Foot` as HumanoidSlot, to: 'foot' as const },
  ]),
];

export interface SolidRig {
  /** Radius of the capsule of every bone piece, in the model's own units. */
  radii: Partial<Record<HumanoidSlot, number>>;
  /** The head, along the neck-to-head direction: where its round part starts and ends (model units, from the head bone). */
  head: { lo: number; hi: number } | null;
}

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len = (a: V3) => Math.hypot(a[0], a[1], a[2]);
const norm = (a: V3): V3 => {
  const l = len(a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** Bone points (glTF space) of a pose: the translation column of each world matrix. */
const pointOf = (w: Float32Array, node: number): V3 => [w[node * 16 + 12], w[node * 16 + 13], w[node * 16 + 14]];

interface Piece {
  slot: HumanoidSlot;
  a: V3;
  b: V3;
}

/** The pieces of a pose, in glTF space. `hr` is the head radius (the head piece is a capsule along the neck direction). */
function piecesOf(map: HumanoidMap, w: Float32Array, rig: SolidRig | null): Piece[] {
  const pt = (s: HumanoidSlot): V3 | null => (map[s] === undefined ? null : pointOf(w, map[s]!));
  const out: Piece[] = [];
  for (const { slot, to } of PIECES) {
    const a = pt(slot);
    if (!a || (rig && rig.radii[slot] === undefined)) continue;
    if (to === 'head') {
      const neck = pt('neck') ?? pt('chest') ?? pt('hips');
      if (!neck || !rig?.head) continue;
      const up = norm(sub(a, neck));
      const r = rig.radii.head!;
      const lo = rig.head.lo + r, hi = Math.max(lo, rig.head.hi - r);
      out.push({ slot, a: [a[0] + up[0] * lo, a[1] + up[1] * lo, a[2] + up[2] * lo], b: [a[0] + up[0] * hi, a[1] + up[1] * hi, a[2] + up[2] * hi] });
      continue;
    }
    if (to === 'hand' || to === 'foot') {
      const prev = pt(slot.replace(/Hand$/, 'LowerArm').replace(/Foot$/, 'LowerLeg') as HumanoidSlot);
      const toes = to === 'foot' ? pt(slot.replace('Foot', 'Toes') as HumanoidSlot) : null;
      if (toes) {
        out.push({ slot, a, b: toes });
      } else if (prev) {
        const d = norm(sub(a, prev));
        // a hand goes on along the forearm; a foot points forward (+z of the character), flat to the ground
        const l = len(sub(a, prev)) * (to === 'hand' ? 0.33 : 0.5);
        const dir: V3 = to === 'hand' ? d : [0, 0, 1];
        out.push({ slot, a, b: [a[0] + dir[0] * l, a[1] + dir[1] * l, a[2] + dir[2] * l] });
      }
      continue;
    }
    const b = to.map(pt).find((x) => x !== null);
    if (b) out.push({ slot, a, b });
  }
  return out;
}

const cache = new WeakMap<ParsedModel, SolidRig | null>();

/**
 * Radii for the bone pieces of a model: `known` (the mannequin's own) when given, otherwise the median distance of the vertices that
 * follow each bone mostly to the piece. Null when the model has no skin or no recognised bones. Cached per parsed model.
 */
export function solidRigOf(model: ParsedModel, map: HumanoidMap, known?: Partial<Record<HumanoidSlot, number>>): SolidRig | null {
  if (cache.has(model)) return cache.get(model)!;
  const made = build(model, map, known);
  cache.set(model, made);
  return made;
}

function build(model: ParsedModel, map: HumanoidMap, known?: Partial<Record<HumanoidSlot, number>>): SolidRig | null {
  const { rig, skin } = model;
  if (!rig || !skin || map.hips === undefined) return null;
  const w = new Float32Array(rig.nodes.length * 16);
  worldMatrices(rig, newPose(rig), w);
  const radii: Partial<Record<HumanoidSlot, number>> = {};
  const rest: SolidRig = { radii, head: null };
  const pieces = piecesOf(map, w, null);
  if (known) {
    Object.assign(radii, known);
    rest.head = { lo: 0.06, hi: 0.15 };
    return pieces.length ? rest : null;
  }
  // which humanoid slot each joint belongs to
  const slotOfJoint = new Map<number, HumanoidSlot>();
  // a bone is listed once per skin that uses it
  for (const [slot, node] of Object.entries(map) as [HumanoidSlot, number][]) skin.joints.forEach((j, i) => j === node && slotOfJoint.set(i, slot));
  const near = new Map<HumanoidSlot, number[]>();
  const headPts: V3[] = [];
  const byPiece = new Map(pieces.map((p) => [p.slot, p]));
  const neck = map.neck !== undefined ? pointOf(w, map.neck) : map.chest !== undefined ? pointOf(w, map.chest) : pointOf(w, map.hips);
  for (let v = 0; v < model.vertexCount; v++) {
    if (!skin.skinned[v]) continue;
    let bj = 0, bw = 0;
    for (let k = 0; k < 4; k++) if (skin.weights[v * 4 + k] > bw) { bw = skin.weights[v * 4 + k]; bj = skin.jointIndices[v * 4 + k]; }
    if (bw < 0.5) continue;
    const slot = slotOfJoint.get(bj);
    if (!slot) continue;
    // where the vertex is beside the bones: unposed, or rest-posed when the two are in other units (z back to glTF)
    const from = model.restPositions ?? skin.rawPositions;
    const q: V3 = [from[v * 3], from[v * 3 + 1], model.restPositions ? -from[v * 3 + 2] : from[v * 3 + 2]];
    if (slot === 'head') { headPts.push(q); continue; }
    const p = byPiece.get(slot);
    if (!p) continue;
    const ab = sub(p.b, p.a), l2 = dot(ab, ab) || 1e-9;
    const t = Math.min(1, Math.max(0, dot(sub(q, p.a), ab) / l2));
    const c: V3 = [p.a[0] + ab[0] * t, p.a[1] + ab[1] * t, p.a[2] + ab[2] * t];
    (near.get(slot) ?? near.set(slot, []).get(slot)!).push(len(sub(q, c)));
  }
  for (const p of pieces) {
    const d = near.get(p.slot);
    const l = len(sub(p.b, p.a));
    if (d && d.length >= 4) {
      d.sort((x, y) => x - y);
      radii[p.slot] = Math.max(0.005, d[d.length >> 1]);
    } else if (p.slot !== 'head') radii[p.slot] = Math.max(0.005, 0.2 * l);
  }
  const hp = map.head !== undefined ? pointOf(w, map.head) : null;
  if (hp && headPts.length >= 4) {
    const up = norm(sub(hp, neck));
    const proj = headPts.map((q) => dot(sub(q, hp), up)).sort((a, b) => a - b);
    const lo = proj[Math.floor(proj.length * 0.03)], hi = proj[Math.floor(proj.length * 0.97)];
    rest.head = { lo, hi };
    radii.head = Math.max(0.01, 0.5 * (hi - lo));
  } else if (hp) {
    const l = len(sub(hp, neck));
    rest.head = { lo: 0, hi: 2.5 * l };
    radii.head = 1.2 * l;
  }
  return pieces.length ? rest : null;
}

/** An orientation (row-major 3x3, columns = x y z) that turns the local y axis into `d`. */
function turnY(d: V3): number[] {
  const h: V3 = Math.abs(d[0]) < 0.9 ? [1, 0, 0] : [0, 0, 1];
  const u = norm(sub(h, [d[0] * dot(h, d), d[1] * dot(h, d), d[2] * dot(h, d)]));
  const v = cross(u, d);
  return [u[0], d[0], v[0], u[1], d[1], v[1], u[2], d[2], v[2]];
}

export interface SolidPlace {
  /** Where the model's centre goes and how it is turned and scaled, exactly as the picture is drawn: world = pos + R * scale * (p - centre). */
  pos: Vec3;
  R: number[];
  scale: number;
  centre: V3;
}

/**
 * The shape tree of the posed character, or null when no bone piece is known. `world` holds the world matrices of the current pose
 * (character-skin `worldMatrices`); the model's z is mirrored on the way out, like the skinned vertices.
 */
export function characterSolid(id: string, map: HumanoidMap, world: Float32Array, rig: SolidRig, place: SolidPlace, color: Vec3): SdfNode | null {
  const flip = (p: V3): V3 => [p[0] - place.centre[0], p[1] - place.centre[1], -p[2] - place.centre[2]];
  const parts: SdfNode[] = [];
  const radii: number[] = [];
  for (const p of piecesOf(map, world, rig)) {
    const r = rig.radii[p.slot];
    if (!r) continue;
    const a = flip(p.a), b = flip(p.b);
    const d = sub(b, a);
    const half = len(d) / 2;
    const mid: V3 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
    radii.push(r);
    const shape = sdfShape(`${id}/${p.slot}`, 'capsule', { size: [r, half, 0], color });
    parts.push(sdfMove(`${id}/${p.slot}/move`, shape, { pos: mid, matrix: turnY(half > 1e-9 ? norm(d) : [0, 1, 0]) }));
  }
  if (!parts.length) return null;
  radii.sort((x, y) => x - y);
  const body = sdfCombine(`${id}/body`, 'union', parts, 0.6 * radii[radii.length >> 1]);
  return sdfMove(id, body, { pos: place.pos, scale: place.scale, matrix: place.R });
}

/**
 * The body of the posed character for nodes that dress or drape it (`ModelPart.body`), in SCENE units: the capsules of `characterSolid`
 * (the same pieces and radii), the neck, shoulders and hips, the way the chest faces and the character's height. `matrix` is the part's own
 * model -> scene matrix (column-major 4x4, uniform scale), so a point goes exactly where the drawn mesh goes: the skinned mesh is mirrored
 * in z (like `characterSolid`), then placed. Null when the bones for the neck, shoulders or hips are missing.
 */
export function characterBody(map: HumanoidMap, world: Float32Array, rig: SolidRig, matrix: readonly number[]): ModelBody | null {
  const m = matrix;
  const scale = Math.hypot(m[0], m[1], m[2]) || 1;
  const place = (p: V3): V3 => {
    const x = p[0], y = p[1], z = -p[2];
    return [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]];
  };
  const dir = (d: V3): V3 => norm([m[0] * d[0] + m[4] * d[1] - m[8] * d[2], m[1] * d[0] + m[5] * d[1] - m[9] * d[2], m[2] * d[0] + m[6] * d[1] - m[10] * d[2]]);
  const pt = (s: HumanoidSlot): V3 | null => (map[s] === undefined ? null : pointOf(world, map[s]!));
  const neck = pt('neck') ?? pt('upperChest') ?? pt('chest');
  const left = pt('leftUpperArm'), right = pt('rightUpperArm'), hips = pt('hips');
  if (!neck || !left || !right || !hips) return null;
  const pieces = piecesOf(map, world, rig);
  const capsules: ModelBody['capsules'] = [];
  const lengthOf = new Map<HumanoidSlot, number>();
  for (const p of pieces) {
    const r = rig.radii[p.slot];
    if (!r) continue;
    capsules.push({ a: place(p.a), b: place(p.b), radius: r * scale });
    lengthOf.set(p.slot, len(sub(p.b, p.a)));
  }
  if (!capsules.length) return null;
  const up = norm(sub(neck, hips));
  // the character faces +z in the file (left arm on +x): front = (left - right) x up
  const front = dir(cross(sub(left, right), up));
  const sum = (slots: HumanoidSlot[]) => slots.reduce((t, s) => t + (lengthOf.get(s) ?? 0), 0);
  const legHip = pt('leftUpperLeg') ?? pt('rightUpperLeg') ?? hips;
  const foot = (rig.radii.leftFoot ?? rig.radii.rightFoot ?? 0) * 1.5;
  const legs = sum(['leftUpperLeg', 'leftLowerLeg']) || sum(['rightUpperLeg', 'rightLowerLeg']);
  const height = (len(sub(neck, hips)) + len(sub(hips, legHip)) + legs + foot) * scale;
  return { capsules, neck: place(neck), leftShoulder: place(left), rightShoulder: place(right), hips: place(hips), front, height };
}
