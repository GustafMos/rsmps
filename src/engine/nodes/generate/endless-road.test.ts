import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { loadTranslator } from '../../../live/translate';
import { traceShaders } from '../../../live/trace';
import { createHeadlessDevice } from '../../gpu/gpu';
import { addNode, createGraph } from '../../graph';
import { lookList, ROAD_LOOKS } from '../../lib/road/looks';
import { roadScene, roadSpots, type RoadInput } from '../../lib/road/scene';
import { LOOP_SEAM_OK, harness } from '../../testing';
import type { Host, ImageValue } from '../../types';
import { signWords } from './endless-road.node';

const project = { width: 192, height: 120 };
const input = (more: Partial<RoadInput> = {}): RoadInput => ({ width: 1440, height: 900, count: 4, looks: ROAD_LOOKS, aspects: [1.6, 1.78, 1, 0.56], stretch: 240, position: 0, speed: 0, steer: 0, drive: false, open: 0, openItem: 0, openAt: [0.7, 0.5], openSize: [0.5, 0.64], camera: 1, bend: 1, amount: 1, phase: 0, loopSeconds: 8, ...more });

it('reads looks by name and the words of a sign', () => {
  expect(lookList('Snow\nmoon, nothing').map((l) => l.id)).toEqual(['snow', 'moon']);
  expect(lookList('')).toBe(ROAD_LOOKS);
  expect(signWords('Low tide|June, 2023')).toEqual({ title: 'Low tide', sub: 'June', year: '2023' });
  expect(signWords('Alone')).toEqual({ title: 'Alone', sub: '', year: '' });
});

it('puts billboards ahead with clickable spots, goes round, and pulls over', () => {
  const road = roadScene(input());
  const spots = roadSpots(road, (i) => `p${i}`);
  expect(spots.length).toBeGreaterThan(0);
  expect(spots.every((s) => s.quad.length === 8 && s.quad.every(Number.isFinite))).toBe(true);
  expect(road.signs.length).toBeGreaterThan(0);
  // once round the whole road is the same place
  expect(roadScene(input({ position: 4 })).s).toBeCloseTo(road.s);
  for (const item of [0, 1, 3]) {
    const open = roadScene(input({ open: 1, openItem: item, position: item }));
    const big = open.boards.find((b) => b.hero && b.item === item && b.d > 0 && b.d < 60)!;
    const s = roadSpots({ ...open, boards: [big] }, String)[0];
    const xs = s.quad.filter((_, i) => i % 2 === 0);
    const ys = s.quad.filter((_, i) => i % 2 === 1);
    // the board is in the free part of the picture, all of it
    expect(Math.min(...xs)).toBeGreaterThan(0.38);
    expect(Math.max(...xs)).toBeLessThan(1.02);
    expect(Math.min(...ys)).toBeGreaterThan(0);
    expect(Math.max(...ys)).toBeLessThan(0.9);
  }
});

it('nothing wired drives past lit billboards; open, looks and a tall frame change it', async () => {
  const t = await harness();
  const at = async (params: Record<string, unknown>, size = project) => (await t.run('endless-road', params, {}, { project: size })).image as ImageValue;
  const road = await at({});
  const px = await t.pixels(road);
  expect([px.width, px.height, px.at(96, 60)[3]]).toEqual([192, 120, 255]);
  expect(road.spots!.length).toBeGreaterThan(0);
  expect(await t.diff(road, await at({ looks: 'Snow' }))).toBeGreaterThan(10);
  expect(await t.diff(road, await at({ car: false }))).toBeGreaterThan(0.5);
  const open = await at({ open: 1 });
  expect(open.spots).toBeUndefined();
  expect(await t.diff(road, open)).toBeGreaterThan(10);
  const tall = await t.pixels(await at({}, { width: 120, height: 220 }));
  expect([tall.width, tall.height]).toEqual([120, 220]);
}, 90000);

it('comes round with the loop', async () => {
  const t = await harness();
  const loop = await t.loopCheck('endless-road', {}, {}, { exact: true, frames: 24, fps: 8, size: project });
  expect(loop.seam).toBeLessThanOrEqual(LOOP_SEAM_OK);
  expect(loop.motion).toBeGreaterThan(0);
}, 90000);

it('runs on a live page: render pipelines only, no storage and no readback', async () => {
  const t = await harness();
  let graph = createGraph();
  graph = { ...graph, project: { ...graph.project, ...project } };
  const made = addNode(graph, t.registry, 'endless-road', { x: 0, y: 0 }, {});
  const host: Host = { assetInfo: () => null, assetFrame: async () => null };
  const translate = await loadTranslator(readFileSync('public/live/rsmps-shaders.wasm'));
  const traced = await traceShaders({ device: await createHeadlessDevice(), registry: t.registry, host, graph: made.graph, output: made.node.id, translate, sections: 1 });
  expect(traced.problems).toEqual([]);
  // sky, ground, scenery, paint, pictures, soft, plate compose, mips, made-up pictures
  expect(Object.keys(traced.book).length).toBeGreaterThanOrEqual(9);
}, 90000);
