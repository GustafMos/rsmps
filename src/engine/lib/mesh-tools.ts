/**
 * The table of 3D Modeler tools. PURE (no DOM, no GPU, runs in Node): every tool is one `MeshOp` in `MESH_OPS`, and both the
 * editor's buttons and (later) the text recipe call `run` from here, so no tool logic lives in the overlay.
 *
 * Every op returns a new mesh that passes validMesh, stays under MAX_FACES, has no unused points and no zero-area faces, and
 * keeps the face winding consistent (outward). When it cannot, it throws `MeshOpError` with a plain sentence.
 */
import {
  MAX_FACES,
  averageNormal,
  deleteSel,
  extrudeFaces,
  faceArea,
  insetFaces,
  selectedFaces,
  subdivideFaces,
  transformVerts,
  type EditMesh,
  type Sel,
} from './mesh-edit';

export interface MeshOpResult {
  mesh: EditMesh;
  /** What should be picked afterwards. */
  sel: Sel;
  note?: string;
}

export interface MeshOpArg {
  id: string;
  label: string;
  kind: 'number' | 'int' | 'choice' | 'bool';
  default: number | string | boolean;
  min?: number;
  max?: number;
  step?: number;
  choices?: { value: string; label: string }[];
  unit?: 'length' | 'ratio' | 'count' | 'degrees';
}

export type MeshOpArgs = Record<string, number | string | boolean>;

export interface MeshOp {
  /** Never changes; kebab-case; used by the recipe. */
  id: string;
  label: string;
  aka: string[];
  summary: string;
  needs: 'faces' | 'edges' | 'points' | 'any' | 'none';
  /** The first one is what a slider or a mouse drag sets. */
  args: MeshOpArg[];
  run(mesh: EditMesh, sel: Sel, args: MeshOpArgs): MeshOpResult;
}

export class MeshOpError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MeshOpError';
  }
}

export const fail = (message: string): never => {
  throw new MeshOpError(message);
};

/** What to say when nothing suitable is picked. */
export const NEEDS_TEXT: Record<MeshOp['needs'], string> = {
  faces: 'Pick a face first',
  edges: 'Pick an edge first',
  points: 'Pick a point first',
  any: 'Pick something on the shape first',
  none: '',
};

/** Is there something of the kind `needs` asks for in this selection? Faces also count when all their points or edges are picked; edges when both ends are. */
export function hasNeeded(mesh: EditMesh, sel: Sel, needs: MeshOp['needs']): boolean {
  if (needs === 'none') return true;
  if (!sel.ids.length) return false;
  if (needs === 'faces') return selectedFaces(mesh, sel).length > 0;
  if (needs === 'edges') return sel.mode !== 'point' || sel.ids.length > 1;
  return true;
}

/** Fill in defaults and keep every argument inside its limits, so a recipe cannot send nonsense. */
export function opArgs(args: MeshOpArg[], given: MeshOpArgs = {}): MeshOpArgs {
  const out: MeshOpArgs = {};
  for (const a of args) {
    const v = given[a.id] ?? a.default;
    if (a.kind === 'bool') out[a.id] = v === true || v === 'true';
    else if (a.kind === 'choice') out[a.id] = a.choices!.some((c) => c.value === v) ? (v as string) : (a.default as string);
    else {
      let n = Number(v);
      if (!Number.isFinite(n)) n = Number(a.default);
      if (a.kind === 'int') n = Math.round(n);
      out[a.id] = Math.min(a.max ?? Infinity, Math.max(a.min ?? -Infinity, n));
    }
  }
  return out;
}

export function defineOp(op: MeshOp): MeshOp {
  return {
    ...op,
    run(mesh, sel, args) {
      if (!hasNeeded(mesh, sel, op.needs)) fail(NEEDS_TEXT[op.needs]);
      const r = op.run(mesh, sel, opArgs(op.args, args));
      if (r.mesh.f.length > MAX_FACES) fail(`This would make ${r.mesh.f.length.toLocaleString('en-US')} faces; the limit is ${MAX_FACES.toLocaleString('en-US')}.`);
      return r;
    },
  };
}

const faceSel = (ids: number[]): Sel => ({ mode: 'face', ids });
const num = (a: MeshOpArgs, id: string) => a[id] as number;

// ---- the tools the Modeler already had ---------------------------------------------------------------------------------

const extrude = defineOp({
  id: 'extrude',
  label: 'Extrude',
  aka: ['pull out', 'push in', 'raise'],
  summary: 'Pull the picked faces out into a new part.',
  needs: 'faces',
  args: [{ id: 'amount', label: 'Pull out', kind: 'number', default: 0.25, min: -50, max: 50, step: 0.01, unit: 'length' }],
  run(mesh, sel, args) {
    const x = extrudeFaces(mesh, selectedFaces(mesh, sel));
    const n = averageNormal(x.mesh, x.faces);
    const d = num(args, 'amount');
    const out = transformVerts(x.mesh, x.verts, (p) => [p[0] + n[0] * d, p[1] + n[1] * d, p[2] + n[2] * d]);
    // a side wall with no width: the faces point different ways, so there is no single way to pull them
    if (d !== 0) for (let fi = mesh.f.length; fi < out.f.length; fi++) if (faceArea(out, fi) < 1e-9) fail('Those faces point different ways; pick faces that face the same way');
    return { mesh: out, sel: faceSel(x.faces) };
  },
});

const inset = defineOp({
  id: 'inset',
  label: 'Inset',
  aka: ['border', 'smaller face inside'],
  summary: 'Make a smaller face inside each picked face.',
  needs: 'faces',
  args: [{ id: 'amount', label: 'Inset', kind: 'number', default: 0.2, min: 0, max: 0.95, step: 0.01, unit: 'ratio' }],
  run(mesh, sel, args) {
    const r = insetFaces(mesh, selectedFaces(mesh, sel), num(args, 'amount'));
    return { mesh: r.mesh, sel: faceSel(r.faces) };
  },
});

const subdivide = defineOp({
  id: 'subdivide',
  label: 'Cut into 4',
  aka: ['subdivide', 'cut up', 'more faces'],
  summary: 'Cut each picked face into four smaller ones.',
  needs: 'faces',
  args: [],
  run(mesh, sel) {
    const r = subdivideFaces(mesh, selectedFaces(mesh, sel));
    return { mesh: r.mesh, sel: faceSel(r.faces) };
  },
});

const remove = defineOp({
  id: 'delete',
  label: 'Delete',
  aka: ['remove', 'erase', 'cut away'],
  summary: 'Remove what you picked.',
  needs: 'any',
  args: [],
  run(mesh, sel) {
    return { mesh: deleteSel(mesh, sel), sel: { mode: sel.mode, ids: [] } };
  },
});

export const MESH_OPS: MeshOp[] = [extrude, inset, subdivide, remove];

export const meshOp = (id: string): MeshOp | undefined => MESH_OPS.find((o) => o.id === id);
