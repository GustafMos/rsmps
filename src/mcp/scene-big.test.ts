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
