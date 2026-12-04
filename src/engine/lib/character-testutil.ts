/** Tiny rigged glTF files for tests: a two-bone strip, and a humanoid skeleton from a list of bone names. */
import { toGlb } from './gen-model-testutil';

interface Chunk {
  data: Uint8Array;
  target?: number;
}

class Bin {
  chunks: Chunk[] = [];
  views: Record<string, unknown>[] = [];
  accessors: Record<string, unknown>[] = [];
  private offset = 0;
  add(data: ArrayBufferView, componentType: number, type: string, count: number, extra: Record<string, unknown> = {}, target?: number): number {
    const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    const padded = new Uint8Array((bytes.length + 3) & ~3);
    padded.set(bytes);
    this.views.push({ buffer: 0, byteOffset: this.offset, byteLength: bytes.length, ...(target ? { target } : {}) });
    this.chunks.push({ data: padded });
    this.offset += padded.length;
    this.accessors.push({ bufferView: this.views.length - 1, componentType, count, type, ...extra });
    return this.accessors.length - 1;
  }
  bytes(): Uint8Array {
    const out = new Uint8Array(this.offset);
    let at = 0;
    for (const c of this.chunks) {
      out.set(c.data, at);
      at += c.data.length;
    }
    return out;
  }
}

/**
 * A strip of three rings of two vertices standing along +y (y = 0, 1, 2): bone 0 at the origin, bone 1 one unit up. Vertices at
 * y = 0 follow bone 0, y = 2 follow bone 1, y = 1 is shared. Clip "Bend" (1 s) turns bone 1 a quarter turn about z (LINEAR),
 * clip "Hop" (2 s) moves bone 1 with STEP and CUBICSPLINE channels.
 */
export function skinnedStripGlb(opts: { vrm?: boolean } = {}): ArrayBuffer {
  const b = new Bin();
  const pos = new Float32Array([-0.1, 0, 0, 0.1, 0, 0, -0.1, 1, 0, 0.1, 1, 0, -0.1, 2, 0, 0.1, 2, 0]);
  const nrm = new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]);
  const joints = new Uint8Array([0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0].slice(0, 24));
  // vertex k: [j0, j1, 0, 0]
  const jn = new Uint8Array([0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0]);
  void joints;
  const wt = new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 0.5, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0]);
  const idx = new Uint16Array([0, 1, 3, 0, 3, 2, 2, 3, 5, 2, 5, 4]);
  const ibm = new Float32Array(32);
  ibm.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], 0);
  ibm.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, -1, 0, 1], 16);
  const accPos = b.add(pos, 5126, 'VEC3', 6, { min: [-0.1, 0, 0], max: [0.1, 2, 0] }, 34962);
  const accNrm = b.add(nrm, 5126, 'VEC3', 6, {}, 34962);
  const accJ = b.add(jn, 5121, 'VEC4', 6, {}, 34962);
  const accW = b.add(wt, 5126, 'VEC4', 6, {}, 34962);
  const accI = b.add(idx, 5123, 'SCALAR', 12, {}, 34963);
  const accIbm = b.add(ibm, 5126, 'MAT4', 2);
  // Bend: rotation of node 1 about z, 0 -> 90 degrees
  const s = Math.SQRT1_2;
  const tBend = b.add(new Float32Array([0, 1]), 5126, 'SCALAR', 2, { min: [0], max: [1] });
  const rBend = b.add(new Float32Array([0, 0, 0, 1, 0, 0, s, s]), 5126, 'VEC4', 2);
  // Hop: node 1 translation, STEP, then a cubic one on node 0 (in-tangent, value, out-tangent per key)
  const tHop = b.add(new Float32Array([0, 1, 2]), 5126, 'SCALAR', 3, { min: [0], max: [2] });
  const vHop = b.add(new Float32Array([0, 1, 0, 0, 2, 0, 0, 3, 0]), 5126, 'VEC3', 3);
  const tCub = b.add(new Float32Array([0, 2]), 5126, 'SCALAR', 2, { min: [0], max: [2] });
  const vCub = b.add(new Float32Array([0, 0, 0, 5, 0, 0, 0, 0, 0, 0, 0, 0, 9, 0, 0, 0, 0, 0]), 5126, 'VEC3', 6);
  const json: Record<string, unknown> = {
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0, 2] }],
    nodes: [
      { name: 'Hips', children: [1] },
      { name: 'Spine', translation: [0, 1, 0] },
      { name: 'Strip', mesh: 0, skin: 0 },
    ],
    meshes: [{ primitives: [{ attributes: { POSITION: accPos, NORMAL: accNrm, JOINTS_0: accJ, WEIGHTS_0: accW }, indices: accI }] }],
    skins: [{ joints: [0, 1], inverseBindMatrices: accIbm }],
    animations: [
      { name: 'Bend', samplers: [{ input: tBend, output: rBend }], channels: [{ sampler: 0, target: { node: 1, path: 'rotation' } }] },
      {
        name: 'Hop',
        samplers: [
          { input: tHop, output: vHop, interpolation: 'STEP' },
          { input: tCub, output: vCub, interpolation: 'CUBICSPLINE' },
        ],
        channels: [
          { sampler: 0, target: { node: 1, path: 'translation' } },
          { sampler: 1, target: { node: 0, path: 'translation' } },
        ],
      },
    ],
    accessors: b.accessors,
    bufferViews: b.views,
    buffers: [{ byteLength: b.bytes().length }],
    ...(opts.vrm ? { extensionsUsed: ['VRMC_vrm'], extensions: { VRMC_vrm: { specVersion: '1.0', humanoid: { humanBones: { hips: { node: 0 }, spine: { node: 1 } } } } } } : {}),
  };
  return toGlb(json, b.bytes());
}

