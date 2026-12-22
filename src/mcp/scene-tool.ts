/**
 * `make_scene`: parts written as 3D Modeler recipes (in any unit) with a look each become an ordinary graph: one 3D Modeler per part, one
 * Material per look, a 3D Scene with a Sky and a Camera fitted to the model, and if asked rain or a pour (the same set-up as "Rain on it")
 * or a Jelly 3D. The recipes are measured, one Object scale makes the whole about 1.5 scene units and Move centres it. No files, no GPU.
 */
import { createGraph } from '../engine/graph';
import { rainOn, rainParams, type Bounds } from '../engine/lib/liquid-setup';
import { buildRecipe } from '../engine/lib/recipe';
import { MAX_PARTS } from '../engine/lib/recipe/check';
import { between, measurePart, short, type PartMeasure } from '../engine/lib/recipe/measure';
import { faceNormal, type EditMesh, type V3 } from '../engine/lib/mesh-edit';
import { edgeFaces } from '../engine/lib/mesh-tools-util';
import { lookParams, type Look } from './looks';
import { buildGraph, compile, graphToSpec, type BuildSuccess, type Spec, type SpecNode, type ToolCtx } from './tools';

export const MAKE_SCENE_DESCRIPTION =
  'The quickest way to a 3D object with materials: give each part a recipe (handbook page "recipe", any unit, y up, front faces -z) and a look; get an editable graph link, measured sizes and a picture. Looks: frosted glass, clear glass, tinted glass, brushed metal, metal, chrome, gold, black plastic, rubber, matte white, clay, wax, any material preset (list_presets: oak, brick, leather...), "<colour> plastic|metal|matte|glass", or {base, color:"#rrggbb", roughness, ...Material settings}. Scale, centring, camera and light are done for you.';

export type View = 'front' | 'threeQuarter' | 'side' | 'top';

export interface SceneInput {
  name?: string;
  parts: Record<string, { recipe: string; look?: Look }>;
  water?: 'rain' | 'pour';
  jelly?: boolean;
  view?: View;
  light?: string;
  raytraced?: boolean;
  picture?: 'none' | 'quick' | 'good';
}

export type SceneResult = { ok: false; errors: string[] } | { ok: true; build: BuildSuccess; text: string; time: number };

/** Longest side of the whole model, in scene units. */
const FIT = 1.5;
const FOV = 30;
const PROJECT = { width: 1280, height: 800, fps: 24, duration: 4, loop: false };
const ANGLES: Record<View, { azimuth: number; elevation: number }> = {
  front: { azimuth: 0, elevation: 6 },
  threeQuarter: { azimuth: -28, elevation: 18 },
  side: { azimuth: -90, elevation: 6 },
  top: { azimuth: 0, elevation: 85 },
};
const RESERVED = ['scene', 'sky', 'cam', 'out', 'water', 'jelly'];

const round = (n: number, digits = 4): number => Number(n.toPrecision(digits)) || 0;
const idFrom = (name: string, taken: Set<string>): string => {
  const base = name.replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 30) || 'part';
  let id = base;
  for (let i = 2; taken.has(id); i++) id = `${base}${i}`;
  taken.add(id);
  return id;
};

/** Smooth shading for round shapes; a shape with many sharp edges (a box, a plate) keeps the Modeler's Auto, which draws it flat. */
function shadingOf(m: EditMesh): 'smooth' | 'auto' {
  let edges = 0;
  let sharp = 0;
  const uses = edgeFaces(m);
  for (const faces of uses.values()) {
    if (faces.length !== 2) continue;
    edges++;
    const a = faceNormal(m, faces[0]);
    const b = faceNormal(m, faces[1]);
    if (a[0] * b[0] + a[1] * b[1] + a[2] * b[2] < 0.6) sharp++;
  }
  return edges && sharp / edges < 0.12 ? 'smooth' : 'auto';
}

