import { describe, expect, it } from 'vitest';
import { addNode, connect, createGraph } from '../graph';
import { clearPointsRuns } from '../lib/points-sim/run';
import { harness } from '../testing';
import type { GraphDoc } from '../types';

/**
 * Bug "caching in the wrong order, playback jumps back and forth": a frame must look the same however it was reached (played in
 * order, scrubbed, shuffled, or rendered while another frame is being rendered, like the player plus the background fill).
 */
const FPS = 10;
const FRAMES = 12;

async function build() {
  const t = await harness();
  let g = createGraph('order');
  g.project = { ...g.project, width: 64, height: 64, fps: FPS, duration: FRAMES / FPS, loop: true };
  const a = addNode(g, t.registry, 'simulate-points', { x: 0, y: 0 }, { born: 'start', amount: 300, maxPoints: 1000, life: 50, speed: 3, randomSpeed: 1, size: 0.05 });
  const b = addNode(a.graph, t.registry, 'draw-points', { x: 0, y: 0 }, {});
  g = connect(b.graph, t.registry, { node: a.node.id, port: 'points' }, { node: b.node.id, port: 'points' });
  return { t, g: g as GraphDoc, out: b.node.id };
}

async function shot(t: Awaited<ReturnType<typeof build>>['t'], g: GraphDoc, out: string, f: number): Promise<string> {
  const r = await t.engine.evaluate({ graph: g, node: out, seconds: f / FPS });
  if (r.errors.size) throw new Error([...r.errors.values()].join(';'));
  const px = await t.pixels(r.value as never);
  let h = 0;
  for (let i = 0; i < px.data.length; i++) h = (Math.imul(h, 31) + px.data[i]) | 0;
  return `${h}`;
}

describe('points frames do not depend on the order they are asked for', () => {
  it('shuffled and overlapping evaluations give the same picture per frame as playing in order', { timeout: 240_000 }, async () => {
    const { t, g, out } = await build();
    const ref: string[] = [];
    for (let f = 0; f < FRAMES; f++) ref.push(await shot(t, g, out, f));
    expect(new Set(ref).size).toBeGreaterThan(FRAMES / 2); // the frames really differ
    clearPointsRuns(t.gpu.device);
    const order = [7, 2, 11, 0, 5, 9, 1, 10, 3, 6, 4, 8];
    for (const f of order) expect(await shot(t, g, out, f), `shuffled frame ${f}`).toBe(ref[f]);
    clearPointsRuns(t.gpu.device);
    // overlapping: the player and a background fill ask at once
    const got = await Promise.all(order.map((f) => shot(t, g, out, f)));
    order.forEach((f, i) => expect(got[i], `overlapping frame ${f}`).toBe(ref[f]));
    // a second pass, now partly cached
    for (const f of [...order].reverse()) expect(await shot(t, g, out, f), `again frame ${f}`).toBe(ref[f]);
    clearPointsRuns(t.gpu.device);
  });
});