/**
 * A rigged glTF person built from bone names (any naming convention): the same T-shaped skeleton, facing +z with the left side at
 * +x, one cube-ish triangle per bone so the file is valid and renders. `names` is indexed like HUMANOID bones below.
 */
export const HUMAN_BONES = ['hips', 'spine', 'chest', 'neck', 'head', 'lUpperArm', 'lLowerArm', 'lHand', 'rUpperArm', 'rLowerArm', 'rHand', 'lUpperLeg', 'lLowerLeg', 'lFoot', 'rUpperLeg', 'rLowerLeg', 'rFoot'] as const;
export type HumanBone = (typeof HUMAN_BONES)[number];

const REST: Record<HumanBone, { parent: HumanBone | null; at: [number, number, number] }> = {
  hips: { parent: null, at: [0, 1, 0] },
  spine: { parent: 'hips', at: [0, 1.15, 0] },
  chest: { parent: 'spine', at: [0, 1.3, 0] },
  neck: { parent: 'chest', at: [0, 1.5, 0] },
  head: { parent: 'neck', at: [0, 1.6, 0] },
  lUpperArm: { parent: 'chest', at: [0.2, 1.45, 0] },
  lLowerArm: { parent: 'lUpperArm', at: [0.5, 1.45, 0] },
  lHand: { parent: 'lLowerArm', at: [0.8, 1.45, 0] },
  rUpperArm: { parent: 'chest', at: [-0.2, 1.45, 0] },
  rLowerArm: { parent: 'rUpperArm', at: [-0.5, 1.45, 0] },
  rHand: { parent: 'rLowerArm', at: [-0.8, 1.45, 0] },
  lUpperLeg: { parent: 'hips', at: [0.1, 0.95, 0] },
  lLowerLeg: { parent: 'lUpperLeg', at: [0.1, 0.5, 0] },
  lFoot: { parent: 'lLowerLeg', at: [0.1, 0.08, 0] },
  rUpperLeg: { parent: 'hips', at: [-0.1, 0.95, 0] },
  rLowerLeg: { parent: 'rUpperLeg', at: [-0.1, 0.5, 0] },
  rFoot: { parent: 'rLowerLeg', at: [-0.1, 0.08, 0] },
};

