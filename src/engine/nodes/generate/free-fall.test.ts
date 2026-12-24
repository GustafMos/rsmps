import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { loadTranslator } from '../../../live/translate';
import { traceShaders } from '../../../live/trace';
import { createHeadlessDevice } from '../../gpu/gpu';
import { addNode, createGraph } from '../../graph';
import { SKIES, skyList } from '../../lib/freefall/looks';
import { fallScene, fallSpots, parsePlaced, SLOT, type FallInput } from '../../lib/freefall/scene';
import { LOOP_SEAM_OK, harness } from '../../testing';
import type { Host, ImageValue } from '../../types';

const project = { width: 192, height: 120 };
const input = (more: Partial<FallInput> = {}): FallInput => ({ width: 1440, height: 900, count: 4, skies: SKIES, frames: () => 3, aspect: () => 1.6, things: [], thingsAt: () => [], placed: [], figureAspect: 1, position: 0, speed: 0, pointerX: 0, kick: 0, fall: false, open: 0, openItem: 0, openAt: [0.7, 0.5], openSize: [0.5, 0.64], clouds: 1, confetti: 1, phase: 0, loopSeconds: 8, ...more });

it('reads skies by name and the lines of placed things', () => {
  expect(skyList('Space\nthermal, nothing').map((l) => l.id)).toEqual(['space', 'thermal']);
  expect(skyList('')).toBe(SKIES);
  expect(parsePlaced('1 0.5 -4 0 3\nnot a line')).toEqual([{ thing: 0, at: 0.5, x: -4, z: 0, h: 3 }]);
});

it('hangs clickable pictures ahead, goes round, breaks them in passing and turns to one', () => {
  const fall = fallScene(input());
  const spots = fallSpots(fall, (i) => `p${i}`);
  expect(spots.length).toBeGreaterThan(0);
  expect(spots.every((s) => s.quad.length === 8 && s.quad.every(Number.isFinite))).toBe(true);
  // once round is the same place
  expect(fallSpots(fallScene(input({ position: 4 })), String).map((s) => s.item)).toEqual(spots.map((s) => s.item));
  // the figure goes through what is in his way
  const through = fallScene(input({ position: 6 / SLOT + 0.02, pointerX: 0.9 }));
  expect(through.screens.some((s) => s.broken > 0)).toBe(true);
  for (const item of [0, 1, 3]) {
    const open = fallScene(input({ open: 1, openItem: item, position: item }));
    expect(open.screens.map((s) => s.item)).toEqual([item]);
    const s = fallSpots(open, String)[0];
    const xs = s.quad.filter((_, i) => i % 2 === 0);
    const ys = s.quad.filter((_, i) => i % 2 === 1);
    // the picture is in the free part of the page, all of it
    expect(Math.min(...xs)).toBeGreaterThan(0.38);
    expect(Math.max(...xs)).toBeLessThan(1);
    expect(Math.min(...ys)).toBeGreaterThan(0);
    expect(Math.max(...ys)).toBeLessThan(1);
  }
});

it('nothing wired falls past pictures; open, skies and a tall frame change it', async () => {
  const t = await harness();
  const at = async (params: Record<string, unknown>, size = project) => (await t.run('free-fall', params, {}, { project: size })).image as ImageValue;
  const fall = await at({});
  const px = await t.pixels(fall);
  expect([px.width, px.height, px.at(96, 60)[3]]).toEqual([192, 120, 255]);
  expect(fall.spots!.length).toBeGreaterThan(0);
  expect(await t.diff(fall, await at({ skies: 'Space' }))).toBeGreaterThan(10);
  expect(await t.diff(fall, await at({ confetti: 0, clouds: 0 }))).toBeGreaterThan(0.5);
  const open = await at({ open: 1 });
  expect(open.spots).toBeUndefined();
  expect(await t.diff(fall, open)).toBeGreaterThan(5);
  const tall = await t.pixels(await at({}, { width: 120, height: 220 }));
  expect([tall.width, tall.height]).toEqual([120, 220]);
}, 90000);

it('comes round with the loop', async () => {
  const t = await harness();
  const loop = await t.loopCheck('free-fall', {}, {}, { exact: true, frames: 24, fps: 8, size: project });
  expect(loop.seam).toBeLessThanOrEqual(LOOP_SEAM_OK);
  expect(loop.motion).toBeGreaterThan(0);
}, 90000);

it('runs on a live page: render pipelines only, no storage and no readback', async () => {
  const t = await harness();
  let graph = createGraph();
  graph = { ...graph, project: { ...graph.project, ...project } };
  const made = addNode(graph, t.registry, 'free-fall', { x: 0, y: 0 }, {});
  const host: Host = { assetInfo: () => null, assetFrame: async () => null };
  const translate = await loadTranslator(readFileSync('public/live/rsmps-shaders.wasm'));
  const traced = await traceShaders({ device: await createHeadlessDevice(), registry: t.registry, host, graph: made.graph, output: made.node.id, translate, sections: 1 });
  expect(traced.problems).toEqual([]);
  // sky, small things, pictures, cut-outs, mips, made-up pictures
  expect(Object.keys(traced.book).length).toBeGreaterThanOrEqual(6);
}, 90000);
