/**
 * make_scene parts that are not recipes: a model node (a tree, a rock), or land made by the terrain nodes (a start, steps such as erosion
 * and coastline, Terrain to Mesh with Land Colors).
 */
import { defaultParams } from '../engine/engine';
import type { EditMesh } from '../engine/lib/mesh-edit';
import { partsBox } from '../engine/lib/place-parts';
import { buildRecipe } from '../engine/lib/recipe';
import { TERRAIN_H_MAX } from '../engine/lib/terrain-render';
import type { AnyNodeDef } from '../engine/types';
import { addNode, boxParts, groupMoved, grainAsked, material, r4, ungrained, type Build, type Content } from './scene-build';
import { didYouMean, type PartDef, type TerrainStamp, type V3, nearest } from './scene-request';

/** The square Terrain to Mesh makes, before it is scaled to the caller's width. */
const LAND = 6;

export async function nodeContent(b: Build, name: string, def: PartDef, at: string): Promise<Content | null> {
  const type = String(def.node);
  const nodeDef = b.ctx.registry.get(type) as AnyNodeDef | undefined;
  if (!nodeDef) {
    b.errors.push(`${at}.node: there is no node "${type}" (find_nodes lists them)`);
    return null;
  }
  if (!nodeDef.outputs.model) {
    b.errors.push(`${at}.node: "${type}" has no 3D Model output`);
    return null;
  }
  for (const k of Object.keys(def.params ?? {})) if (!nodeDef.params[k]) b.errors.push(`${at}.params: ${type} has no setting "${k}". Nearest: ${nearest(k, Object.keys(nodeDef.params)).join(', ')}.`);
  const node = addNode(b, `${name}_model`, type, { ...(def.params ?? {}) });
  const wires: string[] = [];
  if (def.look !== undefined && nodeDef.inputs.material) {
    const mat = material(b, def.look, at);
    if (mat) wires.push(`${mat}.material -> ${node.id}.material`);
  } else if (def.look !== undefined) b.warnings.push(`${at}.look: ${type} takes no Material; its own colour settings apply`);
  b.wires.push(...wires);
  const got = await b.measure(b.nodes, b.wires, [node.id]);
  let parts = got?.get(node.id);
  const estimated = !parts || !partsBox(parts);
  if (estimated) parts = await boxParts(def.size! * 0.6, def.size!, def.size! * 0.6);
  const box = partsBox(parts!)!;
  const longest = Math.max(...[0, 1, 2].map((i) => box.max[i] - box.min[i]), 1e-9);
  const k = estimated ? 1 : def.size! / longest;
  // stood with its bottom middle at 0 0 0, its longest side as asked
  const move: V3 = [(-(box.min[0] + box.max[0]) / 2) * k, -box.min[1] * k, (-(box.min[2] + box.max[2]) / 2) * k];
  const g = addNode(b, name, 'group-3d', { objectScale: r4(k), moveX: r4(move[0]), moveY: r4(move[1]), moveZ: r4(move[2]) });
  b.wires.push(`${node.id}.model -> ${g.id}.models`);
  return { out: g.id, parts: groupMoved(parts!, { objectScale: k, moveX: move[0], moveY: move[1], moveZ: move[2] }), estimated, shore: null, asked: 1, placed: 1 };
}

