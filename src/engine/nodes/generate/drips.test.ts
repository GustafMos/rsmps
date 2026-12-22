/** Drip Trail: drops let go from where the point was, fall onto the surface, stay, and pool under a still point. */
import { describe, expect, it } from 'vitest';
import { dripParts, dripTimes, type DripSettings } from '../../lib/drips';
import { flatMesh } from '../../lib/flat-mesh';
import { groundOf } from '../../lib/ground-of';
import { addNode, createGraph } from '../../graph';
import { harness } from '../../testing';
import type { ModelValue, Vec3 } from '../../types';

const S: DripSettings = { every: 0.5, irregular: 0.6, rateStart: 1, rateEnd: 1, drop: 0.03, stain: 0.1, spread: 0, soak: 0.5, pool: 0.7, gravity: 9.8, floor: 0, color: [0.4, 0, 0, 1], start: 0, stop: 0, seed: 1 };
/** A slope rising 0.2 m per metre along x. */
const slope = groundOf([{ mesh: flatMesh([-10, -2, -10, 10, 2, -10, 10, 2, 10, -10, -2, 10], [0, 2, 1, 0, 3, 2]), matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] }]);
const falls = (now: number, at: (t: number) => Vec3, s = S) => dripTimes(s, now).map((t, k) => ({ k, t, from: at(t) }));

describe('drip trail', () => {
  it('lets drops go at uneven times that do not depend on when it is asked, and stops at Stop', () => {
    const a = dripTimes(S, 5), b = dripTimes(S, 10);
    expect(b.slice(0, a.length)).toEqual(a);
    const gaps = b.slice(1).map((t, i) => t - b[i]);
    expect(Math.max(...gaps) - Math.min(...gaps)).toBeGreaterThan(0.1);
    expect(dripTimes({ ...S, stop: 2 }, 10).every((t) => t <= 2)).toBe(true);
    expect(dripTimes({ ...S, rateEnd: 4, stop: 20 }, 20).length).toBeGreaterThan(dripTimes({ ...S, stop: 20 }, 20).length * 1.5);
  });

  it('lands each drop on the surface under the place it let go, and keeps it there', () => {
    const at = (t: number): Vec3 => [t, 2, 0];
    const marks = (now: number) => dripParts(S, falls(now, at), slope, now);
    const early = marks(4), late = marks(8);
    const place = (m: number[]) => [m[12], m[13], m[14]];
    const landed = early.filter((p) => p.mesh.bounds.max[1] === 0);
    expect(landed.length).toBeGreaterThan(3);
    for (const p of landed) {
      const [x, y] = place(p.matrix);
      expect(y - 0.2 * x).toBeGreaterThan(0);
      expect(y - 0.2 * x).toBeLessThan(0.02);
      expect(late.some((q) => Math.abs(q.matrix[12] - x) < 1e-9)).toBe(true);
    }
  });

  it('joins the marks under a still point into one pool that is no wider than its limit', () => {
    const still = dripParts(S, falls(120, () => [0, 1, 0]), null, 120).filter((p) => p.mesh.vertexCount > 20);
    expect(still).toHaveLength(1);
    const b = still[0].mesh.bounds;
    expect(b.max[0] - b.min[0]).toBeGreaterThan(0.3);
    expect(b.max[0] - b.min[0]).toBeLessThan(0.7 * 1.4);
  });

  it('gives a model with nothing wired, the same whenever it is drawn', { timeout: 120_000 }, async () => {
    const t = await harness();
    let g = createGraph('t');
    const node = addNode(g, t.registry, 'drips', { x: 0, y: 0 });
    g = node.graph;
    const at = async (seconds: number) => ((await t.evalGraph(g, node.node.id, { port: 'model', seconds })) as ModelValue).parts.map((p) => p.matrix);
    const a = await at(6);
    expect(a.length).toBeGreaterThan(0);
    await at(2);
    expect(await at(6)).toEqual(a);
  });
});
