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
import { liveScene, type LiveIn, type LiveState } from './live';
import { coverCrop, cropShift } from './draw';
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

it('a crop moves to the subject and stays inside the picture', () => {
  const crop = coverCrop(1.6, 1);
  expect(crop).toEqual([0.625, 1]);
  expect(cropShift(crop, null)).toEqual([0, 0]);
  expect(cropShift(crop, [0.6, 0.2])[0]).toBeCloseTo(0.1);
  expect(cropShift(crop, [0.6, 0.2])[1]).toBeCloseTo(0);
  expect(cropShift(crop, [0, 0.5])[0]).toBeCloseTo(-0.1875);
});

describe('Flower Net with its own springs', () => {
  const net = netOf(parseProjects('One | Red, Blue | #112233 | 2020\nTwo | Blue | | 2020\nThree | Red'));
  const base: LiveIn = { net, layout: layoutOf(net, false), W: 1440, H: 900, tall: false, focus: -1, open: 0, openItem: 0, aspects: [1.6, 1.6, 1.6], dt: 1 / 60, px: 0, py: 0, pointing: false, press: 0, grab: -1, panX: 0, panY: 0, yaw: 0, pitch: 0, zoom: 1, sway: 0, clear: [0.3, 0.1], ground: '#ff5a4e', name: ['A', 'B'], measure: (t, s) => t.length * s * 0.5 };
  const go = (state: LiveState | null, seconds: number, more: Partial<LiveIn> = {}) => {
    let out = liveScene(state, { ...base, ...more });
    for (let t = 0; t < seconds; t += 1 / 60) out = liveScene(out.state, { ...base, ...more });
    return out;
  };

  it('ties the same thread word with a thin cord', () => {
    expect(net.edges.filter((e) => e.kind === 2)).toMatchObject([{ a: 0, b: 1, label: '2020' }]);
    expect(net.relations[1].map((r) => r.label)).toContain('2020');
  });

  it('is closed with names on the knots, springs a flower open and shuts it, and shows a knot', () => {
    const shut = go(null, 1);
    expect(shut.scene.screens).toEqual([]);
    expect(shut.scene.title!.map((t) => t.text)).toEqual(['A', 'B']);
    expect(shut.scene.words.map((w) => w.text).sort()).toEqual(['Blue', 'Red']);
    expect(go(shut.state, 1.5, { nameAway: true }).scene.title).toEqual([]);
    const open = go(shut.state, 1.5, { focus: 1 });
    expect(open.state.bodies[1].o).toBeCloseTo(1, 1);
    expect(open.scene.screens.map((s) => s.film)).toContain(1);
    expect(open.scene.title).toEqual([]);
    expect(open.scene.spots.at(-1)!.item).toBe(1);
    const knot = go(open.state, 1.5, { focus: 3 });
    expect(knot.scene.words.map((w) => w.text)).toContain(net.nodes[3].label);
    expect(go(knot.state, 1.5).state.bodies[1].o).toBeCloseTo(0, 1);
  });

  it('a pointer that crosses a cord plucks it, and a held thing follows the finger', () => {
    const rest = go(null, 1);
    const [a, b] = [rest.scene.cords[0].a, rest.scene.cords[0].b];
    const [mx, my] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 + Math.hypot(b[0] - a[0], b[1] - a[1]) * 0.085];
    const from = liveScene(rest.state, { ...base, pointing: true, px: mx, py: my - 60 });
    const over = liveScene(from.state, { ...base, pointing: true, px: mx, py: my + 60 });
    expect(Math.max(...over.state.ropes.map((r) => r.amp))).toBeGreaterThan(8);
    const hold = liveScene(rest.state, { ...base, grab: 2, press: 1, pointing: true, px: 100, py: 100 });
    const pulled = liveScene(hold.state, { ...base, grab: 2, press: 1, pointing: true, px: 220, py: 100 });
    expect(pulled.state.bodies[2].sx - hold.state.bodies[2].sx).toBeGreaterThan(60);
  });
});

describe('Flower Net drawn', () => {
  it('shows made-up projects at once, one spot each, the open one on top', async () => {
    const { out, px } = await run({ position: 2 });
    expect(out.spots!.length).toBeGreaterThan(8);
    expect(out.spots!.at(-1)!.item).toBe(2);
    expect(new Set(px.data).size).toBeGreaterThan(80);
  }, 60000);

  it('with its own springs it draws the closed net in the editor, the same every time', async () => {
    const a = await run({ motion: 'own', position: -1, bigName: 'Some\nName' });
    const b = await run({ motion: 'own', position: -1, bigName: 'Some\nName' });
    expect(a.px.data).toEqual(b.px.data);
    expect(a.out.spots!.length).toBeGreaterThan(12);
  }, 90000);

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
