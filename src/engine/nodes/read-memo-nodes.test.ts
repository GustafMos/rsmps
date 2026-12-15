/**
 * Pictures that are read back from the card each frame (a gradient into Set Attribute, a mask into Select Points / Scatter on Terrain) are
 * read once while they do not change, again when something upstream changes, and every frame when they move.
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { defineNode } from '../define';
import { addNode, connect, createGraph } from '../graph';
import { harness, type Harness } from '../testing';
import type { GraphDoc, ImageValue, MaskValue, PointsValue, TerrainValue } from '../types';
import { square } from './points/ops-testutil';

const WGSL = 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return vec4f(u.v, u.v, u.v, 1.0); }';
const params = { v: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Value' } } as const;
const base = { category: 'generate', description: 'test', inputs: {} } as const;

// pictures of a given size whose grey is `v`; the moving ones add 0.1 per frame
const mk = (id: string, kind: 'image' | 'mask', side: number, move: boolean) =>
  defineNode({
    ...base, id, title: id, outputs: { out: { type: kind } }, params,
    render: (ctx) => {
      const img = ctx.gpu.pass({ label: id, size: { width: side, height: side, unit: 1 }, uniforms: { v: ctx.params.v + (move ? ctx.time.frame * 0.1 : 0) }, wgsl: WGSL });
      return { out: kind === 'mask' ? ({ ...img, kind: 'mask' } as MaskValue) : (img as ImageValue) };
    },
  });
const landNode = defineNode({
  ...base, id: 'rm-land', title: 'land', outputs: { terrain: { type: 'terrain' } }, params,
  render: (ctx) => ({ terrain: { kind: 'terrain', texture: ctx.gpu.pass({ label: 'land', size: { width: 16, height: 16, unit: 1 }, uniforms: { v: 0.3 }, wgsl: WGSL }).texture, size: 16 } satisfies TerrainValue }),
});
const pointsNode = defineNode({ ...base, id: 'rm-points', title: 'points', outputs: { out: { type: 'points' } }, params: {}, render: () => ({ out: square() as PointsValue }) });

// sizes tell the reads apart: a ramp 33 wide, a full size mask 37 wide, the scatter mask resampled to 256
const defs = [mk('rm-ramp', 'image', 33, false), mk('rm-ramp-moving', 'image', 33, true), mk('rm-mask', 'mask', 37, false), mk('rm-mask-moving', 'mask', 37, true), mk('rm-mask-big', 'mask', 40, false), mk('rm-mask-big-moving', 'mask', 40, true), landNode, pointsNode];

describe('pictures read back once while they do not change', () => {
  let t: Harness;
  let reads: ReturnType<typeof vi.spyOn>;
  beforeAll(async () => {
    t = await harness(defs as never);
    reads = vi.spyOn(t.gpu, 'read');
  });
  const widthReads = (w: number) => reads.mock.calls.filter((c: unknown[]) => (c[0] as { width: number }).width === w).length;

  /** The node under test with its inputs wired from the given source types; `bump` changes a setting of the node itself (not of its sources). */
  function build(type: string, p: Record<string, unknown>, wires: Record<string, { type: string; v?: number }>) {
    let g: GraphDoc = createGraph('t');
    const n = addNode(g, t.registry, type, { x: 0, y: 0 }, p);
    g = n.graph;
    for (const [port, w] of Object.entries(wires)) {
      const s = addNode(g, t.registry, w.type, { x: 0, y: 0 }, w.v === undefined ? undefined : { v: w.v });
      const out = Object.keys(t.registry.get(w.type)!.outputs)[0];
      g = connect(s.graph, t.registry, { node: s.node.id, port: out }, { node: n.node.id, port });
    }
    return { g, id: n.node.id };
  }
  const eval_ = (g: GraphDoc, id: string, seconds: number, port: string) => t.evalGraph(g, id, { seconds, port });
  const withParam = (g: GraphDoc, id: string, key: string, value: unknown): GraphDoc => ({ ...g, nodes: g.nodes.map((n) => (n.id === id ? { ...n, params: { ...n.params, [key]: value } } : n)) });
  const fps = (g: GraphDoc) => g.project.fps;

  type Case = { name: string; node: string; p: Record<string, unknown>; port: string; socket: string; still: string; moving: string; width: number; other: Record<string, { type: string }> };
  const cases: Case[] = [
    { name: 'Set Attribute: gradient into Colors', node: 'set-point-value', p: { name: 'Cd', how: 'height' }, port: 'points', socket: 'colors', still: 'rm-ramp', moving: 'rm-ramp-moving', width: 33, other: { points: { type: 'rm-points' } } },
    { name: 'Select Points: mask picture', node: 'select-points', p: { rule: 'mask' }, port: 'points', socket: 'mask', still: 'rm-mask', moving: 'rm-mask-moving', width: 37, other: { points: { type: 'rm-points' } } },
    { name: 'Scatter on Terrain: mask', node: 'scatter-terrain', p: { count: 10 }, port: 'model', socket: 'mask', still: 'rm-mask-big', moving: 'rm-mask-big-moving', width: 256, other: { terrain: { type: 'rm-land' } } },
  ];

  for (const c of cases) {
    describe(c.name, () => {
      it('a still picture is read once however often the node runs; an upstream change reads again', async () => {
        reads.mockClear();
        const { g, id } = build(c.node, c.p, { ...c.other, [c.socket]: { type: c.still, v: 0.4 } });
        for (let k = 0; k < 4; k++) await eval_(withParam(g, id, 'seed', k + 1), id, 0, c.port); // the node's own setting changes, so it runs again
        const once = widthReads(c.width);
        expect(once).toBe(1);
        const changed = build(c.node, c.p, { ...c.other, [c.socket]: { type: c.still, v: 0.9 } });
        await eval_(changed.g, changed.id, 0, c.port);
        expect(widthReads(c.width)).toBe(2);
      });

      it('a moving picture is read every frame', async () => {
        reads.mockClear();
        const { g, id } = build(c.node, c.p, { ...c.other, [c.socket]: { type: c.moving, v: 0.4 } });
        for (let f = 0; f < 4; f++) await eval_(g, id, f / fps(g), c.port);
        expect(widthReads(c.width)).toBe(4);
      });
    });
  }

  it('Set Attribute: a moving gradient gives each frame its own colours, a still one the same colours', async () => {
    // the first colour of the ramp lands on the lowest point of the square
    const first = async (type: string, seconds: number) => {
      const { g, id } = build('set-point-value', { name: 'Cd', how: 'height' }, { points: { type: 'rm-points' }, colors: { type, v: 0.1 } });
      const pv = (await eval_(g, id, seconds, 'points')) as unknown as PointsValue;
      return pv.attrs.Cd.data[0];
    };
    const f0 = await first('rm-ramp-moving', 0);
    const f3 = await first('rm-ramp-moving', 3 / 30);
    expect(f3).toBeGreaterThan(f0 + 0.2);
    expect(await first('rm-ramp', 3 / 30)).toBeCloseTo(await first('rm-ramp', 0), 5);
  });
});