/** A rigged person in a T pose; `names[bone]` is the node name of each bone. One triangle skinned to the hips so the file is a valid skinned mesh. */
export function humanGlb(names: Record<HumanBone, string>, extra: Record<string, unknown> = {}): ArrayBuffer {
  const b = new Bin();
  const index = new Map<HumanBone, number>(HUMAN_BONES.map((k, i) => [k, i]));
  const nodes: Record<string, unknown>[] = HUMAN_BONES.map((k) => {
    const r = REST[k];
    const pa = r.parent ? REST[r.parent].at : [0, 0, 0];
    return { name: names[k], translation: [r.at[0] - pa[0], r.at[1] - pa[1], r.at[2] - pa[2]], children: HUMAN_BONES.filter((c) => REST[c].parent === k).map((c) => index.get(c)) };
  });
  nodes.push({ name: 'Body', mesh: 0, skin: 0 });
  const pos = new Float32Array([-0.1, 1, 0, 0.1, 1, 0, 0, 1.2, 0]);
  const nrm = new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]);
  const jn = new Uint8Array([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  const wt = new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]);
  const ibm = new Float32Array(HUMAN_BONES.length * 16);
  HUMAN_BONES.forEach((k, i) => ibm.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -REST[k].at[0], -REST[k].at[1], -REST[k].at[2], 1], i * 16));
  const accPos = b.add(pos, 5126, 'VEC3', 3, { min: [-0.1, 1, 0], max: [0.1, 1.2, 0] }, 34962);
  const accNrm = b.add(nrm, 5126, 'VEC3', 3, {}, 34962);
  const accJ = b.add(jn, 5121, 'VEC4', 3, {}, 34962);
  const accW = b.add(wt, 5126, 'VEC4', 3, {}, 34962);
  const accI = b.add(new Uint16Array([0, 1, 2]), 5123, 'SCALAR', 3, {}, 34963);
  const accIbm = b.add(ibm, 5126, 'MAT4', HUMAN_BONES.length);
  const json: Record<string, unknown> = {
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0, nodes.length - 1] }],
    nodes,
    meshes: [{ primitives: [{ attributes: { POSITION: accPos, NORMAL: accNrm, JOINTS_0: accJ, WEIGHTS_0: accW }, indices: accI }] }],
    skins: [{ joints: HUMAN_BONES.map((_, i) => i), inverseBindMatrices: accIbm }],
    accessors: b.accessors,
    bufferViews: b.views,
    buffers: [{ byteLength: b.bytes().length }],
    ...extra,
  };
  return toGlb(json, b.bytes());
}

