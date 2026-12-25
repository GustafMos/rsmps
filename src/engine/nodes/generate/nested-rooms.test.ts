import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { traceShaders } from '../../../live/trace';
import { loadTranslator } from '../../../live/translate';
import { createHeadlessDevice } from '../../gpu/gpu';
import { addNode, connect, createGraph } from '../../graph';
import { drawJourney, type Journey } from '../../lib/rooms/draw';
import type { RoomState } from '../../lib/rooms/live';
import { heldRooms, MAX_ROOMS } from '../../lib/rooms/render';
import { lookParams, lookRoom, LOOKS } from '../../lib/rooms/looks';
import { harness } from '../../testing';
import type { Host, ImageValue } from '../../types';

const PROJECT = { width: 160, height: 100 };

it('three made-up rooms show with nothing wired; position 3 is position 0 and going on has no jump', async () => {
  const t = await harness();
  const at = async (position: number) => (await t.run('nested-rooms', { position, grain: 0 }, {}, { project: PROJECT })).image as ImageValue;
  const start = await at(0);
  const px = await t.pixels(start);
  expect([px.width, px.height, px.at(80, 50)[3]]).toEqual([160, 100, 255]);
  expect(await t.diff(start, await at(3))).toBeLessThan(2);
  expect(await t.diff(await at(0.9999), await at(1.0001))).toBeLessThan(3);
  expect(await t.diff(start, await at(0.5))).toBeGreaterThan(10);
  expect(heldRooms(t.gpu.device)).toBeLessThanOrEqual(MAX_ROOMS);
});

it('a wired Room Set is the room you are in, and sitting down changes the picture', async () => {
  const t = await harness();
  let graph = createGraph();
  graph = { ...graph, project: { ...graph.project, ...PROJECT } };
  const rooms = addNode(graph, t.registry, 'nested-rooms', { x: 0, y: 0 }, { grain: 0 });
  const set = addNode(rooms.graph, t.registry, 'room-set', { x: 0, y: 0 }, lookParams(LOOKS[3]));
  graph = connect(set.graph, t.registry, { node: set.node.id, port: 'room' }, { node: rooms.node.id, port: 'rooms' });
  const wired = (await t.evalGraph(graph, rooms.node.id)) as ImageValue;
  const front = (await t.evalGraph(graph, set.node.id, { port: 'image' })) as ImageValue;
  expect(await t.diff(wired, front)).toBeLessThan(3);
  const sat = { ...graph, nodes: graph.nodes.map((n) => (n.id === rooms.node.id ? { ...n, params: { ...n.params, open: 1 } } : n)) };
  expect(await t.diff(wired, (await t.evalGraph(sat, rooms.node.id)) as ImageValue)).toBeGreaterThan(5);
});

it('runs on a live page: render pipelines only, no storage and no readback', async () => {
  const t = await harness();
  let graph = createGraph();
  graph = { ...graph, project: { ...graph.project, ...PROJECT } };
  const made = addNode(graph, t.registry, 'nested-rooms', { x: 0, y: 0 }, {});
  const set = addNode(made.graph, t.registry, 'room-set', { x: 0, y: 0 }, lookParams(LOOKS[1]));
  graph = connect(set.graph, t.registry, { node: set.node.id, port: 'room' }, { node: made.node.id, port: 'rooms' });
  const host: Host = { assetInfo: () => null, assetFrame: async () => null };
  const translate = await loadTranslator(readFileSync('public/live/rsmps-shaders.wasm'));
  const traced = await traceShaders({ device: await createHeadlessDevice(), registry: t.registry, host, graph, output: made.node.id, translate, sections: 1 });
  expect(traced.problems).toEqual([]);
  expect(Object.keys(traced.book).length).toBeGreaterThanOrEqual(5);
});