/** Camera distance that keeps every corner of the box in the picture, seen from these angles. */
function distanceFor(half: V3, azimuth: number, elevation: number): number {
  const az = (azimuth * Math.PI) / 180;
  const el = (elevation * Math.PI) / 180;
  const f = [-Math.cos(el) * Math.sin(az), -Math.sin(el), Math.cos(el) * Math.cos(az)];
  const r = [Math.cos(az), 0, Math.sin(az)];
  const u = [-Math.sin(el) * Math.sin(az), Math.cos(el), Math.sin(el) * Math.cos(az)];
  const tanV = Math.tan((FOV * Math.PI) / 360);
  const tanH = (tanV * PROJECT.width) / PROJECT.height;
  const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  let d = 0.5;
  for (let c = 0; c < 8; c++) {
    const p = [c & 1 ? half[0] : -half[0], c & 2 ? half[1] : -half[1], c & 4 ? half[2] : -half[2]];
    d = Math.max(d, (Math.abs(dot(p, r)) / tanH) * 1.12 - dot(p, f), (Math.abs(dot(p, u)) / tanV) * 1.15 - dot(p, f));
  }
  return Math.round(Math.min(60, d) * 100) / 100;
}

interface Part {
  name: string;
  id: string;
  recipe: string;
  mesh: EditMesh;
  measure: PartMeasure;
  material: string;
}

/** Parts that touch nothing (only worth a line: a lens inside its rim is meant to overlap). */
function floating(parts: Part[], extent: number): string[] {
  if (parts.length < 2 || parts.length > 8) return [];
  const out: string[] = [];
  for (const p of parts) {
    let best = Infinity;
    let near = '';
    for (const q of parts) {
      if (q === p) continue;
      const b = between(p.mesh, q.mesh);
      if (b.gap < best) (best = b.gap), (near = q.name);
      if (best <= extent * 0.005) break;
    }
    if (best > extent * 0.005) out.push(`${p.name} floats ${short(best)} from the nearest part (${near})`);
  }
  return out;
}

