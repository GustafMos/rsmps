import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { conversionStats } from '../convert-run';
import { addNode, connect, createGraph, setWireConversion } from '../graph';
import { makeGroup, ungroupNode } from '../group';
import { harness } from '../testing';
import { fakeFinders, SCENES, TEXT_HOST, type Scene } from './color-pixel-nodes';
import { renderScene, sources, type H } from './color-pixel-scene';

/** Color settings that learned to read a wired picture pixel by pixel: saved projects keep the average, a new wire is per pixel. */

let t: H;
let ids: ReturnType<typeof sources>;
let restore: () => void;
beforeAll(async () => {
  restore = fakeFinders();
  t = await harness([], TEXT_HOST);
  ids = sources(t);
});
afterAll(() => restore());

type Px = Awaited<ReturnType<typeof renderScene>>;
/** Largest channel difference over a part of the picture (columns x0 <= x < x1). */
const worst = (a: Px, b: Px, x0 = 0, x1 = a.width) => {
  let m = 0;
  for (let y = 0; y < a.height; y++) for (let x = x0; x < x1; x++) for (let c = 0; c < 4; c++) m = Math.max(m, Math.abs(a.at(x, y)[c] - b.at(x, y)[c]));
  return m;
};
const swatch = (scene: Scene, keys: string[], c: number[]) => renderScene(t, scene, ids, { params: Object.fromEntries(keys.map((k) => [k, c])) });

describe.each(SCENES)('$node: $keys', (scene) => {
  for (const key of scene.keys) {
    it(`${key}: an old wire keeps the average, a new one paints pixel by pixel`, async () => {
      const red = await swatch(scene, [key], [1, 0, 0, 1]);
      const blue = await swatch(scene, [key], [0, 0, 1, 1]);
      expect(worst(red, blue), 'the setting shows in this scene').toBeGreaterThan(20);

      const old = await renderScene(t, scene, ids, { wired: [key] });
      expect(worst(old, await swatch(scene, [key], [0.5, 0, 0.5, 1]))).toBeLessThanOrEqual(3);
      const chosen = await renderScene(t, scene, ids, { wired: [key], way: 'average-color' });
      expect(worst(old, chosen)).toBe(0);

      const each = await renderScene(t, scene, ids, { wired: [key], way: 'picture-pixels' });
      const w = each.width;
      expect(worst(each, red, 0, w / 2 - 3), 'left half takes the red').toBeLessThanOrEqual(3);
      expect(worst(each, blue, w / 2 + 3, w), 'right half takes the blue').toBeLessThanOrEqual(3);
    });
  }
  it('with nothing wired no pass gets color textures or color shader code (unwired costs nothing)', async () => {
    const pass = vi.spyOn(t.gpu, 'pass');
    t.engine.clear();
    await renderScene(t, scene, ids);
    expect(pass).toHaveBeenCalled();
    for (const [o] of pass.mock.calls) {
      expect(Object.keys(o.textures ?? {}).filter((k) => k.startsWith('cs_'))).toEqual([]);
      expect(o.wgsl).not.toContain('cs_');
    }
    pass.mockRestore();
  });
});

describe('settings that were already per pixel', () => {
  it('an old wire and a new one give the same picture (Tint)', async () => {
    const scene: Scene = { node: 'tint', keys: ['color'], params: { amount: 1, preserveLuma: false }, still: 'image' };
    const a = await renderScene(t, scene, ids, { wired: ['color'] });
    const b = await renderScene(t, scene, ids, { wired: ['color'], way: 'picture-pixels' });
    expect(worst(a, b)).toBe(0);
    expect(a.at(2, 10)[0]).toBeGreaterThan(a.at(94, 10)[0]);
  });
});

