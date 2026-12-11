/**
 * Simulate Materials far behind the frame asked for (Play pressed while Fill is behind, a scrub ahead, a project opened mid-timeline):
 * a live evaluation steps one piece, returns the newest finished frame and says it is provisional; an export steps all the way.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { addNode, createGraph } from '../../graph';
import { pointsOnCpu } from '../../lib/points-gpu';
import { clearPointsRuns } from '../../lib/points-sim/run';
import { liveWork, LIVE_WORK_BUDGET } from '../../lib/mpm/pace';
import { harness } from '../../testing';
import type { PointsValue } from '../../types';

afterEach(() => {
  liveWork.budget = LIVE_WORK_BUDGET;
});

async function setup() {
  const t = await harness();
  const a = addNode(createGraph('catch-up'), t.registry, 'simulate-materials', { x: 0, y: 0 }, { detail: 'draft' });
  const graph = { ...a.graph, project: { ...a.graph.project, fps: 30, duration: 2, loop: false } };
  const at = async (frame: number, quality: 'preview' | 'final' = 'preview') => {
    const r = await t.engine.evaluate({ graph, node: a.node.id, port: 'points', seconds: frame / 30, quality });
    const v = r.value as PointsValue;
    const cpu = await pointsOnCpu(t.gpu.facade(), v);
    return { note: r.provisional?.get(a.node.id), provisional: r.provisional, errors: r.errors, P: Float32Array.from(cpu.P) };
  };
  return { t, at, id: a.node.id };
}

describe('simulate-materials catching up', () => {
  it('a live evaluation far behind steps one piece, says so, and is never remembered; the last piece is a normal result', async () => {
    const { t, at } = await setup();
    liveWork.budget = 1; // one frame an evaluation
    const notes: string[] = [];
    let last = await at(5);
    for (let i = 0; i < 8 && last.provisional; i++) {
      notes.push(last.note!);
      last = await at(5); // the same frame asked again: it must go on, not return what it showed before
    }
    expect(notes).toEqual(['Catching up · frame 1 of 5', 'Catching up · frame 2 of 5', 'Catching up · frame 3 of 5', 'Catching up · frame 4 of 5']);
    expect(last.provisional).toBeUndefined();
    expect(last.errors.size).toBe(0);
    const piecewise = last.P;
    // the finished frame is remembered like any other (asked again it is the same without stepping)
    expect((await at(5)).provisional).toBeUndefined();

    // the same frame in one go (an export steps all the way, whatever the live budget): the same bytes
    clearPointsRuns(t.gpu.device);
    const whole = await at(5, 'final');
    expect(whole.provisional).toBeUndefined();
    expect(Buffer.from(whole.P.buffer).equals(Buffer.from(piecewise.buffer))).toBe(true);
    clearPointsRuns(t.gpu.device);
  }, 300_000);

  it('a roomy budget reaches the frame in one evaluation (nothing provisional)', async () => {
    const { t, at } = await setup();
    const r = await at(4);
    expect(r.provisional).toBeUndefined();
    clearPointsRuns(t.gpu.device);
  }, 300_000);
});
