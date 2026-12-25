/** Look Slider (needs the headless graphics device). */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { traceShaders } from '../../../live/trace';
import { loadTranslator } from '../../../live/translate';
import { Registry, defineNode } from '../../define';
import { createHeadlessDevice } from '../../gpu/gpu';
import { seamAt } from '../../lib/look-slider';
import { registerBuiltins } from '../../nodes';
import { harness, renderedNodes } from '../../testing';
import type { AnyNodeDef, GraphDoc, Host, ImageValue } from '../../types';

/** A flat picture of one grey, optionally with a clickable spot. */
const probe = defineNode({
  id: 'look-probe',
  title: 'Look probe',
  category: 'generate',
  description: 'Test node: a flat look.',
  inputs: {},
  outputs: { image: { type: 'image' } },
  params: { v: { type: 'number', default: 0 }, alpha: { type: 'number', default: 1 }, item: { type: 'number', default: -1 } },
  render: (ctx) => {
    const { v, alpha, item } = ctx.params;
    const image = ctx.gpu.pass({ label: 'probe', size: ctx.canvas, uniforms: { v, a: alpha }, wgsl: 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return vec4f(vec3f(u.v * u.a), u.a); }' });
    return { image: item >= 0 ? { ...image, spots: [{ item, quad: [0, 0, 1, 0, 1, 1, 0, 1] }] } : image };
  },
});

type N = [id: string, type: string, params?: Record<string, unknown>];
type E = [from: string, to: string, port: string];
const mk = (nodes: N[], edges: E[]): GraphDoc =>
  ({
    schema: 'rsmps/graph', version: 2, name: 't', project: { width: 200, height: 100, fps: 10, loop: false, duration: 2 },
    nodes: nodes.map(([id, type, params], i) => ({ id, type, x: i * 100, y: 0, params: params ?? {} })),
    edges: edges.map(([a, b, port], i) => ({ id: `e${i}`, from: { node: a, port: 'image' }, to: { node: b, port } })),
  }) as GraphDoc;

const looks = (params: Record<string, unknown>, first: Record<string, unknown> = {}): GraphDoc =>
  mk(
    [['a', 'look-probe', { v: 0.2, ...first }], ['b', 'look-probe', { v: 0.6 }], ['c', 'look-probe', { v: 1 }], ['d', 'look-probe', { v: 0.4 }], ['s', 'look-slider', { edge: 0, tilt: 0, ...params }]],
    [['a', 's', 'images'], ['b', 's', 'images'], ['c', 's', 'images'], ['d', 's', 'images']],
  );

const run = async (graph: GraphDoc) => {
  const t = await harness([probe as AnyNodeDef]);
  t.engine.clear();
  const res = await t.engine.evaluate({ graph, node: 's', seconds: 0 });
  const out = res.value as ImageValue;
  return { t, out, rendered: renderedNodes(res), res };
};

describe('Look Slider', () => {
  it('finds the two looks of a number, wrapping both ways', () => {
    expect(seamAt(0, 3)).toEqual({ a: 0, b: 1, f: 0 });
    expect(seamAt(2.25, 3)).toEqual({ a: 2, b: 0, f: 0.25 });
    expect(seamAt(-0.5, 3)).toEqual({ a: 2, b: 0, f: 0.5 });
    expect(seamAt(4.9999, 3).a).toBe(2);
    expect(seamAt(0.5, 1)).toEqual({ a: 0, b: 0, f: 0 });
  });

  it('works out only the looks that show', async () => {
    expect((await run(looks({ index: 0 }))).rendered).toEqual(['a', 's']);
    expect((await run(looks({ index: 2 }))).rendered).toEqual(['c', 's']);
    expect((await run(looks({ index: 1.5 }))).rendered).toEqual(['b', 'c', 's']);
    expect((await run(looks({ index: -0.5 }))).rendered).toEqual(['a', 'd', 's']);
    expect((await run(looks({ index: 2, open: 1 }))).rendered).toEqual(['a', 's']);
  });

  it('the next look comes in from the right with the seam at 1 - fraction', async () => {
    const { t, out } = await run(looks({ index: 0.25 }));
    const px = await t.pixels(out);
    expect(px.at(140, 50)[0]).toBeCloseTo(51, -1);
    expect(px.at(160, 50)[0]).toBeCloseTo(153, -1);
    // (tilted: the top of the seam is further right)
    const lean = await run(looks({ index: 0.5, tilt: 30 }));
    const q = await lean.t.pixels(lean.out);
    expect(q.at(105, 5)[0]).toBeLessThan(100);
    expect(q.at(105, 95)[0]).toBeGreaterThan(100);
  });

  it('a lens only between whole numbers, and see-through stays see-through', async () => {
    const whole = await run(looks({ index: 1, edge: 1 }));
    const w = await whole.t.pixels(whole.out);
    for (let x = 0; x < 200; x++) expect(w.at(x, 50)[0]).toBeCloseTo(153, -1);
    const mid = await run(looks({ index: 0.5, edge: 1 }));
    expect((await mid.t.pixels(mid.out)).at(100, 50)[0]).toBeGreaterThan(160);
    const clear = await run(mk([['a', 'look-probe', { alpha: 0 }], ['b', 'look-probe', { alpha: 0 }], ['s', 'look-slider', { index: 0.5, edge: 1 }]], [['a', 's', 'images'], ['b', 's', 'images']]));
    expect((await clear.t.pixels(clear.out)).data.every((v) => v === 0)).toBe(true);
  });

  it('keeps the spots of the look that shows, else those of the plain one it has seen', async () => {
    const g = (index: number) => looks({ index }, { item: 7 });
    const t = await harness([probe as AnyNodeDef]);
    const at = async (index: number) => {
      t.engine.clear();
      const res = await t.engine.evaluate({ graph: g(index), node: 's', seconds: 0 });
      return { spots: (res.value as ImageValue).spots?.map((s) => s.item), rendered: renderedNodes(res) };
    };
    expect((await at(0)).spots).toEqual([7]);
    expect(await at(2)).toEqual({ spots: [7], rendered: ['a', 'c', 's'] });
  });

  it('says what is missing, and has its defaults', async () => {
    const { out, res } = await run(mk([['s', 'look-slider']], []));
    expect(out).toBeNull();
    expect([...res.notes?.values() ?? []].join()).toContain('Looks');
    const registry = new Registry();
    registerBuiltins(registry);
    const def = registry.get('look-slider')!;
    expect(Object.fromEntries(Object.entries(def.params).map(([k, p]) => [k, (p as { default: unknown }).default]))).toEqual({ index: 0, edge: 0.5, tilt: 6, open: 0 });
  });

  it('a live page holds the shaders of looks that are not seen at first', async () => {
    const registry = new Registry();
    registerBuiltins(registry);
    const graph = mk([['a', 'solid'], ['b', 'gradient'], ['s', 'look-slider']], [['a', 's', 'images'], ['b', 's', 'images']]);
    const host: Host = { assetInfo: () => null, assetFrame: async () => null };
    const translate = await loadTranslator(readFileSync('public/live/rsmps-shaders.wasm'));
    const trace = async (g: GraphDoc) => (await traceShaders({ device: await createHeadlessDevice(), registry, host, graph: g, output: 's', translate, samples: [{ seconds: 0, input: {}, canvas: { width: 64, height: 36 }, light: false }] }));
    const both = await trace(graph);
    const one = await trace({ ...graph, edges: graph.edges.slice(0, 1) });
    expect(both.problems).toEqual([]);
    // (standing on one look, the seam between two is in the book as well)
    expect(JSON.stringify(both.book)).toContain('lean');
    expect(both.nodeTypes).toContain('gradient');
    expect(one.nodeTypes).not.toContain('gradient');
  }, 60000);

});
