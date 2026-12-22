/** make_scene copies (list, row, grid, ring, scatter, standing on another part) as a Model Array, and where they end up. */
import { defaultParams } from '../engine/engine';
import { layoutSpots, placeCopies, type ArrayParams } from '../engine/lib/array-layout';
import { movePart, partsBox } from '../engine/lib/place-parts';
import { surfaceHeight } from '../engine/lib/surface-height';
import type { AnyNodeDef, ModelPart } from '../engine/types';
import { addNode, r4, type Build, type Built } from './scene-build';
import type { Copies, PartDef, V3 } from './scene-request';
import type { SpecNode } from './tools';

/** [x, y, z, turn, size]; turn may be [x, y, z] degrees. */
type Row = (number | number[])[];

/** The rows [x, y, z, turn, size] of a part's copies around its `at`. */
function spotsOf(def: PartDef, at: V3, turn: number, size: number, area: [number, number], middle: [number, number]): { rows: Row[]; asked: number; scatter: boolean } {
  const c: Copies = def.copies ?? { list: [[0, 0, 0]] };
  const row = (x: number, y: number, z: number, t = 0, s = 1): Row => [at[0] + x, at[1] + y, at[2] + z, turn + t, size * s];
  if (c.list) {
    return {
      rows: c.list.map(([x, y, z, t, s]): Row => {
        const tip = Array.isArray(t) ? (t as number[]) : null;
        const made = row(x as number, y as number, z as number, tip ? tip[1] : ((t as number) ?? 0), (s as number) ?? 1);
        if (tip) made[3] = [tip[0], made[3] as number, tip[2]];
        return made;
      }),
      asked: c.list.length,
      scatter: false,
    };
  }
  if (c.row !== undefined) {
    const [sx, sy = 0, sz = 0] = c.step!;
    return { rows: Array.from({ length: c.row }, (_, i) => row(sx * i, sy * i, sz * i)), asked: c.row, scatter: false };
  }
  if (c.grid) {
    const [nx, nz] = c.grid;
    const [sx, sz = c.step![c.step!.length - 1]] = [c.step![0], c.step!.length > 2 ? c.step![2] : c.step![1]];
    const rows: Row[] = [];
    for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) rows.push(row(sx * (i - (nx - 1) / 2), 0, sz * (k - (nz - 1) / 2)));
    return { rows, asked: nx * nz, scatter: false };
  }
  if (c.ring !== undefined) {
    const n = c.ring;
    return {
      rows: Array.from({ length: n }, (_, i) => {
        const a = (i / n) * Math.PI * 2;
        return row(Math.sin(a) * c.radius!, 0, Math.cos(a) * c.radius!, (i / n) * 360);
      }),
      asked: n,
      scatter: false,
    };
  }
  const [w, d] = c.area ?? area;
  const offset: [number, number] = def.at ? [0, 0] : middle;
  const spots = layoutSpots({ layout: 'scatter', count: Math.min(4000, c.scatter! * 8), areaWidth: w, areaDepth: d, minDistance: c.gap ?? 0, seed: c.seed ?? 1 } as ArrayParams, 4000);
  return { rows: spots.map((s) => row(s.pos[0] + offset[0], 0, s.pos[2] + offset[1])), asked: c.scatter!, scatter: true };
}

export function arrayNode(b: Build, name: string, def: PartDef, at: string, shapes: { out: string; parts: ModelPart[] }[], surface: Built | null, pos: { at: V3; turn: number; size: number }): { node: SpecNode; parts: ModelPart[]; asked: number; placed: number } | null {
  const c: Copies = def.copies ?? {};
  const ground = surface ? partsBox(surface.parts) : null;
  const area: [number, number] = ground ? [(ground.max[0] - ground.min[0]) * 0.9, (ground.max[2] - ground.min[2]) * 0.9] : [10, 10];
  const middle: [number, number] = ground ? [(ground.min[0] + ground.max[0]) / 2, (ground.min[2] + ground.max[2]) / 2] : [0, 0];
  const raise = surface ? pos.at[1] : 0;
  const spots = spotsOf(def, surface ? [pos.at[0], 0, pos.at[2]] : pos.at, pos.turn, pos.size, area, middle);
  if (spots.asked > 20000) {
    b.errors.push(`${at}.copies: at most 20000`);
    return null;
  }
  const boxes = shapes.map((s) => partsBox(s.parts) ?? { min: [0, 0, 0] as V3, max: [0, 0, 0] as V3 });
  // Model Array stands a copy's middle on the spot: with one shape its own origin goes there instead, as written
  const shift = shapes.length === 1 ? [(boxes[0].min[0] + boxes[0].max[0]) / 2, (boxes[0].min[2] + boxes[0].max[2]) / 2] : [0, 0];
  const rows = spots.rows.map(([x, y, z, t, s]) => [r4((x as number) + shift[0]), r4(y as number), r4((z as number) + shift[1]), Array.isArray(t) ? t.map(r4) : r4(t as number), r4(s as number)]);
  const v = typeof c.vary === 'object' ? c.vary : null;
  const all = typeof c.vary === 'number' ? c.vary : 0;
  const palette = Object.entries(v?.colors ?? {}).map(([k, l]) => `${k}: ${l.join(', ')}`).join('\n');
  const params: ArrayParams = {
    layout: 'list',
    count: 1,
    gridX: 1,
    gridY: 1,
    gridZ: 1,
    spacingX: 0,
    spacingY: 0,
    spacingZ: 0,
    radius: 0,
    startAngle: 0,
    endAngle: 360,
    faceOutward: false,
    areaWidth: 0,
    areaDepth: 0,
    minDistance: 0,
    list: JSON.stringify(rows),
    turnVariety: v?.turn !== undefined ? v.turn / 180 : spots.scatter ? 1 : all,
    sizeVariety: v ? (v.size ?? 0) : all,
    colorVariety: v ? (v.color ?? 0) : all * 0.4,
    heightVariety: v?.height ?? 0,
    seed: c.seed ?? 1,
    order: shapes.length > 1 ? 'random' : 'turn',
    lean: c.lean ?? 0,
    steepest: c.steepest ?? (spots.scatter ? 40 : 90),
    lowest: c.lowest ?? surface?.shore ?? -1e7,
    highest: c.highest ?? 1e7,
    sink: (c.sink ?? 0) - raise,
    keep: spots.scatter ? spots.asked : 0,
  };
  const base = defaultParams(b.ctx.registry.get('model-array') as AnyNodeDef);
  const given = Object.fromEntries(Object.entries(params).filter(([k, v]) => k === 'layout' || k === 'list' || (k in base && base[k] !== v && !['count', 'gridX', 'gridY', 'gridZ', 'spacingX', 'spacingY', 'spacingZ', 'radius', 'startAngle', 'endAngle', 'faceOutward', 'areaWidth', 'areaDepth', 'minDistance'].includes(k))));
  // the "off" values are not written: the node's own defaults say off
  if (c.lowest === undefined && surface?.shore == null) delete given.lowest;
  if (c.highest === undefined) delete given.highest;
  if (palette) given.palette = palette;
  const node = addNode(b, `${name}_copies`, 'model-array', given);
  const made = placeCopies(params, boxes, surface && !surface.estimated ? surfaceHeight(surface.parts) : null);
  b.copies.set(node.id, made);
  const parts = made.flatMap((m) => shapes[m.shape].parts.map((q) => movePart(q, m.matrix)));
  return { node, parts, asked: spots.asked, placed: made.length };
}