it('on a live page the screen leads on and the things of the room can be clicked', async () => {
  const page: Host = { assetInfo: () => null, assetFrame: async () => null, signal: (_node, name) => (name === 'present' ? 1 : 0) };
  const t = await harness([], page);
  const image = (await t.run('nested-rooms', { position: 0.1 }, {}, { project: PROJECT })).image as ImageValue;
  const screen = image.spots!.find((s) => s.go !== undefined)!;
  expect(screen.go).toBeCloseTo(0.94, 2);
  // the screen is in the middle of the picture
  const xs = [0, 2, 4, 6].map((i) => screen.quad[i]);
  expect((Math.min(...xs) + Math.max(...xs)) / 2).toBeCloseTo(0.5, 1);
  // sitting in front of it, only the screen counts
  const sat = (await t.run('nested-rooms', { position: 0.1, open: 1 }, {}, { project: PROJECT })).image as ImageValue;
  expect(sat.spots!.map((s) => [s.item, s.only])).toEqual([[0, true]]);
});

/** One room with one big figure in front, whose picture the test can give and take away. */
async function withFigure() {
  const t = await harness();
  const red = t.solid(8, 8, [255, 0, 0, 255]);
  const has = { picture: true, version: 0 };
  const picture = () => (has.picture ? (red as never) : null);
  const host: Host = { assetInfo: () => ({ id: 'f', name: 'f', kind: 'image', width: 8, height: 8, duration: 0, fps: 0, hasAudio: false }), assetFrame: async () => picture(), assetFrameNow: picture, assetVersion: () => has.version };
  const base = lookRoom(0);
  const spot = { picture: 1, x: 0, z: 0.4, h: 0.3, y: 0.1, flip: false, bob: false, unlit: true, pix: 0 };
  const room = { ...base, key: 'faded', data: { ...base.data, title: { ...base.data.title, text: '' }, figures: { assets: ['f'], spots: [spot] } } };
  const draw = async (seconds: number, over: Partial<Journey> = {}) => {
    const j: Journey = { position: 0, speed: 0, pointerX: 0, pointerY: 0, open: 0, sway: 0, glass: 0, ripple: 0, streaks: 0, vignette: 0, grain: 0, angle: 0, picture: 0, ...over };
    const image = await drawJourney({ gpu: t.gpu as never, host, canvas: { ...PROJECT, unit: 1 } as never, time: { phase: 0, seconds, loopSeconds: 8, loopFrames: 240 } }, [room], j);
    return { image, state: image.state as RoomState };
  };
  return { t, has, draw };
}
const live = (last: RoomState | null) => ({ last, taps: 0, tapped: -1 });

it('"Fade in": a late picture comes up see-through, a better one does not start it again, a lost one is held', async () => {
  const { t, has, draw } = await withFigure();
  has.picture = false;
  let r = await draw(0, { fade: 1, live: live(null) });
  const empty = await t.pixels(r.image);
  has.picture = true;
  let seconds = 0;
  const on = async (n: number) => {
    for (let i = 0; i < n; i++) r = await draw((seconds += 0.1), { fade: 1, live: live(r.state) });
    return t.pixels(r.image);
  };
  const first = await on(1);
  const half = await on(7);
  const full = await on(10);
  // the pixel the figure changes most: nothing, then in between, then the figure
  let at = 0;
  for (let i = 0; i < full.data.length; i += 4) if (Math.abs(full.data[i + 1] - empty.data[i + 1]) > Math.abs(full.data[at + 1] - empty.data[at + 1])) at = i;
  const green = (p: typeof full) => p.data[at + 1];
  expect(Math.abs(green(full) - green(empty))).toBeGreaterThan(40);
  expect(Math.abs(green(first) - green(empty))).toBeLessThan(3);
  const part = (green(half) - green(empty)) / (green(full) - green(empty));
  expect(part).toBeGreaterThan(0.1);
  expect(part).toBeLessThan(0.95);
  has.version = 1;
  expect(Math.abs(green(await on(1)) - green(full))).toBeLessThan(3);
  has.picture = false;
  has.version = 2;
  expect(Math.abs(green(await on(1)) - green(full))).toBeLessThan(3);
});

it('"Fade in" looks finished in the editor, and what the camera passes goes see-through', async () => {
  const { t, draw } = await withFigure();
  const pop = (await draw(0)).image;
  expect(await t.diff(pop, (await draw(0, { fade: 1.6 })).image)).toBe(0);
  const near = { position: 0.7 };
  expect(await t.diff((await draw(0, near)).image, (await draw(0, { ...near, fade: 1.6 })).image)).toBeGreaterThan(0.2);
});
