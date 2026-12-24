/** Finding the shaders of a graph (needs the headless graphics device). */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { defineNode, Registry } from '../engine/define';
import { createHeadlessDevice } from '../engine/gpu/gpu';
import { addNode, connect, createGraph } from '../engine/graph';
import { registerBuiltins } from '../engine/nodes';
import type { Host } from '../engine/types';
import { traceShaders } from './trace';
import { loadTranslator } from './translate';

const number = defineNode({
  id: 'test-compute',
  title: 'Needs Compute',
  category: 'filter',
  description: 'test',
  inputs: { image: { type: 'image', required: true } },
  outputs: { image: { type: 'image' } },
  params: {},
  render(ctx) {
    ctx.gpu.computePipeline('test', '@compute @workgroup_size(1) fn main() {}');
    return { image: ctx.in.image };
  },
});

const host: Host = { assetInfo: () => null, assetFrame: async () => null };

describe('traceShaders', () => {
  it('collects and translates every render pipeline of the graph, and names nodes that cannot run', async () => {
    const registry = new Registry();
    registerBuiltins(registry);
    registry.register(number);
    const translate = await loadTranslator(readFileSync('public/live/rsmps-shaders.wasm'));
    let graph = createGraph();
    graph = { ...graph, project: { ...graph.project, width: 64, height: 36 } };
    const add = (type: string) => {
      const made = addNode(graph, registry, type);
      graph = made.graph;
      return made.node.id;
    };
    const noise = add('noise');
    const blur = add('blur');
    const bad = add('test-compute');
    graph = connect(graph, registry, { node: noise, port: 'image' }, { node: blur, port: 'image' });
    graph = connect(graph, registry, { node: blur, port: 'image' }, { node: bad, port: 'image' });
    const device = await createHeadlessDevice();
    const own = Object.getOwnPropertyNames(device);
    const traced = await traceShaders({ device, registry, host, graph, output: bad, translate, samples: [{ seconds: 0, input: {}, canvas: { width: 64, height: 36 }, light: false }] });
    expect(Object.keys(traced.book).length).toBeGreaterThan(1);
    for (const [key, p] of Object.entries(traced.book)) {
      expect(key).toContain('+');
      expect(p.vs.glsl).toContain('#version 300 es');
    }
    expect(traced.nodeTypes).toEqual(expect.arrayContaining(['noise', 'blur', 'test-compute']));
    expect(traced.problems).toContainEqual({ node: 'Needs Compute', reason: expect.stringContaining('compute') });
    // the device gets its own methods back
    expect(Object.getOwnPropertyNames(device)).toEqual(own);
  });
});