export async function makeScene(ctx: ToolCtx, input: SceneInput): Promise<SceneResult> {
  const names = Object.keys(input.parts ?? {});
  if (!names.length || names.length > MAX_PARTS) return { ok: false, errors: [`give 1 to ${MAX_PARTS} parts as { name: { recipe, look } }`] };
  const errors: string[] = [];
  const taken = new Set(RESERVED);
  const materials = new Map<string, SpecNode>();
  const parts: Part[] = [];
  const matIdOf = new Map<string, string>();
  const built: { name: string; recipe: string; mesh: EditMesh; key: string; look: { name: string; params: Record<string, unknown>; preset?: string } }[] = [];
  for (const name of names) {
    const given = input.parts[name];
    const look = lookParams(given?.look);
    if ('error' in look) errors.push(`${name}: ${look.error}`);
    try {
      const { mesh } = await buildRecipe(typeof given?.recipe === 'string' ? given.recipe : '');
      if (!mesh.f.length) errors.push(`${name}: the recipe makes no faces`);
      else if (!('error' in look)) built.push({ name, recipe: given.recipe, mesh, key: JSON.stringify([look.preset, look.params]), look });
    } catch (e) {
      errors.push(`${name}: recipe error ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  if (errors.length) return { ok: false, errors };
  for (const b of built) taken.add(b.name);
  const partIds = new Set(RESERVED);
  for (const b of built) {
    const id = idFrom(b.name, partIds);
    taken.add(id);
    parts.push({ name: b.name, id, recipe: b.recipe, mesh: b.mesh, measure: measurePart(b.mesh), material: '' });
  }
  built.forEach((b, i) => {
    let mat = matIdOf.get(b.key);
    if (!mat) {
      mat = idFrom(b.look.name.toLowerCase(), taken);
      matIdOf.set(b.key, mat);
      materials.set(mat, { id: mat, type: b.look.preset ? `preset:${b.look.preset}` : 'material', params: b.look.params });
    }
    parts[i].material = mat;
  });

  // one scale and one Move for every part: the whole is FIT units long and centred
  const min = [0, 1, 2].map((a) => Math.min(...parts.map((p) => p.measure.min[a])));
  const max = [0, 1, 2].map((a) => Math.max(...parts.map((p) => p.measure.max[a])));
  const extent = Math.max(...[0, 1, 2].map((a) => max[a] - min[a]), 1e-9);
  const scale = round(Math.min(20, Math.max(0.01, FIT / extent)));
  const pos = [0, 1, 2].map((a) => round((-(min[a] + max[a]) / 2) * scale));
  if (pos.some((v) => Math.abs(v) > 20)) return { ok: false, errors: ['the parts are too far from 0 0 0 to be centred: build them around the origin'] };
  const bounds: Bounds = {
    min: [0, 1, 2].map((a) => min[a] * scale + pos[a]) as Bounds['min'],
    max: [0, 1, 2].map((a) => max[a] * scale + pos[a]) as Bounds['max'],
  };

  const view: View = input.view && input.view in ANGLES ? input.view : 'threeQuarter';
  const angle = ANGLES[view];
  const half = [0, 1, 2].map((a) => (bounds.max[a] - bounds.min[a]) / 2) as V3;
  const nodes: SpecNode[] = [
    ...materials.values(),
    ...parts.map((p) => ({
      id: p.id,
      type: 'modeler-3d',
      params: { startShape: 'recipe', recipe: p.recipe, shading: shadingOf(p.mesh), objectScale: scale, posX: pos[0], posY: pos[1], posZ: pos[2], rotX: 0, rotY: 0, rotZ: 0 },
    })),
    ...(input.jelly ? [{ id: 'jelly', type: 'jelly-3d' }] : []),
    { id: 'sky', type: 'sky', params: { sky: input.light ?? 'studio' } },
    { id: 'cam', type: 'camera', params: { rig: 'orbit', ...angle, distance: distanceFor(half, angle.azimuth, angle.elevation), fov: FOV } },
    { id: 'scene', type: 'scene-3d', params: { shadows: true, ...(input.raytraced ? { raytraced: true } : {}) } },
    { id: 'out', type: 'image-out' },
  ];
  const models = input.jelly ? ['jelly'] : parts.map((p) => p.id);
  const wires = [
    ...parts.map((p) => `${p.material}.material -> ${p.id}.material`),
    ...(input.jelly ? parts.map((p) => `${p.id}.model -> jelly.model`) : []),
    ...models.map((id) => `${id}.model -> scene.models`),
    'sky.sky -> scene.sky',
    'cam.camera -> scene.camera',
    'scene.image -> out.image',
  ];
  if (input.water === 'pour') {
    const rain = rainParams(bounds);
    nodes.push({ id: 'water', type: 'liquid-3d', params: { ...rain, start: 'pour', look: 'water', quality: 'phone', amount: 0.6 } });
    wires.push(...models.map((id) => `${id}.model -> water.things`), 'water.model -> scene.models');
  }
  const name = input.name?.trim() || 'Scene';
  let build = buildGraph(ctx, { name, project: PROJECT, nodes, wires });
  if (build.ok && input.water === 'rain') {
    const rained = rainOn(build.graph, ctx.registry, 'scene', bounds);
    const rename = (id: string) => (id === rained.liquidId ? 'water' : id);
    const graph = {
      ...createGraph(name),
      ...rained.graph,
      nodes: rained.graph.nodes.map((n) => ({ ...n, id: rename(n.id) })),
      edges: rained.graph.edges.map((e) => ({ ...e, from: { ...e.from, node: rename(e.from.node) }, to: { ...e.to, node: rename(e.to.node) } })),
    };
    const spec: Spec = graphToSpec(graph, ctx.registry);
    build = compile(ctx, spec);
  }
  if (!build.ok) return { ok: false, errors: build.errors };

  const lines = [
    `OK: "${build.name}" is ready. This link opens the editable graph in the RSMPS app:`,
    build.link,
    '',
    `Sizes in your recipe units (1 scene unit = ${short(1 / scale)}; whole ${[0, 1, 2].map((a) => short(max[a] - min[a])).join(' x ')}):`,
    ...parts.map((p) => `- ${p.name}: ${p.measure.size.map(short).join(' x ')}, ${p.measure.closed ? 'closed' : 'OPEN'}${p.measure.problems.length ? `, ${p.measure.problems.join(', ')}` : ''}`),
    ...floating(parts, extent).map((l) => `! ${l}`),
    '',
    `To change it: edit_graph with the link. Nodes: parts ${parts.map((p) => p.id).join(', ')}; materials ${[...materials.keys()].join(', ')}; ${[input.water ? 'water' : '', input.jelly ? 'jelly' : '', 'scene', 'sky', 'cam'].filter(Boolean).join(', ')}.`,
    ...(build.warnings.length ? ['', ...build.warnings.map((w) => `- ${w}`)] : []),
  ];
  return { ok: true, build, text: lines.join('\n'), time: input.water || input.jelly ? 1.5 : 0 };
}
