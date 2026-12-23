/**
 * Bones, skins and animation clips of a rigged model (glTF skins). Pure data; the maths lives in character-skin.ts.
 * Coordinates are glTF's own (right-handed, +y up, a front-facing character looks toward +z): z is mirrored only
 * when skinned vertices are written out in engine space.
 */

/** The standard humanoid bone slots. The names are the VRM humanoid names, so a VRM file's own list maps one to one. */
export const HUMANOID_SLOTS = [
  'hips', 'spine', 'chest', 'upperChest', 'neck', 'head',
  'leftShoulder', 'leftUpperArm', 'leftLowerArm', 'leftHand',
  'rightShoulder', 'rightUpperArm', 'rightLowerArm', 'rightHand',
  'leftUpperLeg', 'leftLowerLeg', 'leftFoot', 'leftToes',
  'rightUpperLeg', 'rightLowerLeg', 'rightFoot', 'rightToes',
  'leftEye', 'rightEye',
] as const;
export type HumanoidSlot = (typeof HUMANOID_SLOTS)[number];
/** Slot -> index of the node (bone) in `ModelRig.nodes`. */
export type HumanoidMap = Partial<Record<HumanoidSlot, number>>;

export interface RigNode {
  name: string;
  /** Index of the parent node, -1 for a root. */
  parent: number;
  /** Rest pose (local). */
  t: [number, number, number];
  r: [number, number, number, number];
  s: [number, number, number];
}

export interface ModelRig {
  /** Every node of the file, same indices as glTF `nodes`. */
  nodes: RigNode[];
  /** Node indices with parents before children. */
  order: number[];
  /** The file's own humanoid list (VRM 0.x `VRM` or 1.0 `VRMC_vrm`), when it has one. */
  vrm?: HumanoidMap;
}

/** All the skins of a file as one: their joint lists (and inverse binds) one after another, in order of first use. */
export interface ModelSkin {
  /**
   * Node index of every joint, in the order the vertex joint numbers use. A bone shared by several skins appears once per skin.
   * A mesh without weights that hangs on a bone or an animated node adds its own node (identity inverse bind), so it follows rigidly.
   */
  joints: number[];
  /** 16 floats (column-major) per joint. */
  inverseBind: Float32Array;
  /** 4 joint numbers (index into `joints`) per vertex. */
  jointIndices: Uint16Array;
  /** 4 weights per vertex, summing to 1. */
  weights: Float32Array;
  /** 1 where the vertex follows the bones, 0 where it stays put (parts of the file that are not skinned). */
  skinned: Uint8Array;
  /** Unposed vertex data in glTF space (not mirrored). Only meaningful where `skinned` is 1. */
  rawPositions: Float32Array;
  rawNormals: Float32Array;
}

export interface ModelClipChannel {
  node: number;
  path: 'translation' | 'rotation' | 'scale' | 'weights';
  interpolation: 'LINEAR' | 'STEP';
  times: Float32Array;
  /** 3 (translation, scale) or 4 (rotation) numbers per key; for `weights` one number per entry of `shapes`. */
  values: Float32Array;
  /** `weights` only: the index into `ModelMorph.shapes` of every target of the mesh (-1 = a target the character cannot show). */
  shapes?: number[];
}

/**
 * One morph target (shape key) of a skinned mesh: only the vertices it moves are stored. Offsets are in glTF space, added to the
 * unposed vertex BEFORE skinning. Primitives of one mesh share their targets by number, so they are one shape here.
 */
export interface ModelMorphShape {
  /** The file's name for the target (mesh `extras.targetNames`), or "Target 3" when it has none. */
  name: string;
  mesh: number;
  /** Which target of the mesh. */
  index: number;
  /** Merged vertex numbers the shape moves. */
  verts: Uint32Array;
  /** 3 numbers per entry of `verts`. */
  dPos: Float32Array;
  /** 3 numbers per entry of `verts`, or null when the file has no normal offsets. */
  dNrm: Float32Array | null;
  /** The mesh's own default weight. */
  defaultWeight: number;
}

/** A VRM expression (preset such as `aa`, `blink`, `happy`, or a custom one): which shapes it turns on and how much. */
export interface ModelExpression {
  /** VRM 1.0 preset name (VRM 0.x names are converted: A -> aa, Joy -> happy ...) or the custom expression's own name. */
  name: string;
  binds: { shape: number; weight: number }[];
}

export interface ModelMorph {
  shapes: ModelMorphShape[];
  expressions: ModelExpression[];
}

export interface ModelClip {
  name: string;
  /** Seconds (the last key time). */
  duration: number;
  channels: ModelClipChannel[];
}
