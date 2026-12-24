/** Flower Net: its numbers, and drawn (needs the headless graphics device). */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { traceShaders } from '../../../live/trace';
import { loadTranslator } from '../../../live/translate';
import { Registry } from '../../define';
import { createHeadlessDevice } from '../../gpu/gpu';
import { addNode, createGraph } from '../../graph';
import { registerBuiltins } from '../../nodes';
import { harness } from '../../testing';
import type { Host, ImageValue } from '../../types';
import { DEMO_TEXT, between, choreograph, countsOf, flowerOf, focusOf, layoutOf, netOf, parseProjects, projectsOf, spring, type Seen } from './graph';

const project = { width: 320, height: 200, fps: 25, duration: 4, loop: true };
const run = async (params: Record<string, unknown>, size = project) => {
  const t = await harness();
  const out = (await t.run('flower-net', params, {}, { project: size })).image as ImageValue;
  return { t, out, px: await t.pixels(out) };
};

describe('Flower Net numbers', () => {
  it('reads one project per line and ties those that share a tag', () => {
    const p = parseProjects('One | Red, Blue | #112233\nTwo | Blue\n\nThree');
    expect(p.map((q) => q.name)).toEqual(['One', 'Two', 'Three']);
    expect(p[0].color).toBe('#112233');
    const g = netOf(p);
    expect(g.films).toBe(3);
    expect(g.nodes.slice(3).map((n) => n.label)).toEqual(['Blue']);
    expect(g.related[0]).toEqual([1]);
    expect(g.relations[2]).toEqual([]);
    expect(projectsOf('', 0).length).toBeGreaterThan(8);
    expect(projectsOf('', 6)).toHaveLength(6);
  });

  it('shares pictures out', () => {
    expect(countsOf('', 3, 7)).toEqual([3, 2, 2]);
    expect(countsOf('2', 3, 7)).toEqual([2, 2, 2]);
    expect(countsOf('4 1 2', 3, 7)).toEqual([4, 1, 2]);
  });

  it('is a closed function: springs end exactly, position picks the pair, the layout repeats', () => {
    expect([spring(0, 150, 14.5), spring(1, 150, 14.5), spring(1, 40, 13)]).toEqual([0, 1, 1]);
    expect(Math.max(...Array.from({ length: 50 }, (_, i) => spring(i / 49, 150, 14.5)))).toBeGreaterThan(1.02);
    expect(focusOf(2, 5)).toEqual({ a: 2, b: 3, t: 0 });
    expect(focusOf(-0.5, 5)).toMatchObject({ a: 4, b: 0 });
    const g = netOf(parseProjects(DEMO_TEXT));
    const lay = layoutOf(g, false);
    expect(layoutOf(g, false)).toEqual(lay);
    const seen: Seen[] = lay.pos.map(([x, y, z]) => ({ x: x * 50 + 720, y: y * 50 + 450, z, pf: 1 }));
    const fl = flowerOf(1440, 900, false, 1.6);
    const a = choreograph(g, seen, 0, 1440, 900, false, fl);
    const b = choreograph(g, seen, 1, 1440, 900, false, fl);
    expect(a[0].o).toBe(1);
    expect(between(a, b, 1)).toBe(b);
    expect(between(a, b, 0.5)[1].o).toBeGreaterThan(0.5);
  });
});

describe('Flower Net drawn', () => {
  it('shows made-up projects at once, one spot each, the open one on top', async () => {
    const { out, px } = await run({ position: 2 });
    expect(out.spots!.length).toBeGreaterThan(8);
    expect(out.spots!.at(-1)!.item).toBe(2);
    expect(new Set(px.data).size).toBeGreaterThan(80);
  }, 60000);

  it('position, open and a tall picture change it; it repeats with the loop', async () => {
    const a = await run({ position: 0 });
    for (const [params, size] of [[{ position: 1 }, project], [{ open: 1 }, project], [{}, { ...project, width: 200, height: 420 }]] as const) {
      const b = await run(params, size);
      expect(b.px.data.length === a.px.data.length && b.px.data.every((v, i) => Math.abs(v - a.px.data[i]) < 8)).toBe(false);
    }
    const r = await a.t.loopCheck('flower-net', { position: 1.4 }, {}, { frames: 12, size: { width: 320, height: 200 }, exact: true });
    expect(r.exactDiff, r.text).toBe(0);
  }, 120000);

  it('runs on a live page: no compute, no storage, every shader translates', async () => {
    const registry = new Registry();
    registerBuiltins(registry);
    const made = addNode({ ...createGraph(), project: { ...createGraph().project, width: 160, height: 100 } }, registry, 'flower-net');
    const host: Host = { assetInfo: () => null, assetFrame: async () => null };
    const traced = await traceShaders({ device: await createHeadlessDevice(), registry, host, graph: made.graph, output: made.node.id, translate: await loadTranslator(readFileSync('public/live/rsmps-shaders.wasm')), samples: [{ seconds: 0, input: {}, canvas: { width: 160, height: 100 }, light: false }] });
    expect(traced.problems).toEqual([]);
    expect(Object.keys(traced.book).length).toBeGreaterThan(5);
  }, 60000);
});
