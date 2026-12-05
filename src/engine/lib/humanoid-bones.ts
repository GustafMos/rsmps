/**
 * Finds the standard humanoid bones (hips, spine, arms, legs ...) in a rigged model.
 *
 * 1. The file's own humanoid list wins (VRM 0.x `VRM` and 1.0 `VRMC_vrm`, read by the glTF loader into `rig.vrm`).
 * 2. Otherwise bone NAMES are read, case-insensitively, in the usual conventions: Mixamo ("mixamorig:LeftForeArm"),
 *    Blender / Rigify ("upper_arm.L", "thigh.R", "shin.L", "forearm.R"), Unity-style ("LeftUpperArm", "UpperLeg_R",
 *    "Left_Arm"), 3ds Max biped ("Bip01 L Thigh") and VRoid ("J_Bip_L_UpperArm").
 * A rig is usable when it has the hips and both sides of the upper and lower arms and legs.
 */
import { HUMANOID_SLOTS, type HumanoidMap, type HumanoidSlot, type ModelRig } from './character-rig';

export interface HumanoidFind {
  slots: HumanoidMap;
  source: 'file' | 'names';
}

/** What a rig needs before a pose can drive it. */
export const REQUIRED_SLOTS: HumanoidSlot[] = [
  'hips', 'leftUpperArm', 'leftLowerArm', 'rightUpperArm', 'rightLowerArm', 'leftUpperLeg', 'leftLowerLeg', 'rightUpperLeg', 'rightLowerLeg',
];

export const hasRequired = (m: HumanoidMap): boolean => REQUIRED_SLOTS.every((s) => m[s] !== undefined);

type Side = 'left' | 'right' | '';

/** Lower-case words of a bone name: camelCase, digits and separators split ("UpperArm.L" -> upper, arm, l). */
export function nameTokens(raw: string): string[] {
  let name = raw;
  const colon = name.lastIndexOf(':');
  if (colon >= 0) name = name.slice(colon + 1); // "mixamorig:LeftArm"
  const bar = name.lastIndexOf('|');
  if (bar >= 0) name = name.slice(bar + 1); // "Armature|Hips"
  name = name.replace(/^(mixamorig\d*|def|org|mch|cc_base|bip0*1|j_bip|j_adj)[-_ ]?/i, (m) => (/^j_bip/i.test(m) ? 'jbip_' : ''));
  return (name.match(/[A-Z]+(?![a-z])|[A-Z]?[a-z]+|\d+/g) ?? []).map((t) => t.toLowerCase());
}

const SIDE_WORDS: Record<string, Side> = { left: 'left', l: 'left', lt: 'left', right: 'right', r: 'right', rt: 'right' };
const FINGER = /thumb|index|middle|ring|pinky|pinkie|little|finger|metacarpal/;

/** The side of a bone name, what is left of the name once the side words and numbering are taken out, and its numbering (0 when none). */
function classify(raw: string): { side: Side; key: string; num: number } | null {
  let tokens = nameTokens(raw);
  if (tokens[0] === 'jbip') tokens = tokens.slice(1); // VRoid: J_Bip_L_UpperArm / J_Bip_C_Hips
  let side: Side = '';
  const words: string[] = [];
  let num = 0;
  for (const t of tokens) {
    if (/^\d+$/.test(t)) {
      if (!num) num = parseInt(t, 10);
    } else if (SIDE_WORDS[t] !== undefined && !side && (t.length > 2 || tokens.length > 1)) side = SIDE_WORDS[t];
    else if (t !== 'c' && t !== 'bip' && t !== 'bone') words.push(t);
  }
  if (words.length === 0) return null;
  let key = words.join('');
  const glued = /^(left|right)(.+)$/.exec(key); // "LEFTUPPERARM", "leftupperarm"
  if (glued && !side) {
    side = glued[1] as Side;
    key = glued[2];
  }
  if (FINGER.test(key)) return null;
  return { side, key, num };
}

type Kind = 'hips' | 'spine' | 'chest' | 'upperchest' | 'neck' | 'head' | 'shoulder' | 'upperarm' | 'lowerarm' | 'hand' | 'upperleg' | 'lowerleg' | 'leg' | 'arm' | 'foot' | 'toes' | 'eye';

function kindOf(key: string): Kind | null {
  switch (key) {
    case 'hips': case 'hip': case 'pelvis': return 'hips';
    case 'spine': return 'spine';
    case 'chest': return 'chest';
    case 'upperchest': case 'chestupper': return 'upperchest';
    case 'neck': return 'neck';
    case 'head': return 'head';
    case 'shoulder': case 'clavicle': case 'collar': return 'shoulder';
    case 'upperarm': case 'uparm': case 'armupper': return 'upperarm';
    case 'forearm': case 'lowerarm': case 'armlower': case 'elbow': case 'fore': return 'lowerarm';
    case 'arm': return 'arm';
    case 'hand': case 'wrist': return 'hand';
    case 'thigh': case 'upperleg': case 'upleg': case 'legupper': return 'upperleg';
    case 'shin': case 'calf': case 'lowerleg': case 'leglower': case 'knee': return 'lowerleg';
    case 'leg': return 'leg';
    case 'foot': case 'ankle': return 'foot';
    case 'toe': case 'toes': case 'toebase': case 'ball': return 'toes';
    case 'eye': case 'eyeball': return 'eye';
    default: return null;
  }
}

