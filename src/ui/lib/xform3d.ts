/**
 * Which nodes place an object in 3D, and what "neutral" means for each: used by the inspector's Reset buttons and by the on-picture
 * handles in the viewer (viewer/XformGizmo.tsx). Pure.
 */
import { PIVOT_KEYS, resolveCamera, STRETCH_KEYS, type XformP } from '../../engine/lib/gen-3d';
import { paramBundle, paramMotion } from '../../engine/define';
import type { AnyNodeDef, CameraValue } from '../../engine/types';

export type ResetKind = 'position' | 'rotation' | 'size' | 'all';

export interface Transform3d {
  /**
   * 'object' = the shared transform of the 3D family (3D Object, 3D Model, SDF 3D, Image to 3D, Gaussian Splat, Splat from Video, and
   * the SDF Scene's own SDF Shape / SDF Transform, which are placed inside the scene's space):
   * Move X/Y/Z, Rotate X/Y/Z, Object scale and the built-in or wired camera. Only these get the handles in the viewer.
   * 'pose' = a node with its own tilt / turn settings (Glass, Hypercube): Reset buttons only.
   */
  kind: 'object' | 'pose';
  /** Param values that put the object in the middle / truly unrotated / at its normal size. */
  position: Record<string, unknown>;
  rotation: Record<string, unknown>;
  size: Record<string, unknown>;
  /** The Pivot ("Turn around point") params, when the node has them: the values that put the pivot back in the middle. */
  pivot: Record<string, unknown> | null;
}

export const PIVOT_RESET = { pivotX: 0, pivotY: 0, pivotZ: 0 } as const;

const isNum = (def: AnyNodeDef, key: string): boolean => (def.params as Record<string, { type: string } | undefined>)[key]?.type === 'number';
const dflt = (def: AnyNodeDef, key: string): unknown => (def.params as Record<string, { default: unknown } | undefined>)[key]?.default;

export const OBJECT_KEYS = { pos: ['posX', 'posY', 'posZ'], rot: ['rotX', 'rotY', 'rotZ'], scale: 'objectScale', stretch: STRETCH_KEYS } as const;

/** Can this node be scaled along one axis (Scale X / Y / Z)? */
export const hasStretch = (def: AnyNodeDef | undefined | null): boolean => !!def && STRETCH_KEYS.every((k) => isNum(def, k));

/** The transform a node type offers, or null. The 3D family is recognised by its params, so a new member needs nothing here. */
export function transformOf(def: AnyNodeDef | undefined | null): Transform3d | null {
  let t = baseTransformOf(def);
  // "Reset size" also undoes Scale X / Y / Z, on the nodes that have it
  if (t && def && hasStretch(def)) t = { ...t, size: { ...t.size, stretchX: 1, stretchY: 1, stretchZ: 1 } };
  return t && def && PIVOT_KEYS.every((k) => isNum(def, k)) ? { ...t, pivot: { ...PIVOT_RESET } } : t;
}

