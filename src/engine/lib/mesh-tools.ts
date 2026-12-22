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
  edgeKey,
  extrudeFaces,
  faceArea,
  insetFaces,
  selectedFaces,
  selectedVerts,
  subdivideFaces,
  transformVerts,
  type EditMesh,
  type Sel, withCreases } from './mesh-edit';
import { bevelEdges } from './mesh-bevel';
import { dissolve, fill, flip, mergePoints, toTriangles, weld } from './mesh-clean';
import { bridge, mirror, solidify, spin } from './mesh-shapes';
import { edgeLoop, edgeRing, growSelection, loopCut, shrinkSelection } from './mesh-loops';
import { edgeFaces, edgesPicked, fail } from './mesh-tools-util';

export { MeshOpError, fail } from './mesh-tools-util';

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
  /** Where it sits in a menu: with the shaping tools (no group), with the tidying ones or with the picking ones. */
  group?: 'tidy' | 'select';
  /** The first one is what a slider or a mouse drag sets. */
  args: MeshOpArg[];
  run(mesh: EditMesh, sel: Sel, args: MeshOpArgs): MeshOpResult;
  /** `run` without keeping the numbers inside the editor's slider limits, which suit a shape about 1 wide. The recipe checks its own. */
  runExact?: (mesh: EditMesh, sel: Sel, args: MeshOpArgs) => MeshOpResult;
}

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
  const runExact = (mesh: EditMesh, sel: Sel, args: MeshOpArgs): MeshOpResult => {
    if (!hasNeeded(mesh, sel, op.needs)) fail(NEEDS_TEXT[op.needs]);
    const r = op.run(mesh, sel, args);
    if (r.mesh.f.length > MAX_FACES) fail(`This would make ${r.mesh.f.length.toLocaleString('en-US')} faces; the limit is ${MAX_FACES.toLocaleString('en-US')}.`);
    return r;
  };
  return { ...op, runExact, run: (mesh, sel, args) => runExact(mesh, sel, opArgs(op.args, args)) };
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

// ---- bevel ---------------------------------------------------------------------------------------------------------------

const bevel = defineOp({
  id: 'bevel',
  label: 'Bevel',
  aka: ['round the edges', 'chamfer', 'soften corners'],
  summary: 'Cut the picked edges off flat, or round them with more segments.',
  needs: 'any',
  args: [
    { id: 'width', label: 'Width', kind: 'number', default: 0.1, min: 0.005, max: 0.5, step: 0.005, unit: 'length' },
    { id: 'segments', label: 'Segments', kind: 'int', default: 1, min: 1, max: 8, step: 1, unit: 'count' },
  ],
  run(mesh, sel, args) {
    const r = bevelEdges(mesh, edgesPicked(mesh, sel), num(args, 'width'), num(args, 'segments'));
    return { mesh: r.mesh, sel: faceSel(r.faces), note: r.note };
  },
});

const crease = defineOp({
  id: 'crease',
  label: 'Crease',
  aka: ['sharp edge', 'keep the edge crisp', 'subdivision crease'],
  summary: 'Keep the picked edges crisp when the shape is smoothed. 0 takes the crease off again.',
  needs: 'edges',
  args: [{ id: 'amount', label: 'Crease', kind: 'number', default: 1, min: 0, max: 1, step: 0.05, unit: 'ratio' }],
  run(mesh, sel, args) {
    const c = { ...mesh.c };
    for (const key of edgesPicked(mesh, sel)) {
      const s = num(args, 'amount') * MAX_SHARP;
      if (s > 0) c[key] = s;
      else delete c[key];
    }
    return { mesh: withCreases(mesh, c), sel };
  },
});

// ---- loops and selecting -------------------------------------------------------------------------------------------------

const loopCutOp = defineOp({
  id: 'loop-cut',
  label: 'Loop Cut',
  aka: ['cut around', 'add a ring of edges', 'edge loop'],
  summary: 'Cut new edges all the way round, across the four-sided faces the picked edge leads through.',
  needs: 'edges',
  args: [
    { id: 'cuts', label: 'Cuts', kind: 'int', default: 1, min: 1, max: 16, step: 1, unit: 'count' },
    { id: 'slide', label: 'Slide', kind: 'number', default: 0, min: -1, max: 1, step: 0.01, unit: 'ratio' },
  ],
  run(mesh, sel, args) {
    const key = edgesPicked(mesh, sel)[0] ?? fail(NEEDS_TEXT.edges);
    const r = loopCut(mesh, key, num(args, 'cuts'), num(args, 'slide'));
    return { mesh: r.mesh, sel: { mode: 'edge', ids: r.edges } };
  },
});

