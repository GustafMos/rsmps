import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { traceShaders } from '../../../live/trace';
import { loadTranslator } from '../../../live/translate';
import { createHeadlessDevice } from '../../gpu/gpu';
import { addNode, connect, createGraph } from '../../graph';
import { heldRooms, MAX_ROOMS } from '../../lib/rooms/render';
import { lookParams, LOOKS } from '../../lib/rooms/looks';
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