function baseTransformOf(def: AnyNodeDef | undefined | null): Transform3d | null {
  if (!def) return null;
  // Image to Splats: no built-in camera of its own (it looks through its capture camera), so no Frame X / Y / size / fov
  if (def.id === 'image-to-splats' && [...OBJECT_KEYS.pos, ...OBJECT_KEYS.rot, OBJECT_KEYS.scale].every((k) => isNum(def, k))) {
    return { kind: 'object', position: { posX: 0, posY: 0, posZ: 0 }, rotation: { rotX: 0, rotY: 0, rotZ: 0 }, size: { objectScale: 1 }, pivot: null };
  }
  if ([...OBJECT_KEYS.pos, ...OBJECT_KEYS.rot, OBJECT_KEYS.scale, 'x', 'y', 'scale', 'fov'].every((k) => isNum(def, k)) && 'camera' in def.inputs) {
    return {
      kind: 'object',
      // Frame X / Y also slide the object about in the picture (built-in camera), so "centre" puts them back too
      position: { posX: 0, posY: 0, posZ: 0, x: 0.5, y: 0.5 },
      rotation: { rotX: 0, rotY: 0, rotZ: 0 },
      size: { objectScale: 1 },
      pivot: null,
    };
  }
  // the nodes of an SDF Scene that place something (SDF Shape, SDF Transform): same names, no camera of their own (the scene's camera is used)
  if ((def.id === 'sdf-shape' || def.id === 'sdf-transform' || def.id === 'model-part') && [...OBJECT_KEYS.pos, ...OBJECT_KEYS.rot, OBJECT_KEYS.scale].every((k) => isNum(def, k))) {
    return { kind: 'object', position: { posX: 0, posY: 0, posZ: 0 }, rotation: { rotX: 0, rotY: 0, rotZ: 0 }, size: { objectScale: 1 }, pivot: null };
  }
  if (def.id === 'glass' && isNum(def, 'tilt') && isNum(def, 'turn') && isNum(def, 'roll')) {
    return { kind: 'pose', position: { position: [0.5, 0.5] }, rotation: { tilt: 0, turn: 0, roll: 0 }, size: { size: dflt(def, 'size') }, pivot: null };
  }
  if (def.id === 'hypercube' && isNum(def, 'tilt') && isNum(def, 'turn')) {
    return { kind: 'pose', position: { center: [0, 0] }, rotation: { tilt: 0, turn: 0 }, size: { scale: dflt(def, 'scale') }, pivot: null };
  }
  return null;
}

/**
 * The param changes for one Reset button. Params driven by a wire are left out: the wire decides their value, and writing under it
 * would only surprise the user the day the wire is removed.
 */
export function resetPatch(t: Transform3d, kind: ResetKind, wired: ReadonlySet<string> = new Set()): Record<string, unknown> {
  const parts = kind === 'all' ? [t.position, t.rotation, t.size, ...(t.pivot ? [t.pivot] : [])] : [t[kind]];
  const out: Record<string, unknown> = {};
  for (const part of parts) for (const [k, v] of Object.entries(part)) if (!wired.has(k) && v !== undefined) out[k] = v;
  return out;
}

/** True when applying `patch` would change nothing (the button is then shown switched off). */
export function patchIsNoop(params: Record<string, unknown>, patch: Record<string, unknown>): boolean {
  return Object.entries(patch).every(([k, v]) => JSON.stringify(params[k]) === JSON.stringify(v));
}

/** The camera a member of the 3D family renders with: the wired one, else its simple built-in camera (same code as the nodes). */
export function cameraOf(params: Record<string, unknown>, wired: CameraValue | null, width: number, height: number): CameraValue {
  // Image to Splats looks through its capture camera (a virtual one in front of the picture) when nothing is wired
  if (!wired && typeof params.captureFov === 'number' && typeof params.captureDistance === 'number') {
    return { kind: 'camera', projection: 'perspective', fov: params.captureFov, orthoSize: 4, position: [0, 0, -params.captureDistance], target: [0, 0, 0], roll: 0, shift: [0, 0] };
  }
  return resolveCamera(params as unknown as XformP, wired, width, height);
}

/** Nominal radius of the family's objects in scene units before Object scale (primitives and fitted models fill about this). */
export const OBJECT_RADIUS = 0.95;

/** Params of a node that a wire decides: the wired ports, plus every param a wired bundle (vector) port drives. */
export function drivenParams(def: AnyNodeDef, ports: Iterable<string>): Set<string> {
  const out = new Set<string>();
  for (const p of ports) {
    out.add(p);
    const b = paramBundle(def, p);
    if (b) for (const m of b.members) out.add(m);
    const mo = paramMotion(def);
    if (mo && p === mo.port) for (const m of [...mo.pos, ...mo.rot]) out.add(m);
  }
  return out;
}