/** A tool that only changes what is picked. */
const picker = (id: string, label: string, aka: string[], summary: string, needs: MeshOp['needs'], pick: (mesh: EditMesh, sel: Sel) => Sel): MeshOp =>
  defineOp({ id, label, aka, summary, needs, group: 'select', args: [], run: (mesh, sel) => ({ mesh, sel: pick(mesh, sel) }) });

const edgesFrom = (mesh: EditMesh, sel: Sel, of: (key: string) => string[]): Sel => {
  const keys = edgesPicked(mesh, sel);
  if (!keys.length) fail(NEEDS_TEXT.edges);
  return { mode: 'edge', ids: [...new Set(keys.flatMap(of))] };
};

const selectLoop = picker('select-loop', 'Select Loop', ['pick the whole line', 'edge loop'], 'Pick the whole line of edges that carries on from the picked one.', 'edges', (mesh, sel) => edgesFrom(mesh, sel, (k) => edgeLoop(mesh, k)));
const selectRing = picker('select-ring', 'Select Ring', ['pick the rungs', 'edge ring'], 'Pick the edges that sit side by side across the faces, like the rungs of a ladder.', 'edges', (mesh, sel) =>
  edgesFrom(mesh, sel, (k) => edgeRing(mesh, k).edges.map(([a, b]) => edgeKey(a, b))),
);
const grow = picker('grow', 'Grow Selection', ['pick more', 'select more'], 'Add the neighbours to what is picked.', 'any', growSelection);
const shrink = picker('shrink', 'Shrink Selection', ['pick less', 'select less'], 'Drop the outer ring of what is picked.', 'any', shrinkSelection);

// ---- new shape from what is there ----------------------------------------------------------------------------------------

const AXES = ['x', 'y', 'z'];
const axisArg = (def: string): MeshOpArg => ({ id: 'axis', label: 'Axis', kind: 'choice', default: def, choices: AXES.map((a) => ({ value: a, label: a.toUpperCase() })) });

const bridgeOp = defineOp({
  id: 'bridge',
  label: 'Bridge',
  aka: ['join', 'connect', 'tube between'],
  summary: 'Join two faces, or two open rings of edges, with a tube of faces.',
  needs: 'any',
  args: [],
  run(mesh, sel) {
    const r = bridge(mesh, sel);
    return { mesh: r.mesh, sel: faceSel(r.faces) };
  },
});

const mirrorOp = defineOp({
  id: 'mirror',
  label: 'Mirror',
  aka: ['symmetry', 'flip copy', 'other half'],
  summary: 'Make the other half: a copy flipped across the middle, joined on.',
  needs: 'none',
  args: [
    axisArg('x'),
    { id: 'merge', label: 'Merge', kind: 'bool', default: true },
    { id: 'cut', label: 'Cut first', kind: 'bool', default: true },
  ],
  run(mesh, _sel, args) {
    const r = mirror(mesh, AXES.indexOf(args.axis as string), args.merge as boolean, args.cut as boolean);
    return { mesh: r.mesh, sel: faceSel([]) };
  },
});

const solidifyOp = defineOp({
  id: 'solidify',
  label: 'Solidify',
  aka: ['thickness', 'wall', 'hollow', 'shell'],
  summary: 'Give the whole surface a wall with thickness.',
  needs: 'none',
  args: [{ id: 'thickness', label: 'Thickness', kind: 'number', default: 0.05, min: -0.5, max: 0.5, step: 0.005, unit: 'length' }],
  run(mesh, _sel, args) {
    if (!mesh.f.length) fail('There is nothing to make thicker');
    return { mesh: solidify(mesh, num(args, 'thickness')).mesh, sel: faceSel([]) };
  },
});

const spinOp = defineOp({
  id: 'spin',
  label: 'Spin',
  aka: ['lathe', 'revolve', 'turn a profile', 'vase'],
  summary: 'Turn the picked faces or border edges round an axis to make a round shape.',
  needs: 'any',
  args: [
    { id: 'angle', label: 'Angle', kind: 'number', default: 360, min: -360, max: 360, step: 1, unit: 'degrees' },
    axisArg('y'),
    { id: 'steps', label: 'Steps', kind: 'int', default: 16, min: 3, max: 64, step: 1, unit: 'count' },
    { id: 'removeSheet', label: 'Remove sheet', kind: 'bool', default: true },
  ],
  run(mesh, sel, args) {
    const r = spin(mesh, sel, AXES.indexOf(args.axis as string), num(args, 'angle'), num(args, 'steps'), args.removeSheet as boolean);
    return { mesh: r.mesh, sel: faceSel(r.faces) };
  },
});

