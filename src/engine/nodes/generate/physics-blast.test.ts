import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createGraph } from '../../graph';
import { clearRuns } from '../../lib/physics/sim';
import { harness } from '../../testing';
import type { BlastValue, GraphDoc, MotionValue } from '../../types';

const pick = vi.hoisted(() => ({ calls: 0 }));
vi.mock('../../lib/gas/node-run', async (orig) => {
  const m = await orig<typeof import('../../lib/gas/node-run')>();
  return { ...m, pickField: (...a: Parameters<typeof m.pickField>) => (pick.calls++, m.pickField(...a)) };
});

/** Explosion 3D wired into Physics: a push at "Go off at" for bodies near the centre, nothing else. */
let shared: ReturnType<typeof harness> | null = null;
const H = () => (shared ??= harness());
const T = { timeout: 180_000 };
const proj = { width: 64, height: 64, fps: 30, loop: false, duration: 6 };
const graph = (wired: boolean, xs = [1, 4]): GraphDoc => {
  const g = createGraph('t');
  const nodes = [
    { id: 'p', type: 'physics', x: 0, y: 0, params: { floor: 'off', gravity: 0, bodies: xs.map((x) => ({ shape: 'sphere', size: [0.3, 1, 1], pos: [x, 0, 0] })) } },
    { id: 'b', type: 'explosion-3d', x: 0, y: 0, params: { goOffAt: 1, size: 1, power: 1, positionX: 0, positionY: 0, positionZ: 0 } },
  ];
  return { ...g, project: { ...g.project, ...proj }, nodes, edges: wired ? [{ id: 'e1', from: { node: 'b', port: 'blast' }, to: { node: 'p', port: 'blast' } }] : [] };
};
const motion = async (g: GraphDoc, s: number, port = 'motion1') => (await (await H()).evalGraph(g, 'p', { seconds: s, port })) as MotionValue;

beforeEach(() => clearRuns());

describe('physics node with an explosion', () => {
  it('a ball 1 unit from the centre rests before it goes off and moves away after', T, async () => {
    const g = graph(true);
    const before = await motion(g, 0.9);
    expect(before.pos[0]).toBeCloseTo(1, 3);
    expect(before.pos[1]).toBeCloseTo(0, 3);
    const at = await motion(g, 1.0);
    expect(at.pos[0]).toBeCloseTo(1, 3);
    const after = await motion(g, 2.0);
    expect(after.pos[0]).toBeGreaterThan(2);
    expect(after.pos[1]).toBeGreaterThan(0.2); // thrown a little upward too
  });

  it('a ball outside the radius never moves', T, async () => {
    const g = graph(true);
    for (const s of [0.5, 1.2, 3, 5.5]) {
      const m = await motion(g, s, 'motion2');
      expect(m.pos).toEqual([4, 0, 0]);
    }
  });

  it('gives the same numbers on a second run and after scrubbing back', T, async () => {
    const g = graph(true);
    const first = await motion(g, 3);
    await motion(g, 1.5);
    expect((await motion(g, 3)).pos).toEqual(first.pos);
    clearRuns();
    expect((await motion(g, 3)).pos).toEqual(first.pos);
  });

  it('with no blast wire the ball stays where it was put', T, async () => {
    const m = await motion(graph(false), 3);
    expect(m.pos).toEqual([1, 0, 0]);
  });

  it('pulling only the blast from Explosion 3D gives the value and never steps the gas', T, async () => {
    const t = await H();
    pick.calls = 0;
    const v = (await t.evalGraph(graph(true), 'b', { seconds: 2, port: 'blast' })) as unknown as BlastValue;
    expect(v).toEqual({ kind: 'blast', center: [0, 0, 0], at: 1, radius: 2.5, speed: 8 });
    expect(pick.calls).toBe(0);
    await motion(graph(true), 2);
    expect(pick.calls).toBe(0);
    await t.evalGraph(graph(true), 'b', { seconds: 2, port: 'image' });
    expect(pick.calls).toBeGreaterThan(0);
  });

  it('Push scales the speed, rounded to 3 decimals', T, async () => {
    const g = graph(true);
    g.nodes[1].params = { ...g.nodes[1].params, size: 1.3333, power: 1.5, push: 0.5, goOffAt: 0.12345 };
    const v = (await (await H()).evalGraph(g, 'b', { seconds: 0, port: 'blast' })) as unknown as BlastValue;
    expect(v.radius).toBe(3.333);
    expect(v.speed).toBe(6);
    expect(v.at).toBe(0.123);
  });
});
