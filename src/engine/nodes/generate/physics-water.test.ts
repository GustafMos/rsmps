import { describe, expect, it } from 'vitest';
import { createGraph } from '../../graph';
import { clearRuns } from '../../lib/physics/sim';
import { harness } from '../../testing';
import type { GraphDoc, MotionValue } from '../../types';

/** Physics with a Water wired in: floats things, floor at the water's bottom, carries the water and the splash on each Motion wire. */
let shared: ReturnType<typeof harness> | null = null;
const H = () => (shared ??= harness());
const T = { timeout: 180_000 };
const proj = { width: 64, height: 64, fps: 30, loop: false, duration: 10 };
const graph = (withWater: boolean, floor = 'auto'): GraphDoc => {
  const g = createGraph('t');
  const nodes = [
    { id: 'p', type: 'physics', x: 0, y: 0, params: { floor, bodies: [{ shape: 'sphere', size: [0.5, 1, 1], pos: [0, 2, 0] }] } },
    { id: 'w', type: 'water-surface', x: 0, y: 0, params: { preset: 'lake', level: -1, depth: 3, speed: 0, waveHeight: 0 } },
  ];
  return { ...g, project: { ...g.project, ...proj }, nodes, edges: withWater ? [{ id: 'e1', from: { node: 'w', port: 'water' }, to: { node: 'p', port: 'water' } }] : [] };
};
const motion = async (g: GraphDoc, s: number) => (await (await H()).evalGraph(g, 'p', { seconds: s, port: 'motion1' })) as MotionValue;

describe('physics node with water', () => {
  it('without water the ball rests on the automatic floor (-1); with water it floats near the level instead, floor at the bottom', T, async () => {
    clearRuns();
    const dry = await motion(graph(false), 4);
    const wet = await motion(graph(true), 4);
    expect(dry.pos[1]).toBeCloseTo(-0.5, 1);
    expect(dry.water).toBeUndefined();
    // the ball (radius 0.5) floats with about 60 % under the level -1: its centre is a little below the level, far above the bottom at -4
    expect(wet.pos[1]).toBeGreaterThan(-1.4);
    expect(wet.pos[1]).toBeLessThan(-0.7);
  });

  it('the Motion wire carries the water unchanged and the splash: none before the touch, then a growing time', T, async () => {
    clearRuns();
    const g = graph(true);
    const early = await motion(g, 0.05);
    expect(early.water?.kind).toBe('water');
    expect(early.water?.level).toBe(-1);
    expect(early.splash?.t).toBeNull();
    // falls 2.5 - 0.5 radius = 2 above the surface: touches at about 0.65 s
    const a = await motion(g, 1.0);
    const b = await motion(g, 1.5);
    expect(a.splash?.t).not.toBeNull();
    expect(b.splash!.t! - a.splash!.t!).toBeCloseTo(0.5, 1);
    expect(a.splash!.strength).toBeGreaterThan(0.5);
  });

  it('is the same every time: scrubbing back and forth gives the same position', T, async () => {
    clearRuns();
    const g = graph(true);
    const first = await motion(g, 3);
    await motion(g, 1);
    const again = await motion(g, 3);
    expect(again.pos).toEqual(first.pos);
    clearRuns();
    expect((await motion(g, 3)).pos).toEqual(first.pos);
  });
});
