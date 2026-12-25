import { tubeBox } from '../../lib/tvwall/layout';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { mediaLists, preloadPlan } from '../../../live/media-plan';
import { loadTranslator } from '../../../live/translate';
import { traceShaders } from '../../../live/trace';
import { createHeadlessDevice } from '../../gpu/gpu';
import { addNode, createGraph } from '../../graph';
import { LOOP_SEAM_OK, harness } from '../../testing';
import type { Host, ImageValue } from '../../types';
import { TV_SIDES } from './tv-wall.node';

const project = { width: 192, height: 120 };

it('nothing wired shows a lit pile with a spot for every set; hover, open and a tall frame change it', async () => {
  const t = await harness();
  const at = async (params: Record<string, unknown>, size = project) => (await t.run('tv-wall', params, {}, { project: size })).image as ImageValue;
  const wall = await at({});
  const px = await t.pixels(wall);
  expect([px.width, px.height, px.at(96, 60)[3]]).toEqual([192, 120, 255]);
  const spots = wall.spots!;
  expect(spots.length).toBeGreaterThan(20);
  expect(spots.every((s) => s.quad.length === 8 && s.quad.every(Number.isFinite) && s.label)).toBe(true);
  // most sets are inside the frame (the towers at the sides wait for a turn)
  const inside = spots.filter((s) => s.quad.every((v) => v > -0.05 && v < 1.05));
  expect(inside.length).toBeGreaterThan(spots.length * 0.7);
  expect(await t.diff(wall, await at({ hover: spots[spots.length - 1].item }))).toBeGreaterThan(0.5);
  const open = await at({ open: 1 });
  expect(open.spots).toBeUndefined();
  expect(await t.diff(wall, open)).toBeGreaterThan(20);
  // the tube fills the box its case leaves free: the glass is lit up to near all four sides of it
  const [bx, by, bw, bh] = tubeBox(192, 120);
  const o = await t.pixels(open);
  for (const [x, y] of [[0.5, 0.12], [0.5, 0.88], [0.08, 0.5], [0.92, 0.5]]) expect(o.at(Math.round(bx + x * bw), Math.round(by + y * bh)).slice(0, 3).reduce((a, b) => a + b)).toBeGreaterThan(60);
  const tall = await t.pixels(await at({}, { width: 120, height: 220 }));
  expect([tall.width, tall.height]).toEqual([120, 220]);
}, 90000);

it('comes round with the loop', async () => {
  const t = await harness();
  const loop = await t.loopCheck('tv-wall', { cut: 1.5 }, {}, { exact: true, frames: 24, fps: 8, size: project });
  expect(loop.seam).toBeLessThanOrEqual(LOOP_SEAM_OK);
  expect(loop.motion).toBeGreaterThan(0);
}, 90000);

it('runs on a live page: render pipelines only, no storage and no readback', async () => {
  const t = await harness();
  let graph = createGraph();
  graph = { ...graph, project: { ...graph.project, ...project } };
  const made = addNode(graph, t.registry, 'tv-wall', { x: 0, y: 0 }, {});
  const host: Host = { assetInfo: () => null, assetFrame: async () => null };
  const translate = await loadTranslator(readFileSync('public/live/rsmps-shaders.wasm'));
  const traced = await traceShaders({ device: await createHeadlessDevice(), registry: t.registry, host, graph: made.graph, output: made.node.id, translate, sections: 1 });
  expect(traced.problems).toEqual([]);
  // cabinet, glass, sign, floor, wall, dust, neon, mirror mips, light, light map, bloom, last pass, tube
  expect(Object.keys(traced.book).length).toBeGreaterThanOrEqual(13);
}, 90000);

it('a page fetches in full only the picture asked for last: the open set', () => {
  const graph = { ...createGraph(), nodes: [{ id: 'w', type: 'tv-wall', x: 0, y: 0, params: { pictures: ['a', 'b', 'c'] } }] };
  const lists = mediaLists(graph);
  expect(preloadPlan(lists, 0, 0, () => 2).map((p) => [p.id, p.list.side])).toEqual([['c', TV_SIDES.large]]);
});