describe('Average Color', () => {
  const build = (nodeType: string, pic: string) => {
    let g = createGraph('t');
    g.project = { ...g.project, width: 24, height: 16 };
    const s = addNode(g, t.registry, pic, { x: 0, y: 0 });
    const n = addNode(s.graph, t.registry, nodeType, { x: 0, y: 0 });
    g = connect(n.graph, t.registry, { node: s.node.id, port: 'out' }, { node: n.node.id, port: 'image' });
    return { g, node: n.node.id };
  };
  it('gives the average of a picture, once for a still one', async () => {
    const m = build('average-color', ids.redBlue);
    const before = conversionStats.reductions;
    let c: number[] = [];
    for (let f = 0; f < 5; f++) c = (await t.evalGraph(m.g, m.node, { seconds: f / 30 })) as unknown as number[];
    expect(conversionStats.reductions - before).toBe(1);
    expect(Math.abs(c[0] - 0.5)).toBeLessThanOrEqual(0.02);
    expect(c[1]).toBeLessThanOrEqual(0.02);
    expect(Math.abs(c[2] - 0.5)).toBeLessThanOrEqual(0.02);
    expect(c[3]).toBeCloseTo(1, 2);
  });
  it('takes a mask too, and shows the color on the node', async () => {
    const mask = t.source(t.maskFn(16, 16, (x) => (x < 8 ? 1 : 0)));
    const m = build('average-color', mask);
    const r = await t.engine.evaluate({ graph: m.g, node: m.node });
    expect(Math.abs((r.value as unknown as number[])[0] - 0.5)).toBeLessThan(0.02);
    expect([...(r.notes?.values() ?? [])].join()).toMatch(/^#(7f|80)/);
  });
});

describe('per pixel travels into a group', () => {
  it('the grouped node paints like the ungrouped one', async () => {
    let g = createGraph('t');
    g.project = { ...g.project, width: 96, height: 64 };
    const s = addNode(g, t.registry, ids.redBlue, { x: 0, y: 0 });
    const n = addNode(s.graph, t.registry, 'wave-lines', { x: 0, y: 0 });
    g = connect(n.graph, t.registry, { node: s.node.id, port: 'out' }, { node: n.node.id, port: 'lineColor' });
    g = setWireConversion(g, g.edges[0].id, 'picture-pixels');
    const flat = await t.pixels((await t.evalGraph(g, n.node.id)) as never);
    const grouped = makeGroup(g, t.registry, [n.node.id]);
    const px = await t.pixels((await t.evalGraph(grouped.graph, grouped.group.id)) as never);
    expect(worst(px, flat)).toBe(0);
  });
});

describe('auto → mask travels into a group', () => {
  it('a dark cut-out stays a solid mask, inside a group and through its input', async () => {
    const t = await harness();
    const cut = t.source(t.fromFn(8, 8, (x) => (x < 4 ? [0, 0, 0, 255] : [0, 0, 0, 0])));
    let g = createGraph('t');
    const s = addNode(g, t.registry, cut, { x: 0, y: 0 });
    const m = addNode(s.graph, t.registry, 'mask-levels', { x: 200, y: 0 });
    g = connect(m.graph, t.registry, { node: s.node.id, port: 'out' }, { node: m.node.id, port: 'mask' });
    g = setWireConversion(g, g.edges[0].id, 'picture-auto');
    const want = Array.from((await t.pixels((await t.evalGraph(g, m.node.id)) as never)).data);
    expect(want[0]).toBeGreaterThan(250);
    for (const ids of [[m.node.id], [s.node.id, m.node.id]]) {
      const made = makeGroup(g, t.registry, ids);
      expect(Array.from((await t.pixels((await t.evalGraph(made.graph, made.group.id)) as never)).data)).toEqual(want);
    }
    // the wire out of a group, and back out again
    const out = makeGroup(g, t.registry, [s.node.id]);
    expect(Array.from((await t.pixels((await t.evalGraph(out.graph, m.node.id)) as never)).data)).toEqual(want);
    const inn = makeGroup(g, t.registry, [m.node.id]);
    expect(ungroupNode(inn.graph, inn.group.id).graph.edges.map((e) => e.convert)).toEqual(['picture-auto']);
    // a wire made onto the group itself: the inner wire has no way of its own
    const g2 = structuredClone(inn.graph);
    delete (g2.nodes.find((n) => n.id === inn.group.id)!.params.edges as { convert?: string }[])[0].convert;
    expect(ungroupNode(g2, inn.group.id).graph.edges.map((e) => [e.convert, Object.keys(e.from).length])).toEqual([['picture-auto', 2]]);
  });
});
