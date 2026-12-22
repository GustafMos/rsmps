import { describe, expect, it, vi } from 'vitest';
import { defineNode } from './define';
import { createGraph } from './graph';
import { harness, renderedNodes } from './testing';
import type { AnyNodeDef, GraphDoc, ImageValue } from './types';

/**
 * `NodeDef.skippableOutputs`: a main picture is only drawn when something uses it (wired, or the output being viewed), and which it is
 * is part of the cache key, so viewing the node later draws it. The sockets stay normal visible sockets.
 */
const seen: boolean[] = [];
const probe = defineNode({
  id: 'skippable-probe',
  title: 'Skippable probe',
  category: 'input',
  description: 'Test node with a picture that may be skipped.',
  inputs: {},
  outputs: { image: { type: 'image', label: 'Image' }, note: { type: 'number', label: 'Note' } },
  skippableOutputs: ['image'],
  params: { k: { type: 'number', default: 0, label: 'K' } },
  render(ctx) {
    const wanted = ctx.wants('image');
    seen.push(wanted);
    return { image: wanted ? ctx.gpu.pass({ label: 'probe', size: ctx.canvas, uniforms: { k: ctx.params.k as number }, wgsl: 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return vec4f(1.0, 0.0, 0.0, 1.0); }' }) : null, note: 1 };
  },
}) as AnyNodeDef;

describe('skippable outputs', () => {
  it('skips the picture when only another output is asked for, and draws it when it is wired or viewed', { timeout: 120_000 }, async () => {
    const h = await harness([probe]);
    const g0 = createGraph('t');
    const g: GraphDoc = { ...g0, nodes: [{ id: 'p', type: 'skippable-probe', x: 0, y: 0, params: { k: 0 } }, { id: 'o', type: 'image-out', x: 300, y: 0, params: {} }], edges: [] };
    seen.length = 0;
    await h.engine.evaluate({ graph: g, node: 'p', port: 'note' });
    expect(seen).toEqual([false]); // nothing uses the picture
    const viewed = await h.engine.evaluate({ graph: g, node: 'p', port: 'image' });
    expect(seen).toEqual([false, true]); // viewing it draws it (different key)
    expect((viewed.value as ImageValue | null)?.texture).toBeTruthy();
    // wired to something: drawn
    const wired: GraphDoc = { ...g, nodes: [{ ...g.nodes[0], params: { k: 1 } }, g.nodes[1]], edges: [{ id: 'e', from: { node: 'p', port: 'image' }, to: { node: 'o', port: 'image' } }] };
    seen.length = 0;
    await h.engine.evaluate({ graph: wired, node: 'o' });
    expect(seen).toEqual([true]);
    // the same question again is served from the cache
    expect(renderedNodes(await h.engine.evaluate({ graph: wired, node: 'o' }))).toEqual([]);
  });

  it('real parts keep their picture when viewed, and a 3D Scene does not make them draw it', { timeout: 120_000 }, async () => {
    const h = await harness();
    const g0 = createGraph('t');
    const part = (id: string, type: string, params: Record<string, unknown>) => ({ id, type, x: 0, y: 0, params: { ...h.registry.get(type)!.params && Object.fromEntries(Object.entries(h.registry.get(type)!.params).map(([k, v]) => [k, (v as { default: unknown }).default])), ...params } });
    const g: GraphDoc = {
      ...g0,
      project: { ...g0.project, width: 160, height: 90 },
      nodes: [part('ball', 'object-3d', { shape: 'sphere' }), part('scene', 'scene-3d', {})],
      edges: [{ id: 'e', from: { node: 'ball', port: 'model' }, to: { node: 'scene', port: 'models' } }],
    };
    const viaScene = await h.evalGraph(g, 'scene', { port: 'image' });
    expect((viaScene as ImageValue).texture).toBeTruthy();
    const direct = (await h.evalGraph(g, 'ball', { port: 'image' })) as ImageValue | null;
    expect(direct?.texture).toBeTruthy(); // viewing the part itself still shows its picture
    const px = await h.pixels(direct!);
    expect(px.data.some((v, i) => i % 4 === 3 && v > 0)).toBe(true);
  });

  it('a 3D Modeler that only feeds a 3D Scene compiles and draws nothing of its own', { timeout: 120_000 }, async () => {
    const h = await harness();
    const params = (type: string) => Object.fromEntries(Object.entries(h.registry.get(type)!.params).map(([k, v]) => [k, (v as { default: unknown }).default]));
    const g0 = createGraph('t');
    const g: GraphDoc = {
      ...g0,
      project: { ...g0.project, width: 160, height: 90 },
      nodes: [{ id: 'm', type: 'modeler-3d', x: 0, y: 0, params: params('modeler-3d') }, { id: 's', type: 'scene-3d', x: 0, y: 0, params: params('scene-3d') }],
      edges: [{ id: 'e', from: { node: 'm', port: 'model' }, to: { node: 's', port: 'models' } }],
    };
    const made = vi.spyOn(h.gpu, 'scratchTexture');
    await h.evalGraph(g, 's', { port: 'image' });
    // one multisampled picture: the scene's (the modeler's own would be a second)
    expect(made.mock.calls.filter(([d]) => d.label === 'model-3d msaa')).toHaveLength(1);
    made.mockRestore();
    const own = (await h.evalGraph(g, 'm', { port: 'image' })) as ImageValue;
    expect((await h.pixels(own)).data.some((v, i) => i % 4 === 3 && v > 0)).toBe(true);
  });
});