/** Bone names in a few conventions. */
export const NAME_SETS: Record<string, Record<HumanBone, string>> = {
  mixamo: {
    hips: 'mixamorig:Hips', spine: 'mixamorig:Spine', chest: 'mixamorig:Spine1', neck: 'mixamorig:Neck', head: 'mixamorig:Head',
    lUpperArm: 'mixamorig:LeftArm', lLowerArm: 'mixamorig:LeftForeArm', lHand: 'mixamorig:LeftHand',
    rUpperArm: 'mixamorig:RightArm', rLowerArm: 'mixamorig:RightForeArm', rHand: 'mixamorig:RightHand',
    lUpperLeg: 'mixamorig:LeftUpLeg', lLowerLeg: 'mixamorig:LeftLeg', lFoot: 'mixamorig:LeftFoot',
    rUpperLeg: 'mixamorig:RightUpLeg', rLowerLeg: 'mixamorig:RightLeg', rFoot: 'mixamorig:RightFoot',
  },
  blender: {
    hips: 'Hips', spine: 'Spine', chest: 'Chest', neck: 'Neck', head: 'Head',
    lUpperArm: 'UpperArm.L', lLowerArm: 'forearm.L', lHand: 'Hand.L',
    rUpperArm: 'UpperArm.R', rLowerArm: 'forearm.R', rHand: 'Hand.R',
    lUpperLeg: 'thigh.L', lLowerLeg: 'shin.L', lFoot: 'foot.L',
    rUpperLeg: 'thigh.R', rLowerLeg: 'shin.R', rFoot: 'foot.R',
  },
  unity: {
    hips: 'Pelvis', spine: 'Spine', chest: 'Chest', neck: 'Neck', head: 'Head',
    lUpperArm: 'upperarm_l', lLowerArm: 'lowerarm_l', lHand: 'hand_l',
    rUpperArm: 'upperarm_r', rLowerArm: 'lowerarm_r', rHand: 'hand_r',
    lUpperLeg: 'thigh_l', lLowerLeg: 'calf_l', lFoot: 'foot_l',
    rUpperLeg: 'thigh_r', rLowerLeg: 'calf_r', rFoot: 'foot_r',
  },
  camel: {
    hips: 'Hips', spine: 'Spine', chest: 'Chest', neck: 'Neck', head: 'Head',
    lUpperArm: 'LeftUpperArm', lLowerArm: 'LeftLowerArm', lHand: 'LeftHand',
    rUpperArm: 'RightUpperArm', rLowerArm: 'RightLowerArm', rHand: 'RightHand',
    lUpperLeg: 'LeftUpperLeg', lLowerLeg: 'LeftLowerLeg', lFoot: 'LeftFoot',
    rUpperLeg: 'RightUpperLeg', rLowerLeg: 'RightLowerLeg', rFoot: 'RightFoot',
  },
  vroid: {
    hips: 'J_Bip_C_Hips', spine: 'J_Bip_C_Spine', chest: 'J_Bip_C_Chest', neck: 'J_Bip_C_Neck', head: 'J_Bip_C_Head',
    lUpperArm: 'J_Bip_L_UpperArm', lLowerArm: 'J_Bip_L_LowerArm', lHand: 'J_Bip_L_Hand',
    rUpperArm: 'J_Bip_R_UpperArm', rLowerArm: 'J_Bip_R_LowerArm', rHand: 'J_Bip_R_Hand',
    lUpperLeg: 'J_Bip_L_UpperLeg', lLowerLeg: 'J_Bip_L_LowerLeg', lFoot: 'J_Bip_L_Foot',
    rUpperLeg: 'J_Bip_R_UpperLeg', rLowerLeg: 'J_Bip_R_LowerLeg', rFoot: 'J_Bip_R_Foot',
  },
  biped: {
    hips: 'Bip01 Pelvis', spine: 'Bip01 Spine', chest: 'Bip01 Spine1', neck: 'Bip01 Neck', head: 'Bip01 Head',
    lUpperArm: 'Bip01 L UpperArm', lLowerArm: 'Bip01 L Forearm', lHand: 'Bip01 L Hand',
    rUpperArm: 'Bip01 R UpperArm', rLowerArm: 'Bip01 R Forearm', rHand: 'Bip01 R Hand',
    lUpperLeg: 'Bip01 L Thigh', lLowerLeg: 'Bip01 L Calf', lFoot: 'Bip01 L Foot',
    rUpperLeg: 'Bip01 R Thigh', rLowerLeg: 'Bip01 R Calf', rFoot: 'Bip01 R Foot',
  },
  leftunderscore: {
    hips: 'hips', spine: 'spine', chest: 'chest', neck: 'neck', head: 'head',
    lUpperArm: 'Left_Arm', lLowerArm: 'Left_Forearm', lHand: 'Left_Hand',
    rUpperArm: 'Right_Arm', rLowerArm: 'Right_Forearm', rHand: 'Right_Hand',
    lUpperLeg: 'Left_Thigh', lLowerLeg: 'Left_Shin', lFoot: 'Left_Foot',
    rUpperLeg: 'Right_Thigh', rLowerLeg: 'Right_Shin', rFoot: 'Right_Foot',
  },
};

/**
 * The strip of `skinnedStripGlb` with two face shapes: target 0 "jawOpen" moves the top ring (vertices 4, 5) by +0.2 in x, target 1
 * "blendShape1.EyeBlink_Left" moves vertex 2 by +0.3 in z (the mesh's default weight for it is 0.5). Mesh node 2. Clip "Blink" (1 s)
 * animates both weights (0 -> 1 for target 1, target 0 stays 0). `vrm` adds VRM 1.0 or 0.x expressions: aa / A -> target 0, happy / Joy
 * -> target 1 (weight 0.5 in 1.0, 50 in 0.x).
 */
