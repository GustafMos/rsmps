/** What big scenes ran into: a graph too long for a link, and all the errors at once. */
import { describe, expect, it } from 'vitest';
import { createRegistry } from '../cli/nodes';
import type { SceneInput } from './scene-request';
import { makeScene } from './scene-tool';
import type { ToolCtx } from './tools';

const registry = createRegistry();
const ctx: ToolCtx = { registry, appUrl: 'https://example.test/app/' };

/** Boxes at places that do not compress: about `n` characters of link for every 150 boxes. */
const boxes = (n: number, seed: number) => {
  let s = seed;
  const r = () => ((s = (s * 48271) % 2147483647) / 2147483647).toFixed(6);
  return Array.from({ length: n }, (_, i) => `${i ? 'add (' : ''}box ${r()} ${r()} ${r()} | at ${r()} ${r()} ${r()}${i ? ')' : ''}`).join(' | ');
};
const big: SceneInput = { parts: Object.fromEntries(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k', 'l'].map((name, i) => [name, { recipe: boxes(190, i + 1), edges: false }])) };

describe('make_scene: a graph too long for a link', () => {
  it('without save_to says the limit, how far over and the five biggest parts', async () => {
    const r = await makeScene(ctx, big);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.errors[0]).toMatch(/\d+ characters, \d+ over the limit of 60000/);
    expect(r.errors[0].match(/\w+ \d+%/g)).toHaveLength(5);
  });

  it('with save_to is made, with one line instead of the link', async () => {
    const r = await makeScene(ctx, big, { saves: true });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.linkText).toBeUndefined();
    expect(r.noLink).toMatch(/too long for one/);
    expect(r.build.link).toBe('');
  });
});

describe('make_scene: every error in one answer', () => {
  it('request words, recipe errors and preset ranges come together', async () => {
    const r = await makeScene(ctx, {
      parts: {
        road: { recipe: 'box 4 0.1 4', look: { base: 'wet-asphalt', Puddles: 7 }, path: { points: [[0, 0, 0], [1, 0, 0]], easing: 'x' } as never },
        post: { recipe: 'bax 1 1 1' },
      },
    });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    const all = r.errors.join('\n');
    expect(all).toMatch(/easing/);
    expect(all).toMatch(/recipe/);
    expect(all).toMatch(/Puddles/);
  });
});

describe('make_scene: what a picture shows', () => {
  it('names a part that reaches all over the picture "around", after the things in it', async () => {
    const r = await makeScene(ctx, { camera: { from: [0, 2, 10], to: [0, 2, 0] }, parts: { cliffs: { recipe: 'box 2 30 2 | at -20 0 0 | add (box 2 30 2 | at 20 0 0)' }, post: { recipe: 'box 1 2 1 | at 0 1 0' } } });
    expect(r.ok && r.text).toMatch(/In frame.*: post \d+x\d+.*, cliffs around/);
  });
});

describe('make_scene: puddles on a preset', () => {
  const road = async (look: string, wet?: unknown) => {
    const r = await makeScene(ctx, { unit: 'm', parts: { road: { recipe: 'box 20 0.1 8', look, ...(wet === undefined ? {} : { wet: wet as number }) }, post: { recipe: 'box 0.2 2 0.2 | at 0 1 0' } } });
    if (!r.ok) throw new Error(r.errors.join('\n'));
    const of = (type: string) => r.build.graph.nodes.filter((n) => n.type === type);
    return { r, of };
  };

  it('lays soft-edged water over it, sized in the caller unit, and the scene can mirror in it', async () => {
    const small = await road('cobbles', { puddles: 0.5, puddleSize: 0.4 });
    const big = await road('cobbles', { puddles: 0.5, puddleSize: 2 });
    for (const { r, of } of [small, big]) {
      expect(of('mix-material')[0].params.mirrors).toBe(true);
      expect(of('texture-noise')).toHaveLength(1);
      expect(r.text).not.toMatch(/without puddles/);
      const shore = of('levels')[0].params as { inBlack: number; inWhite: number };
      expect(shore.inWhite - shore.inBlack).toBeGreaterThan(0.05);
    }
    // laid stones fill from the joints; a ground of small grain keeps plain puddles
    expect(small.of('mix-material')[0].params.fill).toBe(1);
    expect((await road('concrete', { puddles: 0.5 })).of('mix-material')[0].params.fill ?? 0).toBe(0);
    // puddles per tile x tiles per scene unit: more of them per unit of ground when they are small
    const per = (s: typeof small) => (s.of('texture-noise')[0].params.scale as number) * (s.of('material').find((n) => n.params.roughness !== undefined)!.params.mapScale as number);
    expect(per(small)).toBeGreaterThan(per(big) * 2);
  });

  it('wet asphalt gets the same in place of its speckled own; puddles 0 gives none', async () => {
    const { of } = await road('wet-asphalt');
    expect(of('mix-material')).toHaveLength(1);
    expect((await road('cobbles', { puddles: 0 })).of('mix-material')).toHaveLength(0);
  });
});

describe('make_scene: copies that vary looks', () => {
  const street = (colors: Record<string, unknown[]>): SceneInput => ({
    parts: { houses: { parts: { walls: { recipe: 'box 4 6 4 | at 0 3 0' }, windows: { recipe: 'box 2 1 0.1 | at 0 3 2.1' } }, copies: { row: 12, step: [6, 0, 0], vary: { colors: colors as never } } } },
  });

  it('makes the thing once per choice and lets the array pick, a repeated look more often', async () => {
    const r = await makeScene(ctx, street({ windows: ['glowing warm', 'dark glass', 'dark glass'], walls: ['#c0392b', '#f3d9b1'] }));
    if (!r.ok) throw new Error(r.errors.join('\n'));
    const array = r.build.graph.nodes.find((n) => n.type === 'model-array')!;
    expect(r.build.graph.edges.filter((e) => e.to.node === array.id)).toHaveLength(3);
    expect(array.params.order).toBe('random');
    expect(array.params.palette).toMatch(/^walls: #c0392b, #f3d9b1$/);
    const models = r.build.graph.nodes.filter((n) => n.type === 'material').map((n) => n.params.model);
    expect(models).toContain('emissive');
    expect(models).toContain('glass');
    expect(r.text).toMatch(/houses: \d+ x/);
  });

  it('says which part name or look is wrong', async () => {
    const r = await makeScene(ctx, street({ window: ['dark glass'], walls: ['shiny lava'] }));
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.errors.join('\n')).toMatch(/unknown look "shiny lava"[\s\S]*no part is called window/);
  });
});