export async function landContent(b: Build, name: string, def: PartDef, at: string): Promise<Content | null> {
  const t = def.terrain!;
  const reg = b.ctx.registry;
  const { start, steps = [], stamps = [], level: given = [], ...rest } = t;
  // "level" is the flat land's height as a number, or the pads pressed in after the steps as a list
  const level = typeof given === 'number' ? [] : given;
  const settings: Record<string, unknown> = { ...rest };
  const problems = b.errors.length;
  const check = (type: string, given: Record<string, unknown>, where: string) => {
    const d = reg.get(type) as AnyNodeDef;
    for (const k of Object.keys(given)) if (!d.params[k]) b.errors.push(`${where}: ${type} has no setting "${k}". Nearest: ${nearest(k, Object.keys(d.params)).join(', ')}.`);
  };
  const shapes = ((reg.get('terrain-shape') as AnyNodeDef).params.shape as { options: { value: string }[] }).options.map((o) => o.value);
  // the sea level first: flat ground and stamps are measured from it (y = 0 of the part)
  const coast = steps.map((s) => (Array.isArray(s) ? s : [String(s), {}])).find(([w]) => w === 'coastline');
  const coastDef = reg.get('terrain-coastline') as AnyNodeDef;
  const coastSea = (coast?.[1] as { sea?: unknown } | undefined)?.sea;
  const sea: number | null = coast ? (typeof coastSea === 'number' ? coastSea : (defaultParams(coastDef).sea as number)) : null;
  if (start === 'flat') {
    // "level": the height of the flat ground in the caller's unit; with a sea it starts under water, so stamps make the islands
    const y = typeof given === 'number' ? given : sea === null ? 0 : -0.15 * def.height!;
    const ground = r4((sea ?? 0) + y / def.height!);
    const range = (reg.get('terrain-shape') as AnyNodeDef).params.ground as { min: number; max: number };
    if (ground < range.min || ground > range.max) b.errors.push(`${at}.terrain.level: ${y} is outside this land; it can be ${r4((range.min - (sea ?? 0)) * def.height!)} to ${r4((range.max - (sea ?? 0)) * def.height!)} (y 0 is the part's "at": move the part, or raise "height")`);
    settings.ground = ground;
  } else if (typeof given === 'number') b.errors.push(`${at}.terrain.level: a number is the height of "start": "flat"; for pads give a list of {recipe, at, turn, blend}`);
  const own = reg.get(`terrain-${start}`) as AnyNodeDef | undefined;
  const first = own && !own.inputs.terrain && own.outputs.terrain ? { type: `terrain-${start}`, params: settings } : shapes.includes(start) ? { type: 'terrain-shape', params: { shape: start, ...settings } } : null;
  if (!first) {
    b.errors.push(`${at}.terrain.start: unknown "${start}".${didYouMean(start, [...shapes, 'mountains', 'hills', 'dunes'])}`);
    return null;
  }
  check(first.type, first.params, `${at}.terrain`);
  let last = addNode(b, `${name}_land`, first.type, first.params).id;
  const width = def.width!;
  const unit = width / LAND;
  const high = def.height! / unit;
  let top = 0;
  const stamp = async (s: TerrainStamp, where: string, join: 'raise' | 'press' | 'level') => {
    let mesh: EditMesh;
    try {
      mesh = (await buildRecipe(s.recipe)).mesh;
    } catch (e) {
      b.errors.push(`${where}.recipe: ${e instanceof Error ? e.message : String(e)}`);
      return;
    }
    if (!mesh.f.length) {
      b.errors.push(`${where}.recipe: makes no faces`);
      return;
    }
    for (let v = 1; v < mesh.v.length; v += 3) top = Math.max(top, mesh.v[v]);
    const shape = addNode(b, `${name}_${join}_shape`, 'modeler-3d', { startShape: 'recipe', recipe: s.recipe, shading: 'flat', objectScale: 1, rotX: 0, rotY: 0, rotZ: 0 });
    const [x, z] = s.at ?? [0, 0];
    const node = addNode(b, `${name}_${join}`, 'terrain-stamp', {
      landWidth: r4(width),
      landHeight: r4(def.height!),
      zeroLevel: r4(sea ?? 0),
      // a stamp's Position Z runs toward the viewer, the scene's z away from it
      x: r4(x / width),
      z: r4(-z / width),
      turn: s.turn ?? 0,
      from: join === 'press' ? 'press' : 'raise',
      join: join === 'press' ? 'carve' : join === 'level' ? 'replace' : 'raise',
      blend: s.blend ?? (join === 'level' ? 0 : 0.1),
    });
    b.wires.push(`${last}.terrain -> ${node.id}.terrain`, `${shape.id}.model -> ${node.id}.model`);
    last = node.id;
  };
  for (const [i, s] of stamps.entries()) await stamp(s, `${at}.terrain.stamps.${i}`, s.use === 'press' ? 'press' : 'raise');
  for (const [i, step] of steps.entries()) {
    const where = `${at}.terrain.steps.${i}`;
    const [word, given = {}] = Array.isArray(step) ? step : [String(step), {}];
    const type = `terrain-${word}`;
    const d = reg.get(type) as AnyNodeDef | undefined;
    if (!d?.inputs.terrain || !d.outputs.terrain) {
      b.errors.push(`${where}: unknown step "${word}".${didYouMean(word, ['erosion', 'cliffs', 'coastline', 'terraces', 'smooth', 'levels', 'crumble', 'rivers', 'glacier'])}`);
      continue;
    }
    check(type, given, where);
    const params: Record<string, unknown> = { ...given };
    if (word === 'coastline') {
      params.height3d = r4(high);
      params.moveY3d = r4(1.5 - sea! * high);
    }
    const node = addNode(b, `${name}_${word}`, type, params);
    b.wires.push(`${last}.terrain -> ${node.id}.terrain`);
    last = node.id;
  }
  for (const [i, s] of level.entries()) await stamp(s, `${at}.terrain.level.${i}`, 'level');
  if ((sea ?? 0) + top / def.height! > TERRAIN_H_MAX) b.warnings.push(`${at}.terrain: stamps higher than ${r4((TERRAIN_H_MAX - (sea ?? 0)) * def.height!)} are cut off (raise "height")`);
  if (def.colors !== undefined) {
    const looks = ((reg.get('land-colors') as AnyNodeDef).params.look as { options: { value: string }[] }).options.map((o) => o.value);
    if (!looks.includes(def.colors)) b.errors.push(`${at}.colors: unknown "${def.colors}".${didYouMean(def.colors, looks)}`);
  }
  if (b.errors.length > problems) return null;
  let speckle = 0;
  // sea level (with a coastline) or the lowest ground is at y = 0 of the part
  const moveY = r4(1.5 - (sea ?? 0) * high);
  // by a sea the land goes under water before its square ends (an open sheet over water looks like a floating slab)
  const edges = sea === null ? {} : { edgeSlope: 0.08, edgeHeight: r4(sea - 0.06) };
  // a look of its own and no "colors": the land is that colour, not the mesh's green-and-brown by height
  const plain = def.look !== undefined && def.colors === undefined ? { look: 'plain' } : {};
  const mesh = addNode(b, `${name}_mesh`, 'terrain-model', { width: LAND, height: r4(Math.min(20, high)), detail: '256', moveY, lightFromCamera: false, ...plain, ...edges });
  b.wires.push(`${last}.terrain -> ${mesh.id}.terrain`);
  if (def.colors !== undefined) {
    const cliffs = def.terrain!.steps?.some((s) => s[0] === 'cliffs');
    const colors = addNode(b, `${name}_colors`, 'land-colors', { look: def.colors, ...(cliffs ? { steep: 0.9 } : {}) });
    b.wires.push(`${last}.terrain -> ${colors.id}.terrain`, `${colors.id}.image -> ${mesh.id}.color`);
  }
  {
    // land is dull: without a Material of its own it would be shaded as a shiny model
    let look: typeof def.look = def.look ?? { base: 'matte', color: def.colors !== undefined ? '#ffffff' : '#8a7f6a', roughness: 0.9 };
    // grain on land is the group's Speckle: a picture would run through the land's own coordinates and stretch on the slopes
    speckle = grainAsked(b, look);
    if (speckle) look = ungrained(look);
    const mat = material(b, look, at);
    if (mat) b.wires.push(`${mat}.material -> ${mesh.id}.material`);
  }
  const got = await b.measure(b.nodes, b.wires, [mesh.id]);
  let parts = got?.get(mesh.id);
  const estimated = !parts || !partsBox(parts);
  if (estimated) parts = await boxParts(LAND, high, LAND, -(sea ?? 0) * high);
  const g = addNode(b, name, 'group-3d', { objectScale: r4(unit), ...(speckle ? { speckle } : {}) });
  if (speckle) b.speckled.push((g.params ??= {}));
  b.wires.push(`${mesh.id}.model -> ${g.id}.models`);
  return { out: g.id, parts: groupMoved(parts!, { objectScale: unit }), estimated, shore: sea === null ? null : def.height! * 0.015, asked: 1, placed: 1 };
}

