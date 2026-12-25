/** Picture Column drawn (needs the headless graphics device), its spots through Stack Layers and Merge, and its pictures on a live page. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { traceShaders } from '../../../live/trace';
import { loadTranslator } from '../../../live/translate';
import { mediaLists, preloadPlan } from '../../../live/media-plan';
import { Registry } from '../../define';
import { createHeadlessDevice } from '../../gpu/gpu';
import { placedSpots } from '../../lib/spots-place';
import { registerBuiltins } from '../../nodes';
import { harness } from '../../testing';
import type { GraphDoc, Host, ImageValue } from '../../types';

const project = { width: 320, height: 200, fps: 25, duration: 4, loop: true };
const graph = (nodes: [string, string, Record<string, unknown>?][], edges: [string, string, string, string][]): GraphDoc =>
  ({ schema: 'rsmps/graph', version: 2, name: 't', project, nodes: nodes.map(([id, type, params], i) => ({ id, type, x: i, y: 0, params: params ?? {} })), edges: edges.map(([a, ap, b, bp], i) => ({ id: `e${i}`, from: { node: a, port: ap }, to: { node: b, port: bp } })) }) as GraphDoc;

describe('Picture Column', () => {
  it('shows made-up pictures at once on a see-through picture, each one clickable', async () => {
    const t = await harness();
    const out = (await t.run('picture-column', {}, {}, { project })).image as ImageValue;
    const px = await t.pixels(out);
    expect(px.at(1, 1)[3]).toBe(0);
    expect(px.at(176, 90)[3]).toBe(255);
    expect(out.spots!.map((s) => s.item)).toEqual([0, 0, 0]);
    const next = (await t.run('picture-column', { position: 1 }, {}, { project })).image as ImageValue;
    expect(next.spots!.map((s) => s.item)).toEqual([1, 1, 1]);
    const open = (await t.run('picture-column', { open: 1 }, {}, { project })).image as ImageValue;
    expect(open.spots).toEqual([]);
    expect((await t.pixels(open)).data.every((v) => v === 0)).toBe(true);
  });

  it('keeps its spots through Stack Layers and Merge, those on top last', async () => {
    const t = await harness();
    const spots = async (g: GraphDoc, node: string) => ((await t.evalGraph(g, node)) as ImageValue).spots;
    const nodes: [string, string, Record<string, unknown>?][] = [['bg', 'solid'], ['c', 'picture-column'], ['top', 'picture-column', { position: 1 }]];
    const stack = graph([...nodes, ['s', 'stack']], [['bg', 'image', 's', 'images'], ['c', 'image', 's', 'images'], ['top', 'image', 's', 'images']]);
    expect((await spots(stack, 's'))!.map((x) => x.item)).toEqual([0, 0, 0, 1, 1, 1]);
    const hidden = graph([...nodes, ['s', 'stack', { layers: [null, { hidden: true }] }]], [['bg', 'image', 's', 'images'], ['c', 'image', 's', 'images']]);
    expect(await spots(hidden, 's')).toBeUndefined();
    const merge = graph([...nodes, ['m', 'merge', { scale: 0.5 }]], [['c', 'image', 'm', 'background'], ['top', 'image', 'm', 'foreground']]);
    const got = (await spots(merge, 'm'))!;
    expect(got.map((x) => x.item)).toEqual([0, 0, 0, 1, 1, 1]);
    const alone = (await spots(merge, 'top'))!;
    expect(got[3].quad).toEqual(placedSpots(alone, [0.5, 0.5])[0].quad);
  });

  it('a live page fetches the groups near the section, at the size of their places', () => {
    const g = graph(
      [['p', 'page-input'], ['c', 'picture-column', { pictures: ['a', 'b', 'c', 'd'], stills: ['a1', 'a2', 'a3', 'b1'], stillCounts: '3 1 0 0' }]],
      [['p', 'visitor', 'c', 'visitor']],
    );
    const lists = mediaLists(g);
    expect(lists).toHaveLength(1);
    expect(preloadPlan(lists, 0, 0, () => 0, 0).map((x) => x.id)).toEqual(['a', 'a1', 'a2']);
    expect(preloadPlan(lists, 0, 0, () => 0, 1).map((x) => x.id)).toEqual(['a', 'a1', 'a2', 'b', 'b1']);
    const [big, small] = preloadPlan(lists, 0, 0, () => 0, 0).map(({ list }) => list.fit!({ width: 3000, height: 2000 }, { width: 1440, height: 900 }, list.place!));
    expect(big).toBeGreaterThan(small);
  });

  it('follows the page through a Math node too, and nothing else', () => {
    const index = (from: string, port: string) =>
      mediaLists(graph(
        [['p', 'page-input'], ['m', 'math'], ['v', 'math'], ['c', 'picture-column', { pictures: ['a', 'b'] }]],
        [['p', port, 'm', 'a'], [from, 'value', 'c', 'position']],
      ))[0].index;
    expect(index('m', 'position')).toBe('section');
    expect(index('m', 'press')).toBeNull();
    expect(index('v', 'position')).toBeNull();
  });

  it('runs on a live page: no compute, no storage, every shader translates', async () => {
    const registry = new Registry();
    registerBuiltins(registry);
    const host: Host = { assetInfo: () => null, assetFrame: async () => null };
    const traced = await traceShaders({ device: await createHeadlessDevice(), registry, host, graph: graph([['c', 'picture-column']], []), output: 'c', translate: await loadTranslator(readFileSync('public/live/rsmps-shaders.wasm')), samples: [{ seconds: 0, input: {}, canvas: { width: 160, height: 100 }, light: false }] });
    expect(traced.problems).toEqual([]);
    expect(Object.keys(traced.book).length).toBeGreaterThan(1);
  }, 60000);
});
