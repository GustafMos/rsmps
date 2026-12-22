/**
 * make_scene parts that are not recipes: a model node (a tree, a rock), or land made by the terrain nodes (a start, steps such as erosion
 * and coastline, Terrain to Mesh with Land Colors).
 */
import { defaultParams } from '../engine/engine';
import { partsBox } from '../engine/lib/place-parts';
import type { AnyNodeDef } from '../engine/types';
import { addNode, boxParts, groupMoved, material, r4, type Build, type Content } from './scene-build';
import { didYouMean, type PartDef, type V3 } from './scene-request';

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
  for (const k of Object.keys(def.params ?? {})) if (!nodeDef.params[k]) b.errors.push(`${at}.params: ${type} has no setting "${k}".${didYouMean(k, Object.keys(nodeDef.params))}`);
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
  const { start, steps = [], ...settings } = t;
  const problems = b.errors.length;
  const check = (type: string, given: Record<string, unknown>, where: string) => {
    const d = reg.get(type) as AnyNodeDef;
    for (const k of Object.keys(given)) if (!d.params[k]) b.errors.push(`${where}: ${type} has no setting "${k}".${didYouMean(k, Object.keys(d.params))}`);
  };
  const shapes = ((reg.get('terrain-shape') as AnyNodeDef).params.shape as { options: { value: string }[] }).options.map((o) => o.value);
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
  let sea: number | null = null;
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
      sea = typeof given.sea === 'number' ? given.sea : (defaultParams(d).sea as number);
      params.height3d = r4(high);
      params.moveY3d = r4(1.5 - sea * high);
    }
    const node = addNode(b, `${name}_${word}`, type, params);
    b.wires.push(`${last}.terrain -> ${node.id}.terrain`);
    last = node.id;
  }
  if (def.colors !== undefined) {
    const looks = ((reg.get('land-colors') as AnyNodeDef).params.look as { options: { value: string }[] }).options.map((o) => o.value);
    if (!looks.includes(def.colors)) b.errors.push(`${at}.colors: unknown "${def.colors}".${didYouMean(def.colors, looks)}`);
  }
  if (b.errors.length > problems) return null;
  // sea level (with a coastline) or the lowest ground is at y = 0 of the part
  const moveY = r4(1.5 - (sea ?? 0) * high);
  const mesh = addNode(b, `${name}_mesh`, 'terrain-model', { width: LAND, height: r4(Math.min(20, high)), detail: '256', moveY, lightFromCamera: false });
  b.wires.push(`${last}.terrain -> ${mesh.id}.terrain`);
  if (def.colors !== undefined) {
    const colors = addNode(b, `${name}_colors`, 'land-colors', { look: def.colors });
    b.wires.push(`${last}.terrain -> ${colors.id}.terrain`, `${colors.id}.image -> ${mesh.id}.color`);
  }
  if (def.look !== undefined) {
    const mat = material(b, def.look, at);
    if (mat) b.wires.push(`${mat}.material -> ${mesh.id}.material`);
  }
  const got = await b.measure(b.nodes, b.wires, [mesh.id]);
  let parts = got?.get(mesh.id);
  const estimated = !parts || !partsBox(parts);
  if (estimated) parts = await boxParts(LAND, high, LAND, -(sea ?? 0) * high);
  const g = addNode(b, name, 'group-3d', { objectScale: r4(unit) });
  b.wires.push(`${mesh.id}.model -> ${g.id}.models`);
  return { out: g.id, parts: groupMoved(parts!, { objectScale: unit }), estimated, shore: sea === null ? null : def.height! * 0.015, asked: 1, placed: 1 };
}

