/**
 * The kept terrain grid, with the real engine: whether an input counts as "still" or "moving" is decided by the engine, so this checks
 * it end to end. Probe nodes read the grid the way Terrain to 3D Model does and report its first height.
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { defineNode } from '../../define';
import { addNode, connect, createGraph } from '../../graph';
import { harness, type Harness } from '../../testing';
import type { GraphDoc, TerrainValue } from '../../types';
import { clearTerrainGridCache, readTerrainGridCached } from './terrain-mesh';

const WGSL = 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return vec4f(u.h, 0.0, 0.0, 1.0); }';

// a flat land of height `h`; the moving one adds the time to it
const still = defineNode({
  id: 'test-land-still', title: 'still land', category: 'generate', description: 'test', inputs: {}, outputs: { terrain: { type: 'terrain' } },
  params: { h: { type: 'number', default: 0.2, min: 0, max: 1, step: 0.01, label: 'Height' } },
  render: (ctx) => ({ terrain: { kind: 'terrain', texture: ctx.gpu.pass({ label: 'land', size: { width: 16, height: 16, unit: 1 }, uniforms: { h: ctx.params.h }, wgsl: WGSL }).texture, size: 16 } satisfies TerrainValue }),
});
const moving = defineNode({
  id: 'test-land-moving', title: 'moving land', category: 'generate', description: 'test', inputs: {}, outputs: { terrain: { type: 'terrain' } },
  params: { h: { type: 'number', default: 0.2, min: 0, max: 1, step: 0.01, label: 'Height' } },
  render: (ctx) => ({ terrain: { kind: 'terrain', texture: ctx.gpu.pass({ label: 'land', size: { width: 16, height: 16, unit: 1 }, uniforms: { h: ctx.params.h + ctx.time.frame * 0.1 }, wgsl: WGSL }).texture, size: 16 } satisfies TerrainValue }),
});
const probe = defineNode({
  id: 'test-land-probe', title: 'probe', category: 'generate', description: 'test', inputs: { terrain: { type: 'terrain' } }, outputs: { out: { type: 'number' } },
  // a setting that changes nothing about the land: makes the probe run again while the land stays as it was
  params: { nudge: { type: 'number', default: 0, min: 0, max: 100, step: 1, label: 'Nudge' } },
  render: async (ctx) => ({ out: (await readTerrainGridCached(ctx, ctx.in.terrain!, 2)).h[0] }),
});

describe('kept terrain grid with the real engine', () => {
  let t: Harness;
  let reads: ReturnType<typeof vi.spyOn>;
  beforeAll(async () => {
    t = await harness([still, moving, probe]);
    reads = vi.spyOn(t.gpu, 'read');
  });
  const build = (land: string, h = 0.2): { g: GraphDoc; land: string; probe: string } => {
    let g = createGraph('t');
    const a = addNode(g, t.registry, land, { x: 0, y: 0 }, { h });
    const b = addNode(a.graph, t.registry, 'test-land-probe', { x: 0, y: 0 });
    g = connect(b.graph, t.registry, { node: a.node.id, port: 'terrain' }, { node: b.node.id, port: 'terrain' });
    return { g, land: a.node.id, probe: b.node.id };
  };
  const value = async (g: GraphDoc, id: string, seconds: number) => (await t.evalGraph(g, id, { seconds, port: 'out' })) as unknown as number;
  const gridReads = () => reads.mock.calls.filter((c: unknown[]) => (c[0] as { width: number }).width === 2).length;

  it('a still land is read once while the node runs again and again', async () => {
    clearTerrainGridCache();
    reads.mockClear();
    const { g, probe: id } = build('test-land-still', 0.3);
    const seen: number[] = [];
    for (let k = 0; k < 4; k++) {
      // another setting on the probe each time: it must render again, on the same land
      const p = { ...g, nodes: g.nodes.map((n) => (n.id === id ? { ...n, params: { ...n.params, nudge: k } } : n)) };
      seen.push(await value(p, id, 0));
    }
    expect(gridReads()).toBe(1);
    seen.forEach((v) => expect(v).toBeCloseTo(0.3, 2));
  });

  it('changing the land setting upstream reads the new land', async () => {
    clearTerrainGridCache();
    reads.mockClear();
    const a = build('test-land-still', 0.2);
    const first = await value(a.g, a.probe, 0);
    const b = build('test-land-still', 0.6);
    const second = await value(b.g, b.probe, 0);
    expect(gridReads()).toBe(2);
    expect(first).toBeCloseTo(0.2, 2);
    expect(second).toBeCloseTo(0.6, 2);
  });

  it('a moving land is read every frame and every frame has its own heights', async () => {
    clearTerrainGridCache();
    reads.mockClear();
    const { g, probe: id } = build('test-land-moving', 0.2);
    const fps = g.project.fps;
    const seen: number[] = [];
    for (let f = 0; f < 4; f++) seen.push(await value(g, id, f / fps));
    expect(gridReads()).toBe(4);
    seen.forEach((v, f) => expect(v).toBeCloseTo(0.2 + f * 0.1, 2));
  });
});