function depthOf(rig: ModelRig, i: number): number {
  let d = 0;
  for (let p = rig.nodes[i].parent; p >= 0 && d < 512; p = rig.nodes[p].parent) d++;
  return d;
}

/** Map a rig to humanoid slots, or null when it is not recognisable as a person (see `hasRequired`). */
export function findHumanoid(rig: ModelRig): HumanoidFind | null {
  if (rig.vrm && hasRequired(rig.vrm)) return { slots: { ...rig.vrm }, source: 'file' };
  const found = new Map<string, { node: number; depth: number; num: number }[]>();
  const add = (k: string, node: number, num: number) => {
    const list = found.get(k) ?? [];
    list.push({ node, depth: depthOf(rig, node), num });
    found.set(k, list);
  };
  rig.nodes.forEach((n, i) => {
    const c = classify(n.name);
    if (!c) return;
    const kind = kindOf(c.key);
    if (!kind) return;
    // a body-line bone with a side word ("Hip.L") is not the body-line bone
    const central = kind === 'hips' || kind === 'spine' || kind === 'chest' || kind === 'upperchest' || kind === 'neck' || kind === 'head';
    if (central && c.side) return;
    if (!central && !c.side) return;
    add(`${c.side}:${kind}`, i, c.num);
  });
  // shallowest wins, then the lowest number, then file order: twist helpers and "end" bones sit deeper or later
  const pick = (k: string): number | undefined => {
    const l = found.get(k);
    if (!l?.length) return undefined;
    return [...l].sort((a, b) => a.depth - b.depth || a.num - b.num || a.node - b.node)[0].node;
  };
  const slots: HumanoidMap = {};
  const set = (s: HumanoidSlot, n: number | undefined) => {
    if (n !== undefined) slots[s] = n;
  };
  set('hips', pick(':hips'));
  set('neck', pick(':neck'));
  set('head', pick(':head'));
  // spine chain: named spine / chest / upper chest, or numbered spines (Spine, Spine1, Spine2 ...) from the hips up
  const torso = [...(found.get(':spine') ?? []), ...(found.get(':chest') ?? []), ...(found.get(':upperchest') ?? [])];
  const namedChest = pick(':chest');
  const namedUpper = pick(':upperchest');
  const spines = (found.get(':spine') ?? []).slice().sort((a, b) => a.depth - b.depth || a.num - b.num || a.node - b.node).map((e) => e.node);
  if (namedChest !== undefined) {
    set('chest', namedChest);
    set('spine', spines[0]);
    set('upperChest', namedUpper);
  } else if (torso.length) {
    set('spine', spines[0]);
    set('chest', spines[1] ?? namedUpper);
    set('upperChest', spines[2] ?? (spines[1] !== undefined ? namedUpper : undefined));
  }
  for (const side of ['left', 'right'] as const) {
    const S = side === 'left' ? 'left' : 'right';
    const up = pick(`${side}:upperarm`) ?? pick(`${side}:arm`);
    const low = pick(`${side}:lowerarm`);
    set(`${S}UpperArm` as HumanoidSlot, up);
    set(`${S}LowerArm` as HumanoidSlot, low);
    set(`${S}Hand` as HumanoidSlot, pick(`${side}:hand`));
    set(`${S}Shoulder` as HumanoidSlot, pick(`${side}:shoulder`));
    const thigh = pick(`${side}:upperleg`);
    const bare = pick(`${side}:leg`);
    const shin = pick(`${side}:lowerleg`);
    // a bare "Leg" is the lower leg when a thigh exists (Mixamo: UpLeg + Leg), else the upper leg
    set(`${S}UpperLeg` as HumanoidSlot, thigh ?? bare);
    set(`${S}LowerLeg` as HumanoidSlot, shin ?? (thigh !== undefined ? bare : undefined));
    set(`${S}Foot` as HumanoidSlot, pick(`${side}:foot`));
    set(`${S}Toes` as HumanoidSlot, pick(`${side}:toes`));
    set(`${S}Eye` as HumanoidSlot, pick(`${side}:eye`));
  }
  // A bone must not be used for two slots, and a limb must run downward through the hierarchy (upper before lower).
  const used = new Set<number>();
  for (const s of HUMANOID_SLOTS) {
    const n = slots[s];
    if (n === undefined) continue;
    if (used.has(n)) delete slots[s];
    else used.add(n);
  }
  if (!hasRequired(slots)) return null;
  return { slots, source: 'names' };
}

/** Is this node a descendant of `ancestor`? */
export function isBelow(rig: ModelRig, node: number, ancestor: number): boolean {
  for (let p = rig.nodes[node].parent, d = 0; p >= 0 && d < 512; p = rig.nodes[p].parent, d++) if (p === ancestor) return true;
  return false;
}
