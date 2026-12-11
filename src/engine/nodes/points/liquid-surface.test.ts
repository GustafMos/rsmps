import { describe, expect, it } from 'vitest';
import { createGraph } from '../../graph';
import { makePoints } from '../../lib/points';
import { pointsToGpu } from '../../lib/points-gpu';
import { harness } from '../../testing';
import type { Edge, GraphDoc, ImageValue, PointsValue } from '../../types';
import liquidSurface from './liquid-surface.node';

let current: PointsValue = makePoints(new Float32Array(3));
const source = {
  id: 'test-ls-source',
  title: 'test points',
  category: 'points' as const,
  description: 'test source',
  inputs: {},
  outputs: { out: { type: 'points' as const } },
  params: {},
  // on the card only, like Simulate Materials
  render: (ctx: { gpu: Parameters<typeof pointsToGpu>[0] }) => ({ out: { ...pointsToGpu(ctx.gpu, current), P: new Float32Array(0), attrs: {} } }),
};
const graph = (params: Record<string, unknown>): GraphDoc => {
  const g = createGraph('t');
  return {
    ...g,
    project: { ...g.project, width: 96, height: 96, duration: 2, loop: false },
    nodes: [
      { id: 's', type: 'test-ls-source', x: 0, y: 0, params: {} },
      { id: 'l', type: 'liquid-surface', x: 100, y: 0, params },
    ],
    edges: [{ id: 'e1', from: { node: 's', port: 'out' }, to: { node: 'l', port: 'points' } } as Edge],
  };
};
/** A flat grid of points (a pool seen from the front) on x -0.5..0.5, y -0.5..0.5, `gap` apart; `ghost` adds one far away point of size 0. */
const grid = (gap: number, ghost = false) => {
  const P: number[] = [];
  const size: number[] = [];
  const n = Math.round(1 / gap);
  for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) for (let k = 0; k < 2; k++) {
    P.push(-0.5 + i * gap, -0.5 + j * gap, k * gap * 0.5);
    size.push(gap * 1.2);
  }
  if (ghost) {
    P.push(40, 0, 0);
    size.push(0);
  }
  return makePoints(new Float32Array(P), { size: { size: 1 as const, data: new Float32Array(size) } });
};

describe('liquid surface node', () => {
  it('says what it needs and what it does', () => {
    expect(liquidSurface.summary?.({ look: 'water', smoothness: 0.7 } as never, { has: () => false } as never)).toMatch(/Wire in points/);
    expect(liquidSurface.guide?.steps.length).toBeLessThanOrEqual(4);
    expect(liquidSurface.keywords).toEqual(expect.arrayContaining(['liquid', 'water', 'surface', 'fluid', 'metaball', 'flip']));
    expect(liquidSurface.optionalOutputs).toContain('depth');
  });

  it('draws a smooth surface from points that only live on the card, and skips points of size 0', { timeout: 180_000 }, async () => {
    const t = await harness([source as never]);
    current = grid(0.05);
    const full = await t.pixels((await t.evalGraph(graph({}), 'l')) as ImageValue);
    current = grid(0.05, true);
    const ghost = await t.pixels((await t.evalGraph(graph({}), 'l')) as ImageValue);
    const lit = (px: typeof full) => {
      let n = 0;
      for (let y = 0; y < 96; y++) for (let x = 0; x < 96; x++) if (px.at(x, y)[3] > 128) n++;
      return n;
    };
    expect(lit(full)).toBeGreaterThan(900);
    // a point of size 0 far away changes nothing: it neither draws nor widens the frame
    expect(lit(ghost)).toBe(lit(full));
  });
});
