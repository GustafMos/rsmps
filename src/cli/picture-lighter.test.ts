import { describe, expect, it } from 'vitest';
import { listPresets } from '../engine/presets';
import { buildGraph, type ToolCtx } from '../mcp/tools';
import { createRegistry } from './nodes';
import { HEAVY_NODES, lighterScene, plainLooks } from '../io/picture-lighter';

const registry = createRegistry();
const ctx: ToolCtx = { registry, appUrl: 'https://example.test/app/' };

/** A scene of boxes, each with a Material, and one material preset. */
function graph(boxes: number, scene: Record<string, unknown> = {}) {
  const ids = Array.from({ length: boxes }, (_, i) => `b${i}`);
  const built = buildGraph(ctx, {
    nodes: [
      { id: 'brick', type: 'preset:brick', params: { 'Brick color': '#8a4030' } },
      ...ids.map((id) => ({ id, type: 'modeler-3d' })),
      { id: 'scene', type: 'scene-3d', params: scene },
      { id: 'out', type: 'image-out' },
    ],
    wires: ['brick.out1 -> b0.material', ...ids.map((id) => `${id}.model -> scene.models`), 'scene.image -> out.image'],
  });
  if (!built.ok) throw new Error(built.errors.join('\n'));
  return built.graph;
}

describe('what a picture can leave out', () => {
  it('a small scene is drawn as asked; a big one can lose smooth edges and reflections', () => {
    expect(listPresets('material').some((p) => p.id === 'brick')).toBe(true);
    expect(lighterScene(graph(3))).toBeNull();
    const big = lighterScene(graph(HEAVY_NODES))!;
    expect(big.left).toEqual(['antialiasing is Fast', 'no reflections']);
    expect(big.graph.nodes.find((n) => n.id === 'scene')!.params).toMatchObject({ antialiasing: 'fast', reflections: 'off' });
    expect(lighterScene(graph(HEAVY_NODES, { antialiasing: 'fast', reflections: 'off' }))).toBeNull();
    expect(lighterScene(graph(HEAVY_NODES, { raytraced: true }))).toBeNull();
  });

  it('a material preset becomes a plain Material of its colour, wired where it was', () => {
    const plain = plainLooks(graph(2), registry);
    const brick = plain.nodes.find((n) => n.id === 'brick')!;
    expect(brick.type).toBe('material');
    expect(brick.params.baseColor).toBeDefined();
    expect(plain.edges.find((e) => e.to.node === 'b0')!.from).toEqual({ node: 'brick', port: 'material' });
  });
});
