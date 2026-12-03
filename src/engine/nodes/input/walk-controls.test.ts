import { describe, expect, it } from 'vitest';
import { harness } from '../../testing';
import type { CameraValue } from '../../types';
import { cameraAngles, walkCamera, WALK_ZERO } from '../../lib/walk';
import { addNode, connect, createGraph } from '../../graph';
import { Registry } from '../../define';
import { registerBuiltins } from '..';
import { walkAround, walkNodeOf } from '../../lib/ar-setup';

const cam = (position: [number, number, number], target: [number, number, number], extra: Partial<CameraValue> = {}): CameraValue => ({
  kind: 'camera', projection: 'perspective', fov: 50, orthoSize: 2.8, position, target, roll: 0, shift: [0, 0], ...extra,
});
const run = async (params: Record<string, unknown>, camera?: CameraValue) => {
  const t = await harness([]);
  return (await t.run('walk-controls', params, (camera ? { camera } : {}) as never, { seconds: 0 })).camera as CameraValue;
};

describe('walk-controls camera', () => {
  it('with no input camera and no walking it gives the default camera', async () => {
    const c = await run({});
    expect(c.kind).toBe('camera');
    expect(c.position).toEqual([0, 0, -4.5]);
    expect(c.target[0]).toBeCloseTo(0, 9);
    expect(c.target[2]).toBeCloseTo(0, 9);
  });

  it('moves the input camera by the offset and keeps its direction, distance, lens and roll', async () => {
    const base = cam([1, 2, 3], [1, 2, 8], { fov: 70, roll: 12 });
    const c = await run({ moveX: 0.5, moveY: -1, moveZ: 2 }, base);
    expect(c.position).toEqual([1.5, 1, 5]);
    expect(c.target[0]).toBeCloseTo(1.5, 9);
    expect(c.target[1]).toBeCloseTo(1, 9);
    expect(c.target[2]).toBeCloseTo(10, 9);
    expect(c.fov).toBe(70);
    expect(c.roll).toBe(12);
  });

  it('turn is added to the input camera heading (positive turns right, towards +x for a camera facing +z)', async () => {
    const c = await run({ turn: 90 }, cam([0, 0, 0], [0, 0, 2]));
    expect(c.target[0]).toBeCloseTo(2, 9);
    expect(c.target[2]).toBeCloseTo(0, 9);
    const a = cameraAngles({ position: [0, 0, 0], target: c.target });
    expect(a.yaw).toBeCloseTo(90, 6);
  });

  it('turn is relative to where the input camera already faces', () => {
    const c = walkCamera(cam([0, 0, 0], [1, 0, 0]), { ...WALK_ZERO, turn: 90 }); // faces +x, turns right to -z
    expect(c.target[0]).toBeCloseTo(0, 9);
    expect(c.target[2]).toBeCloseTo(-1, 9);
  });

  it('look up raises the view and is held within 89 degrees', async () => {
    const up = await run({ lookUp: 45 }, cam([0, 0, 0], [0, 0, 1]));
    expect(up.target[1]).toBeCloseTo(Math.sin(Math.PI / 4), 9);
    const way = walkCamera(cam([0, 0, 0], [0, 0, 1]), { ...WALK_ZERO, lookUp: 500 });
    expect(cameraAngles(way).pitch).toBeCloseTo(89, 6);
    const down = walkCamera(cam([0, 0, 0], [0, 1, 1]), { ...WALK_ZERO, lookUp: -500 }); // already looking up 45
    expect(cameraAngles(down).pitch).toBeCloseTo(-89, 6);
  });

  it('a camera that looks at its own position still gives a usable view', () => {
    const c = walkCamera(cam([0, 0, 0], [0, 0, 0]), { ...WALK_ZERO, moveZ: 1 });
    expect(c.position).toEqual([0, 0, 1]);
    expect(Math.hypot(c.target[0] - c.position[0], c.target[1] - c.position[1], c.target[2] - c.position[2])).toBeCloseTo(1, 9);
  });

  it('has a summary that says where you are and the keys', async () => {
    const t = await harness([]);
    const def = t.registry.get('walk-controls')!;
    const defaults = Object.fromEntries(Object.entries(def.params as Record<string, { default: unknown }>).map(([k, v]) => [k, v.default]));
    expect(def.summary!(defaults as never)).toContain('W A S D');
    expect(def.summary!(defaults as never)).toContain('at the start');
    expect(def.summary!({ ...defaults, moveZ: 1.25 } as never)).toContain('moved 1.3 units');
  });
});

describe('walkAround (one-step setup)', () => {
  const reg = new Registry();
  registerBuiltins(reg);

  it('puts a Walk Controls node between the splat and its old camera, with real wires', () => {
    let g = createGraph('t');
    const c = addNode(g, reg, 'camera', { x: 0, y: 0 });
    const s = addNode(c.graph, reg, 'splat-3d', { x: 400, y: 0 });
    g = connect(s.graph, reg, { node: c.node.id, port: 'camera' }, { node: s.node.id, port: 'camera' });
    const r = walkAround(g, reg, s.node.id);
    expect(r.created).toBe(true);
    const into = r.graph.edges.find((e) => e.to.node === s.node.id && e.to.port === 'camera')!;
    expect(into.from.node).toBe(r.walkId);
    expect(r.graph.edges.some((e) => e.from.node === c.node.id && e.to.node === r.walkId && e.to.port === 'camera')).toBe(true);
    expect(r.graph.edges.filter((e) => e.to.node === s.node.id && e.to.port === 'camera')).toHaveLength(1);
    expect(walkNodeOf(r.graph, s.node.id)?.id).toBe(r.walkId);
  });

  it('works with no camera at all, and does nothing when a Walk Controls node is already wired', () => {
    const s = addNode(createGraph('t'), reg, 'splat-3d', { x: 400, y: 0 });
    const r = walkAround(s.graph, reg, s.node.id);
    expect(r.created).toBe(true);
    expect(r.graph.nodes.filter((n) => n.type === 'walk-controls')).toHaveLength(1);
    const again = walkAround(r.graph, reg, s.node.id);
    expect(again.created).toBe(false);
    expect(again.graph).toBe(r.graph);
    expect(again.walkId).toBe(r.walkId);
  });
});
