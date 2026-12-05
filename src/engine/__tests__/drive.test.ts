import { describe, expect, it } from 'vitest';
import { numberEngine } from './no-gpu';
import { addNode, createGraph } from '../graph';
import type { GraphDoc, MotionValue, VectorValue } from '../types';
import { stepCar, type CarState } from '../nodes/input/drive.node';

const FPS = 20;

async function car(base: Record<string, unknown> = {}) {
  const t = numberEngine();
  let graph: GraphDoc = createGraph('drive');
  graph.project = { ...graph.project, fps: FPS };
  const added = addNode(graph, t.registry, 'drive', { x: 0, y: 0 }, base);
  graph = added.graph;
  const id = added.node.id;
  const at = async (frame: number, controls: Record<string, number> = {}) => {
    const g = { ...graph, nodes: graph.nodes.map((n) => (n.id === id ? { ...n, params: { ...n.params, ...controls } } : n)) };
    const r = await t.engine.evaluate({ graph: g, node: id, port: 'motion', seconds: frame / FPS });
    if (r.errors.size) throw new Error([...r.errors.values()].join());
    return r.value as MotionValue;
  };
  const drive = async (frames: number, controls: Record<string, number>, from = 0) => {
    let m = await at(from, controls);
    for (let f = from + 1; f <= from + frames; f++) m = await at(f, controls);
    return m;
  };
  return { at, drive, t };
}

describe('drive', () => {
  it('gas moves the car forward, away from the camera', async () => {
    const { drive } = await car();
    const m = await drive(20, { gas: 1 });
    expect(m.pos[2]).toBeGreaterThan(5);
    expect(Math.abs(m.pos[0])).toBeLessThan(1e-6);
  });

  it('steering right turns the nose right (toward +x) while moving', async () => {
    const { drive } = await car();
    const m = await drive(30, { gas: 1, steer: 1 });
    expect(m.rot[1]).toBeGreaterThan(20);
    expect(m.pos[0]).toBeGreaterThan(1);
  });

  it('does not turn in place', async () => {
    const { drive } = await car();
    const m = await drive(20, { gas: 0, steer: 1 });
    expect(m.rot[1]).toBe(0);
    expect(m.pos).toEqual([0, 0, 0]);
  });

  it('never goes faster than the top speed', async () => {
    const { drive } = await car({ topSpeed: 8 });
    const m0 = await drive(100, { gas: 1 });
    const m1 = await drive(10, { gas: 1 }, 101);
    expect((m1.pos[2] - m0.pos[2]) / (11 / FPS)).toBeLessThanOrEqual(8 + 1e-6);
    expect((m1.pos[2] - m0.pos[2]) / (11 / FPS)).toBeGreaterThan(7.9);
  });

  it('going back to the start (or Stop) puts the car at its start with no speed', async () => {
    const { drive, at, t } = await car({ startX: 3, startZ: 2, startHeading: 90 });
    await drive(20, { gas: 1 });
    const back = await at(0, { gas: 1 });
    expect(back.pos).toEqual([3, 0, 2]);
    expect(back.rot[1]).toBe(90);
    await drive(10, { gas: 1 }, 1);
    t.engine.resetState();
    const again = await at(11, { gas: 0 });
    expect(again.pos).toEqual([3, 0, 2]);
  });

  it('low grip drifts: the car keeps sliding the old way after the nose turns', () => {
    const base: CarState = { x: 0, z: 0, heading: 0, vx: 0, vz: 10 };
    const set = { steer: 1, gas: 1, topSpeed: 14, acceleration: 10, turning: 120, braking: 25, reverseSpeed: 5 };
    const rails = stepCar({ ...base, heading: 0 }, { ...set, grip: 1 }, 0.1);
    const drift = stepCar({ ...base, heading: 0 }, { ...set, grip: 0.1 }, 0.1);
    expect(rails.vx).toBeGreaterThan(drift.vx);
  });

  it('Position output is a finite vector with the car at its height', async () => {
    const { t } = await car({ advOut: true, height: -0.5, startX: 1 });
    const g = addNode(createGraph('p'), t.registry, 'drive', { x: 0, y: 0 }, { height: -0.5, startX: 1 });
    const r = await t.engine.evaluate({ graph: g.graph, node: g.node.id, port: 'position', seconds: 0 });
    expect(r.value as VectorValue).toEqual([1, -0.5, 0]);
  });
});
