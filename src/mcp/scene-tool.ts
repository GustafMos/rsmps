/**
 * `make_scene`: a scene written as one request (in any unit) becomes an ordinary graph. An old, simple request (parts of recipe + look)
 * gives exactly the graph it always did: one 3D Modeler per part, one Material per look, a 3D Scene with a Sky and a fitted Camera. Anything
 * more (scene-request.ts) is built by scene-build.ts (the parts) and scene-stage.ts (lamps, sky, sea, camera, finish). No files, no GPU:
 * land and model nodes are measured through `measure` when the caller has graphics.
 */
import { mergeShapes } from './scene-merge';
import { lookVariants } from './scene-variants';
import { createGraph } from '../engine/graph';
import { rainOn, rainParams, type Bounds } from '../engine/lib/liquid-setup';
import { buildRecipe } from '../engine/lib/recipe';
import { MAX_PARTS } from '../engine/lib/recipe/check';
import { detailed, roundedEdges } from '../engine/lib/recipe/detail';
import type { ModelPart, GraphDoc } from '../engine/types';
import { addNode, buildParts, newBuild, type Measure } from './scene-build';
import { checkRequest, isPlain, mergeChange, type SceneInput, type View } from './scene-request';
import { stripKeys } from './scene-keys';
import { overlapReport } from './scene-overlap';
import { inFrame } from './scene-inframe';
import { buildStage, framed, report, toScene, FIT as WORLD_FIT } from './scene-stage';
import { between, measurePart, short, type PartMeasure } from '../engine/lib/recipe/measure';
import type { EditMesh, V3 } from '../engine/lib/mesh-edit';
import { lookParams, type Look } from './looks';
import { presetLook, sizePreset, type Pattern } from './scene-preset';
import { buildGraph, compile, graphToSpec, MAX_SCENE_NODES, tooLongForLink, type BuildSuccess, type Spec, type SpecNode, type ToolCtx } from './tools';

export const MAKE_SCENE_DESCRIPTION =
  'Makes a whole 3D scene from one request and returns an editable graph, measured sizes and a picture. parts: { name: { recipe (handbook page "recipe", any unit, y up, front -z), look } }; a part can instead be node, terrain, a group (parts) or use, and have at/turn/size, copies, path (moving), on, floats. Also lights, sun, sky, sea, camera, haze, finish. Read handbook page "scene" for every word. Looks: frosted/clear glass, chrome, gold, brushed metal, rubber, matte white, clay, wax, "<colour> plastic|metal|matte|glass", "glowing <colour>", any material preset (list_presets: oak, brick, grip tape...), or {base, color:"#rrggbb", ...}. Presets come out in real size (give unit); they also take scale (times), size (pattern width, your unit), roughness, bump (times) and their own setting labels. Scale, camera and light are done for you; write everything in one unit.';

export type { SceneInput, View } from './scene-request';

export type SceneResult =
  | { ok: false; errors: string[] }
  | { ok: true; build: BuildSuccess; text: string; time: number; times?: number[]; request: SceneInput; /** the link and its sentence, to leave out when the graph is saved */ linkText?: string; /** the graph is too long for a link: the line that says so */ noLink?: string };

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

/** About how much of the picture's height the framed scene takes. */
const FRAME_FILL = 0.65;

