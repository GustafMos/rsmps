import { describe, expect, it } from 'vitest';
import { createRegistry } from '../cli/nodes';
import { makeScene } from './scene-tool';
import type { PartDef, SceneInput } from './scene-request';
import type { ToolCtx } from './tools';

const ctx: ToolCtx = { registry: createRegistry(), appUrl: 'https://example.test/app/' };
const flat = (extra: Partial<PartDef> & { level?: unknown; start?: string }): SceneInput => {
  const { level, start = 'flat', ...part } = extra;
  return { parts: { land: { terrain: { start, ...(level !== undefined ? { level: level as number } : {}) }, width: 100, height: 20, ...part } } };
};
const made = async (input: SceneInput) => {
  const r = await makeScene(ctx, input);
  if (!r.ok) throw new Error(r.errors.join('\n'));
  return r.build.graph.nodes;
};

describe('make_scene land', () => {
  it('is one colour when it has a look of its own and no colors', async () => {
    const look = (nodes: Awaited<ReturnType<typeof made>>) => nodes.find((n) => n.type === 'terrain-model')!.params.look;
    expect(look(await made(flat({ look: { base: 'matte', color: '#b4c2da' } })))).toBe('plain');
    expect(look(await made(flat({})))).toBe('natural');
    expect(look(await made(flat({ look: 'matte white', colors: 'snowy' })))).toBe('natural');
  });

  it('takes a number as the height of flat land, and says when it cannot', async () => {
    const nodes = await made(flat({ level: -5 }));
    expect(nodes.find((n) => n.type === 'terrain-shape')!.params.ground).toBe(-0.25);
    const why = async (input: SceneInput) => ((await makeScene(ctx, input)) as { errors: string[] }).errors.join('\n');
    expect(await why(flat({ level: -15 }))).toContain('-6 to 32');
    expect(await why(flat({ level: 2, start: 'hills' }))).toContain('"start": "flat"');
  });
});

describe('make_scene sun colour', () => {
  const YARD: SceneInput = { seconds: 10, parts: { floor: { recipe: 'box 10 0.2 10', look: 'matte white' } } };
  const scene = async (input: SceneInput) => {
    const r = await makeScene(ctx, input);
    if (!r.ok) throw new Error(r.errors.join('\n'));
    const { nodes, edges } = r.build.graph;
    const one = nodes.find((n) => n.type === 'scene-3d')!;
    return { one, fed: edges.filter((e) => e.to.node === one.id && e.to.port === 'sunColor').length };
  };

  it('sets it on the 3D Scene, over time with keys, and leaves a white sun alone', async () => {
    expect((await scene({ ...YARD, sun: { color: '#ff8000' } })).one.params.sunColor).toEqual([1, expect.closeTo(0.502, 3), 0, 1]);
    const white = await scene({ ...YARD, sun: { color: '#ffffff' } });
    expect(white.one.params.sunColor).toEqual([1, 1, 1, 1]);
    const keyed = await scene({ ...YARD, sun: { color: { keys: [[0, '#8090ff'], [10, '#ffa060']] } as unknown as string } });
    expect(keyed.fed).toBe(1);
    const bad = (await makeScene(ctx, { ...YARD, sun: { color: 'orange' } })) as { errors: string[] };
    expect(bad.errors.join()).toContain('sun.color');
  });
});