// ---- tidying -------------------------------------------------------------------------------------------------------------

/** The picked points in the order they were picked (faces and edges: their points). */
const pickedPoints = (mesh: EditMesh, sel: Sel): number[] => {
  const all = selectedVerts(mesh, sel);
  if (sel.mode !== 'point') return all;
  const ok = new Set(all);
  return [...new Set(sel.ids.filter((i): i is number => typeof i === 'number' && ok.has(i)))];
};

const merge = defineOp({
  id: 'merge',
  group: 'tidy',
  label: 'Merge',
  aka: ['join points', 'collapse', 'snap together'],
  summary: 'Turn the picked points into one.',
  needs: 'any',
  args: [
    {
      id: 'at',
      label: 'At',
      kind: 'choice',
      default: 'center',
      choices: [
        { value: 'center', label: 'Center' },
        { value: 'first', label: 'First picked' },
        { value: 'last', label: 'Last picked' },
      ],
    },
  ],
  run(mesh, sel, args) {
    const r = mergePoints(mesh, pickedPoints(mesh, sel), args.at as string);
    return { mesh: r.mesh, sel: { mode: 'point', ids: r.point === null ? [] : [r.point] } };
  },
});

const weldOp = defineOp({
  id: 'weld',
  group: 'tidy',
  label: 'Weld by Distance',
  aka: ['remove doubles', 'clean up', 'merge close points'],
  summary: 'Join all points that are closer together than a small distance.',
  needs: 'none',
  args: [{ id: 'distance', label: 'Distance', kind: 'number', default: 0.01, min: 0, max: 1, step: 0.001, unit: 'length' }],
  run(mesh, _sel, args) {
    const r = weld(mesh, num(args, 'distance'));
    return { mesh: r.mesh, sel: faceSel([]), note: r.welded ? `${r.welded} points joined` : 'No points were that close' };
  },
});

const fillOp = defineOp({
  id: 'fill',
  group: 'tidy',
  label: 'Fill',
  aka: ['close the hole', 'cap', 'make a face'],
  summary: 'Put a face over an open border.',
  needs: 'edges',
  args: [],
  run(mesh, sel) {
    const open = edgeFaces(mesh);
    const r = fill(mesh, edgesPicked(mesh, sel).filter((k) => open.get(k)!.length === 1));
    return { mesh: r.mesh, sel: faceSel(r.faces) };
  },
});

const flipOp = defineOp({
  id: 'flip',
  group: 'tidy',
  label: 'Flip Normals',
  aka: ['turn inside out', 'reverse faces'],
  summary: 'Make the picked faces, or all of them, look the other way.',
  needs: 'none',
  args: [],
  run(mesh, sel) {
    const picked = selectedFaces(mesh, sel);
    return { mesh: flip(mesh, picked), sel: faceSel(picked) };
  },
});

const triangulateOp = defineOp({
  id: 'triangulate',
  group: 'tidy',
  label: 'Triangulate',
  aka: ['triangles', 'split faces'],
  summary: 'Cut the picked faces, or all of them, into triangles.',
  needs: 'none',
  args: [],
  run(mesh, sel) {
    const r = toTriangles(mesh, selectedFaces(mesh, sel));
    return { mesh: r.mesh, sel: faceSel(r.faces) };
  },
});

const dissolveOp = defineOp({
  id: 'dissolve',
  group: 'tidy',
  label: 'Dissolve',
  aka: ['remove edge', 'join faces'],
  summary: 'Take away the picked edges between flat faces, so they become one face.',
  needs: 'edges',
  args: [],
  run(mesh, sel) {
    const r = dissolve(mesh, edgesPicked(mesh, sel));
    return { mesh: r.mesh, sel: faceSel(r.faces) };
  },
});

/** The sharpness a Crease of 1 stands for: sharp through every smoothing level. */
export const MAX_SHARP = 5;

export const MESH_OPS: MeshOp[] = [extrude, inset, bevel, crease, loopCutOp, subdivide, remove, bridgeOp, mirrorOp, solidifyOp, spinOp, merge, weldOp, fillOp, flipOp, triangulateOp, dissolveOp, selectLoop, selectRing, grow, shrink];

export const meshOp = (id: string): MeshOp | undefined => MESH_OPS.find((o) => o.id === id);