export function morphStripGlb(opts: { vrm?: '1' | '0'; extrasOn?: 'mesh' | 'primitive' } = {}): ArrayBuffer {
  const b = new Bin();
  const pos = new Float32Array([-0.1, 0, 0, 0.1, 0, 0, -0.1, 1, 0, 0.1, 1, 0, -0.1, 2, 0, 0.1, 2, 0]);
  const nrm = new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]);
  const jn = new Uint8Array([0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0]);
  const wt = new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 0.5, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0]);
  const idx = new Uint16Array([0, 1, 3, 0, 3, 2, 2, 3, 5, 2, 5, 4]);
  const ibm = new Float32Array(32);
  ibm.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], 0);
  ibm.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, -1, 0, 1], 16);
  const accPos = b.add(pos, 5126, 'VEC3', 6, { min: [-0.1, 0, 0], max: [0.1, 2, 0] }, 34962);
  const accNrm = b.add(nrm, 5126, 'VEC3', 6, {}, 34962);
  const accJ = b.add(jn, 5121, 'VEC4', 6, {}, 34962);
  const accW = b.add(wt, 5126, 'VEC4', 6, {}, 34962);
  const accI = b.add(idx, 5123, 'SCALAR', 12, {}, 34963);
  const accIbm = b.add(ibm, 5126, 'MAT4', 2);
  const t0 = b.add(new Float32Array([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0.2, 0, 0, 0.2, 0, 0]), 5126, 'VEC3', 6, { min: [0, 0, 0], max: [0.2, 0, 0] }, 34962);
  const t1 = b.add(new Float32Array([0, 0, 0, 0, 0, 0, 0, 0, 0.3, 0, 0, 0, 0, 0, 0, 0, 0, 0]), 5126, 'VEC3', 6, { min: [0, 0, 0], max: [0, 0, 0.3] }, 34962);
  const tBlink = b.add(new Float32Array([0, 1]), 5126, 'SCALAR', 2, { min: [0], max: [1] });
  const vBlink = b.add(new Float32Array([0, 0, 0, 1]), 5126, 'SCALAR', 4);
  const names = ['jawOpen', 'blendShape1.EyeBlink_Left'];
  const prim = { attributes: { POSITION: accPos, NORMAL: accNrm, JOINTS_0: accJ, WEIGHTS_0: accW }, indices: accI, targets: [{ POSITION: t0 }, { POSITION: t1 }] };
  const json: Record<string, unknown> = {
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0, 2] }],
    nodes: [
      { name: 'Hips', children: [1] },
      { name: 'Spine', translation: [0, 1, 0] },
      { name: 'Strip', mesh: 0, skin: 0 },
    ],
    meshes: [
      {
        primitives: [opts.extrasOn === 'primitive' ? { ...prim, extras: { targetNames: names } } : prim],
        weights: [0, 0.5],
        ...(opts.extrasOn === 'primitive' ? {} : { extras: { targetNames: names } }),
      },
    ],
    skins: [{ joints: [0, 1], inverseBindMatrices: accIbm }],
    animations: [{ name: 'Blink', samplers: [{ input: tBlink, output: vBlink }], channels: [{ sampler: 0, target: { node: 2, path: 'weights' } }] }],
    accessors: b.accessors,
    bufferViews: b.views,
    buffers: [{ byteLength: b.bytes().length }],
  };
  if (opts.vrm === '1') {
    json.extensionsUsed = ['VRMC_vrm'];
    json.extensions = {
      VRMC_vrm: {
        specVersion: '1.0',
        humanoid: { humanBones: { hips: { node: 0 }, spine: { node: 1 } } },
        expressions: { preset: { aa: { morphTargetBinds: [{ node: 2, index: 0, weight: 1 }] }, happy: { morphTargetBinds: [{ node: 2, index: 1, weight: 0.5 }] } }, custom: {} },
      },
    };
  } else if (opts.vrm === '0') {
    json.extensionsUsed = ['VRM'];
    json.extensions = {
      VRM: {
        humanoid: { humanBones: [{ bone: 'hips', node: 0 }, { bone: 'spine', node: 1 }] },
        blendShapeMaster: {
          blendShapeGroups: [
            { name: 'A', presetName: 'a', binds: [{ mesh: 0, index: 0, weight: 100 }] },
            { name: 'Joy', presetName: 'joy', binds: [{ mesh: 0, index: 1, weight: 50 }] },
          ],
        },
      },
    };
  }
  return toGlb(json, b.bytes());
}
