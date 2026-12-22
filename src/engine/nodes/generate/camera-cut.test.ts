import { describe, expect, it } from 'vitest';
import { createGraph } from '../../graph';
import { parseCuts, sameShot, shotAt, shotStart } from '../../lib/shot-cuts';
import { harness } from '../../testing';
import type { Edge, GraphDoc, ImageValue, NodeInstance } from '../../types';

describe('shot list', () => {
  it('reads names, numbers and bare times', () => {
    expect(parseCuts('0 wide, 7 feet\n12 behind\n14 wide', 3, 20, 10).map((c) => [c.frame, c.camera])).toEqual([[0, 0], [70, 1], [120, 2], [140, 0]]);
    expect(parseCuts('0 2\n3 1', 2, 6, 10).map((c) => c.camera)).toEqual([1, 0]);
    expect(parseCuts('0\n2\n4', 2, 6, 10).map((c) => c.camera)).toEqual([0, 1, 0]);
  });
  it('splits evenly when empty', () => {
    expect(parseCuts('', 3, 6, 10).map((c) => [c.frame, c.camera])).toEqual([[0, 0], [20, 1], [40, 2]]);
  });
  it('knows which frames share a shot', () => {
    const cuts = parseCuts('', 3, 6, 10);
    expect([shotAt(cuts, 19), shotAt(cuts, 20)]).toEqual([0, 1]);
    expect(sameShot([20, 40], 19, 20)).toBe(false);
    expect(sameShot([20, 40], 20, 39)).toBe(true);
    expect(shotStart([20, 40], 39)).toBe(20);
  });
});

const node = (id: string, type: string, params: Record<string, unknown> = {}): NodeInstance => ({ id, type, x: 0, y: 0, params });
const wire = (n: number, from: string, fp: string, to: string, tp: string): Edge => ({ id: `e${n}`, from: { node: from, port: fp }, to: { node: to, port: tp } });

/** A cube seen from two sides, cut at 1 s, then `tail` behind the 3D Scene. */
const doc = (tail: string, params: Record<string, unknown>, cut: Record<string, unknown> = {}): GraphDoc => {
  const base = createGraph('t');
  return {
    ...base,
    project: { ...base.project, width: 64, height: 64, fps: 10, duration: 2, loop: false },
    nodes: [
      node('c', 'object-3d', { shape: 'cube', objectScale: 1.4, rotY: 30 }),
      node('a', 'camera', { rig: 'orbit', azimuth: 0, elevation: 10, distance: 6 }),
      node('b', 'camera', { rig: 'orbit', azimuth: 40, elevation: 70, distance: 9 }),
      node('k', 'camera-cut', { cuts: '0 1, 1 2', ...cut }),
      node('s', 'scene-3d', {}),
      node('t', tail, params),
    ],
    edges: [wire(1, 'c', 'model', 's', 'models'), wire(2, 'a', 'camera', 'k', 'cameras'), wire(3, 'b', 'camera', 'k', 'cameras'), wire(4, 'k', 'camera', 's', 'camera'), wire(5, 's', 'image', 't', 'image')],
  };
};

describe('Camera Cut in the engine', () => {
  let shared: ReturnType<typeof harness> | null = null;
  const draw = async (graph: GraphDoc, at: string, frame: number) => {
    const t = await (shared ??= harness());
    const r = await t.engine.evaluate({ graph, node: at, port: 'image', seconds: frame / 10, item: 0, itemCount: 1, proxy: 1, quality: 'final' });
    expect([...r.errors]).toEqual([]);
    return (await t.pixels(r.value as ImageValue)).data;
  };
  const far = (a: Uint8ClampedArray, b: Uint8ClampedArray) => a.reduce((n, v, i) => n + (Math.abs(v - b[i]) > 8 ? 1 : 0), 0);

  it('switches camera, and echo, frame blend and motion blur do not mix across the cut', async () => {
    const tails: [string, Record<string, unknown>][] = [
      ['echo', { count: 3, spacing: 0.1, decay: 0.9 }],
      ['frame-blend', { radius: 2 }],
      ['motion-blur', { method: 'exact', shutter: 720, samples: 8 }],
    ];
    const graph = doc('echo', { count: 0 });
    const before = await draw(graph, 's', 9);
    const after = await draw(graph, 's', 10);
    expect(far(before, after)).toBeGreaterThan(200);
    // the picture holds still inside a shot, so the first frame of the new shot must come out untouched
    for (const [type, params] of tails) expect(far(await draw(doc(type, params), 't', 10), after), type).toBe(0);
    // with a blend the cameras glide, so there is nothing to keep apart
    expect(far(await draw(doc('echo', tails[0][1], { blend: 1 }), 't', 10), after)).toBeGreaterThan(100);
  }, 180_000);
});
