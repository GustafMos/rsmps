/** Spirit: a figure of stars rises from the body it leaves, turns upright, never burns to flat white, and hides behind near things. */
import { describe, expect, it } from 'vitest';
import { flatMesh } from '../../lib/flat-mesh';
import { shapeOf, spiritSprites, SPRITE, type SpiritSettings } from '../../lib/spirit';
import { addNode, createGraph } from '../../graph';
import { harness } from '../../testing';
import type { ImageValue, ModelValue } from '../../types';

const S: SpiritSettings = { start: 1, rise: 2, seconds: 4, color: [0.6, 0.8, 1], stars: 200, size: 0.05, twinkle: 0.5, drift: 0, ghosts: 0, fade: 0, glow: 0, seed: 1 };
const id = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
/** A thin post 2 long from the origin, standing or lying along x; its head part at the far end. */
const post = (lying: boolean): ModelValue => {
  const q = (name: string, a: number, b: number) => ({
    name,
    mesh: flatMesh(lying ? [a, 0, -0.05, b, 0, -0.05, b, 0, 0.05, a, 0, 0.05] : [-0.05, a, 0, 0.05, a, 0, 0.05, b, 0, -0.05, b, 0], [0, 1, 2, 0, 2, 3]),
    matrix: id,
  });
  return { kind: 'model', parts: [q('hips', 0, 1.6), q('head', 1.6, 2)] };
};
/** The middle and the spread of the stars (no trail: the first `count`). */
const spread = (sprites: Float32Array, count: number) => {
  const at = (r: number) => Array.from({ length: count }, (_, i) => sprites[i * SPRITE + r]);
  const size = (v: number[]) => Math.max(...v) - Math.min(...v);
  return { wide: size(at(0)), tall: size(at(1)), y: at(1).reduce((a, b) => a + b, 0) / count };
};

describe('spirit', () => {
  it('starts lying in the body and ends upright, higher up', () => {
    const shape = shapeOf(post(false), 200, 1), from = shapeOf(post(true), 200, 1);
    expect(shape.up[1]).toBeGreaterThan(0.99);
    expect(from.up[0]).toBeGreaterThan(0.99);
    expect(spiritSprites(shape, from, S, 0.5)).toHaveLength(0);
    const early = spread(spiritSprites(shape, from, S, 1.25), 200);
    expect(early.wide).toBeGreaterThan(1.5);
    expect(early.tall).toBeLessThan(0.5);
    const late = spread(spiritSprites(shape, from, S, 30), 200);
    expect(late.tall).toBeGreaterThan(1.8);
    expect(late.wide).toBeLessThan(0.3);
    expect(late.y).toBeGreaterThan(early.y + 1.5);
  });

  it('scatters at the end, and ghosts add fainter stars', () => {
    const shape = shapeOf(post(false), 200, 1);
    expect(spiritSprites(shape, null, { ...S, fade: 2 }, 9)).toHaveLength(0);
    expect(spiritSprites(shape, null, { ...S, ghosts: 3 }, 3).length).toBeGreaterThan(spiritSprites(shape, null, S, 3).length * 1.4);
  });

  it('draws over black with nothing wired, the same when drawn again', { timeout: 200_000 }, async () => {
    const t = await harness();
    let g = createGraph('t');
    g.project = { ...g.project, width: 160, height: 120, referenceSide: 120, fps: 24, duration: 8, loop: false };
    const n = addNode(g, t.registry, 'spirit', { x: 0, y: 0 });
    g = n.graph;
    const at = async (seconds: number) => t.pixels((await t.evalGraph(g, n.node.id, { port: 'image', seconds })) as ImageValue);
    const lit = (p: { data: ArrayLike<number> }) => Array.from(p.data).filter((v, i) => i % 4 === 0 && v > 40).length;
    const white = (p: { data: ArrayLike<number> }) => Array.from(p.data).filter((v, i) => i % 4 === 0 && v > 250).length;
    const a = await at(3);
    expect(lit(a)).toBeGreaterThan(100);
    expect(white(a)).toBeLessThan(lit(a) / 2);
    await at(1);
    expect(Buffer.from((await at(3)).data as never).equals(Buffer.from(a.data as never))).toBe(true);
  });
});