/** The recipe with its left-out counts filled in for a picture with `pixels` per recipe unit; as it was when that cannot be built. */
async function roundEnough(recipe: string, pixels: number, copies = false): Promise<string> {
  try {
    const text = await detailed(recipe, pixels, copies);
    if (text !== recipe) await buildRecipe(text);
    return text;
  } catch {
    return recipe;
  }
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

/**
 * What the graph builder would say about the looks' settings (a preset value out of its range...). Asked when the request has other
 * errors already, so that all of them come in one answer and not one per try.
 */
function lookProblems(ctx: ToolCtx, nodes: SpecNode[]): string[] {
  const looks = nodes.filter((n) => n.type === 'material' || n.type.startsWith('preset:'));
  if (!looks.length) return [];
  const r = buildGraph(ctx, { nodes: looks.map((n) => ({ ...n })) }, MAX_SCENE_NODES);
  return r.ok ? [] : r.errors.filter((e) => e.startsWith('Node "'));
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

async function makePlain(ctx: ToolCtx, input: SceneInput, linkOptional: boolean): Promise<SceneResult> {
  const names = Object.keys(input.parts ?? {});
  if (!names.length || names.length > MAX_PARTS) return { ok: false, errors: [`give 1 to ${MAX_PARTS} parts as { name: { recipe, look } }`] };
  const errors: string[] = [];
  const taken = new Set(RESERVED);
  const materials = new Map<string, SpecNode>();
  const parts: Part[] = [];
  const matIdOf = new Map<string, string>();
  const built: { name: string; recipe: string; mesh: EditMesh; key: string; look: { name: string; params: Record<string, unknown>; preset?: string; pattern?: Pattern } }[] = [];
  const said = new Set<string>();
  const sized: { params: Record<string, unknown>; pattern: Pattern }[] = [];
  for (const name of names) {
    const given = input.parts[name];
    const got = lookParams(given?.look);
    let look: (typeof built)[number]['look'] | { error: string } = got;
    if ('error' in got) errors.push(`${name}: ${got.error}`);
    else if (got.preset) {
      const made = presetLook(got.preset, got.params);
      for (const w of made.warnings) said.add(`${name}.look: ${w}`);
      look = { ...got, params: made.params, pattern: made.pattern };
    }
    try {
      const { mesh } = await buildRecipe(typeof given?.recipe === 'string' ? given.recipe : '');
      if (!mesh.f.length) errors.push(`${name}: the recipe makes no faces`);
      else if (!('error' in look)) built.push({ name, recipe: given.recipe!, mesh, key: JSON.stringify([look.preset, look.params, look.pattern]), look });
    } catch (e) {
      errors.push(`${name}: recipe error ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  if (errors.length) return { ok: false, errors: [...errors, ...lookProblems(ctx, built.map((b, i) => ({ id: `look${i}_${b.look.name.replace(/[^A-Za-z0-9]+/g, '_')}`, type: b.look.preset ? `preset:${b.look.preset}` : 'material', params: b.look.params })))] };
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
      if (b.look.pattern) sized.push({ params: b.look.params, pattern: b.look.pattern });
    }
    parts[i].material = mat;
  });
  // round parts written without a count get one that is round enough at the picture's size
  const longest = Math.max(...[0, 1, 2].map((a) => Math.max(...parts.map((p) => p.measure.max[a])) - Math.min(...parts.map((p) => p.measure.min[a]))), 1e-9);
  for (const p of parts) {
    const edges = input.parts[p.name]?.edges;
    let text = await roundEnough(p.recipe, (PROJECT.height * FRAME_FILL) / longest);
    if (edges !== false) text = await roundedEdges(text, edges);
    if (text !== p.recipe) {
      p.recipe = text;
      p.mesh = (await buildRecipe(text)).mesh;
      p.measure = measurePart(p.mesh);
    }
  }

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

  // the recipe's unit is not known: a preset's size counts in scene units
  for (const p of sized) sizePreset(p.params, p.pattern, scale, null);

  const view: View = input.view && input.view in ANGLES ? input.view : 'threeQuarter';
  const angle = ANGLES[view];
  const half = [0, 1, 2].map((a) => (bounds.max[a] - bounds.min[a]) / 2) as V3;
  const nodes: SpecNode[] = [
    ...materials.values(),
    ...parts.map((p) => ({
      id: p.id,
      type: 'modeler-3d',
      params: { startShape: 'recipe', recipe: p.recipe, shading: 'angle', objectScale: scale, posX: pos[0], posY: pos[1], posZ: pos[2], rotX: 0, rotY: 0, rotZ: 0 },
    })),
    ...(input.jelly ? [{ id: 'jelly', type: 'jelly-3d' }] : []),
    { id: 'sky', type: 'sky', params: { sky: input.light ?? 'studio' } },
    { id: 'cam', type: 'camera', params: { rig: 'orbit', ...angle, distance: distanceFor(half, angle.azimuth, angle.elevation), fov: FOV } },
    { id: 'scene', type: 'scene-3d', params: { shadows: true, shadowDetail: 'sharp', ...(input.raytraced ? { raytraced: true } : {}), contactShading: 0.5 } },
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
  let build = buildGraph(ctx, { name, project: PROJECT, nodes, wires }, undefined, { linkOptional });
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
    build = compile(ctx, spec, undefined, { linkOptional });
  }
  if (!build.ok) return { ok: false, errors: build.errors };

  const lines = [
    `OK: "${build.name}" is ready.`,
    '',
    `Sizes in your recipe units (1 scene unit = ${short(1 / scale)}; whole ${[0, 1, 2].map((a) => short(max[a] - min[a])).join(' x ')}):`,
    ...parts.map((p) => `- ${p.name}: ${p.measure.size.map(short).join(' x ')}, ${p.measure.closed ? 'closed' : 'OPEN'}${p.measure.problems.length ? `, ${p.measure.problems.join(', ')}` : ''}`),
    ...floating(parts, extent).map((l) => `! ${l}`),
    '',
    `To change it: edit_graph with the link. Nodes: parts ${parts.map((p) => p.id).join(', ')}; materials ${[...materials.keys()].join(', ')}; ${[input.water ? 'water' : '', input.jelly ? 'jelly' : '', 'scene', 'sky', 'cam'].filter(Boolean).join(', ')}.`,
    ...(build.warnings.length || said.size ? ['', ...[...said, ...build.warnings].map((w) => `- ${w}`)] : []),
  ];
  return { ok: true, build, text: lines.join('\n'), time: input.water || input.jelly ? 1.5 : 0, request: input, ...linkOf(build) };
}

export interface SceneOptions {
  /** Evaluates model nodes of a graph on the graphics card (src/io/picture-core.ts); absent: their sizes are estimated. */
  measure?: (graph: GraphDoc, nodes: readonly string[]) => Promise<Map<string, ModelPart[]>>;
  /** Reads a saved .scene.json for "change" (absent: this server does not read files). */
  read?: (path: string) => Promise<string>;
  /** The caller writes the graph to a file (save_to): one too long for a link is then fine. */
  saves?: boolean;
  /** false on a shared (hosted) server: nothing is kept between requests, so one person's scene is never another's "last". */
  remember?: boolean;
}

/** The last request made in this process, for "change": "last". */
let last: SceneInput | null = null;

async function withChange(input: SceneInput, opts: SceneOptions): Promise<SceneInput | { error: string }> {
  // without a "change" there is nothing to remove: a null is as if left out
  if (input.change === undefined) return Object.values(input).includes(null) || Object.values(input.parts ?? {}).includes(null as never) ? (mergeChange({}, input) as SceneInput) : input;
  const { change, ...patch } = input;
  let base: unknown = opts.remember === false ? null : last;
  if (change !== 'last') {
    if (!opts.read) return { error: 'change: this server does not read files; send the whole request (or "last" on a local server)' };
    const path = change.replace(/(\.rsmps)?(\.scene)?\.json$/i, '') + '.scene.json';
    try {
      base = JSON.parse(await opts.read(path));
    } catch (err) {
      return { error: `change: cannot read ${path} (a scene saved with save_to leaves it beside the graph). ${err instanceof Error ? err.message : ''}`.trim() };
    }
  }
  if (!base) return { error: 'change: nothing was made yet in this session; send the whole request' };
  return mergeChange(base, { ...patch, parts: patch.parts ?? {} }) as SceneInput;
}

export async function makeScene(ctx: ToolCtx, given: SceneInput, opts: SceneOptions = {}): Promise<SceneResult> {
  const input = await withChange(given, opts);
  if ('error' in input) return { ok: false, errors: [input.error] };
  const made = isPlain(input) && Object.keys(input.parts ?? {}).length ? await makePlain(ctx, input, !!opts.saves) : await makeFull(ctx, input, opts);
  if (made.ok) {
    const { save_to: _, picture: __, ...request } = input;
    if (opts.remember !== false) last = request;
    made.request = request;
  }
  return made;
}

/** The link and its sentence, or the line that says there is none. */
const linkOf = (build: BuildSuccess): { linkText?: string; noLink?: string } =>
  build.link ? { linkText: `This link opens the editable graph in the RSMPS app:\n${build.link}\n` } : { noLink: `No link: the graph is too long for one (${build.link_chars} characters); the saved file holds it.` };

/** Whose text a link is made of: each part's own nodes (a material preset counts as the look it is), for the "too big" answer. */
function textByPart(nodes: SpecNode[], graph: GraphDoc, parts: string[]): [string, number][] {
  const built = new Map(graph.nodes.map((n) => [n.id, n]));
  const longest = [...parts].sort((a, b) => b.length - a.length);
  const by = new Map<string, number>();
  for (const n of nodes) {
    const part = longest.find((p) => n.id === p || n.id.startsWith(`${p}_`));
    const name = part ?? (n.type.startsWith('preset:') ? `the ${n.type.slice(7)} look` : n.id);
    // a preset's node holds its whole group; a recipe is counted as written for the part, before shapes of one look are joined
    const held = n.type === 'modeler-3d' ? n.params : (built.get(n.id)?.params ?? n.params);
    by.set(name, (by.get(name) ?? 0) + JSON.stringify(held ?? {}).length);
  }
  return [...by];
}

/** What to say when the graph would be too big: how big, which parts make it so, what to share. */
function tooBig(nodes: SpecNode[], parts: string[], tokens: number): string {
  const counts = parts
    .map((name) => ({ name, n: nodes.filter((x) => x.id === name || x.id.startsWith(`${name}_`) || new RegExp(`^${name.replace(/[^A-Za-z0-9_-]/g, '_')}\\d*$`).test(x.id)).length }))
    .sort((a, b) => b.n - a.n)
    .slice(0, 4);
  return `this request (about ${tokens} tokens) makes ${nodes.length} nodes and a scene holds ${MAX_SCENE_NODES}. Biggest parts: ${counts.map((c) => `${c.name} (${c.n})`).join(', ')}. Share what repeats: write a thing once and place it with {"use": "name", "copies": ...} or "hide": true plus "use"; keep the same look words so shapes of one look join into one node.`;
}

/** Only the nodes that feed `ends` (hidden parts and unused looks are left out). */
function feeding(nodes: SpecNode[], wires: string[], ends: string[]): { nodes: SpecNode[]; wires: string[] } {
  const from = (w: string) => w.split('->')[0].trim().split('.')[0];
  const to = (w: string) => (w.split('->')[1] ?? '').trim().split('.')[0];
  const keep = new Set(ends);
  for (const id of keep) for (const w of wires) if (to(w) === id) keep.add(from(w));
  return { nodes: nodes.filter((n) => keep.has(n.id)), wires: wires.filter((w) => keep.has(to(w))) };
}

async function makeFull(ctx: ToolCtx, given: SceneInput, opts: SceneOptions): Promise<SceneResult> {
  const { input, keyed, errors: badKeys } = stripKeys(given);
  const problems = [...badKeys, ...checkRequest(input)];
  if (!problems.length) return buildFull(ctx, given, input, keyed, opts);
  // the build goes on as far as a wrong request lets it, so that what only it can see is said in the same answer
  let more: string[] = [];
  try {
    const r = await buildFull(ctx, given, input, keyed, opts);
    if (!r.ok) more = r.errors;
  } catch {
    /* what is wrong with the request has been said */
  }
  return { ok: false, errors: [...new Set([...problems, ...more])] };
}

async function buildFull(ctx: ToolCtx, given: SceneInput, input: SceneInput, keyed: ReturnType<typeof stripKeys>['keyed'], opts: SceneOptions): Promise<SceneResult> {
  const [width, height] = (input.size ?? `${PROJECT.width}x${PROJECT.height}`).split('x').map(Number);
  const project = { ...PROJECT, width, height, fps: input.fps ?? PROJECT.fps, duration: input.seconds ?? PROJECT.duration };
  const measure: Measure = async (nodes, wires, ids) => {
    if (!opts.measure) return null;
    const some = feeding(nodes, wires, ids);
    const spec = buildGraph(ctx, { project, nodes: [...some.nodes, { id: 'zz_out', type: 'image-out' }], wires: [...some.wires, `${ids[0]}.image -> zz_out.image`] });
    if (!spec.ok) return null;
    try {
      return await opts.measure(spec.graph, ids);
    } catch {
      return null;
    }
  };
  const extra = input.nodes ?? [];
  const b = newBuild(ctx, input, measure, ['out', ...extra.map((n) => n.id)]);
  b.keyed = keyed;
  b.nodes.push(...extra.map((n) => ({ ...n, params: { ...n.params } })));
  b.wires.push(...(input.wires ?? []));
  const parts = lookVariants(input.parts, b.errors);
  // "use" by name is looked up among the request's parts: the shapes made for the looks are among them
  if (parts !== input.parts) b.input = { ...input, parts };
  const tops = await buildParts(b, parts);
  if (b.errors.length) return { ok: false, errors: [...new Set([...b.errors, ...lookProblems(ctx, b.nodes)])] };
  const box = framed(tops, input);
  const pixels = (project.height * FRAME_FILL) / Math.max(...[0, 1, 2].map((a) => box.max[a] - box.min[a]), 1e-9);
  for (const r of b.recipes) {
    let text = await roundEnough(String(r.node.params!.recipe), pixels * r.size, r.copies);
    if (r.edges !== false && r.node.params!.shading !== 'flat') text = await roundedEdges(text, r.edges, r.copies);
    r.node.params!.recipe = text;
  }
  const stage = buildStage(b, tops, project);
  if (b.errors.length) return { ok: false, errors: [...new Set([...b.errors, ...lookProblems(ctx, b.nodes)])] };
  addNode(b, 'out', 'image-out');
  // 'out' was reserved: the Output keeps that name
  b.nodes[b.nodes.length - 1].id = 'out';
  b.wires.push(`${stage.image} -> out.image`);
  // the measures and the overlap check are taken from the shapes as written, before those of one look are joined
  const about = [...report(b, tops, stage, width / height), ...overlapReport(b, tops)];
  const fed = feeding(b.nodes, b.wires, ['out']);
  const pointed = new Set([...extra.map((n) => n.id), ...(input.wires ?? []).flatMap((w) => w.split('->').map((end) => end.trim().split('.')[0])), ...b.followers.keys(), ...b.keep]);
  const used = input.separate ? { ...fed, merged: 0 } : await mergeShapes(fed.nodes, fed.wires, pointed);
  const tokens = Math.round(JSON.stringify(given).length / 4);
  if (used.nodes.length > MAX_SCENE_NODES) return { ok: false, errors: [tooBig(used.nodes, Object.keys(input.parts), tokens)] };
  const name = input.name?.trim() || 'Scene';
  let build = buildGraph(ctx, { name, project, nodes: used.nodes, wires: used.wires }, MAX_SCENE_NODES, { linkOptional: true });
  if (build.ok && input.water === 'rain') {
    const a = toScene(stage.world, box.min);
    const c = toScene(stage.world, box.max);
    const rained = rainOn(build.graph, ctx.registry, stage.sceneNode, { min: a, max: c } as Bounds);
    const dry = new Set(build.graph.nodes.filter((n) => n.type === 'light-3d' || n.type === 'water-surface' || /_unit$/.test(n.id)).map((n) => n.id));
    build = compile(ctx, graphToSpec({ ...rained.graph, edges: rained.graph.edges.filter((e) => !(e.to.port === 'things' && dry.has(e.from.node))) }, ctx.registry), MAX_SCENE_NODES, { linkOptional: true });
  }
  if (!build.ok) return { ok: false, errors: build.errors };
  if (!build.link && !opts.saves) return { ok: false, errors: [tooLongForLink(build.link_chars, textByPart(fed.nodes, build.graph, Object.keys(input.parts)))] };
  const moving = b.rides.size > 0 || !!input.camera?.move || input.camera?.push !== undefined || !!keyed;
  // with several cameras: the middle of each shot
  const starts = input.cameras ? (input.cuts?.map((c) => c[0]).sort((x, y) => x - y) ?? Object.keys(input.cameras).map((_, i, all) => (i * project.duration) / all.length)) : [];
  const middles = starts.slice(0, 4).map((s, i) => short((s + (starts[i + 1] ?? project.duration)) / 2));
  const times = input.times?.length ? input.times : middles.length ? middles.map(Number) : moving ? [0, project.duration * 0.5, project.duration * 0.9] : [input.water || input.jelly ? 1.5 : 0];
  // (parts that float on the sea are moved by it and left out)
  const lines = [...about, ...inFrame(input, tops, stage, times.slice(0, 4), width / height)];
  const scale = `1 scene unit = ${short(1 / stage.world.k)} of yours (longest framed side ${short(WORLD_FIT / stage.world.k)}).`;
  const text = [`OK: "${build.name}" is ready.`, ...lines, scale, `${build.graph.nodes.length} nodes of ${MAX_SCENE_NODES}${used.merged ? ` (${used.merged} shapes of one look joined into shared 3D Modelers)` : ''}; this request is about ${tokens} tokens. To change it: make_scene {"change":"last" or the saved path, ...only what differs}; null removes.`, ...build.warnings.filter((w) => !/is very (high|low) \(normal use/.test(w)).slice(0, 6).map((w) => `- ${w}`)];
  return { ok: true, build, text: text.join('\n'), time: times[0], times, request: given, ...linkOf(build) };
}
