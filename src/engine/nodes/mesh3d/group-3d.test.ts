import { describe, expect, it } from 'vitest';
import { createGraph } from '../../graph';
import { lampsOf } from '../../lib/lights';
import { lightPart, liquidPart } from '../../lib/model-value';
import { applyPoint, movePart, turn4 } from '../../lib/place-parts';
import { harness } from '../../testing';
import type { Edge, GraphDoc, ModelValue, NodeInstance } from '../../types';
import group, { groupMatrix, type GroupParams } from './group-3d.node';

const params = (p: Partial<GroupParams> = {}): GroupParams => ({
  moveX: 0, moveY: 0, moveZ: 0, rotX: 0, rotY: 0, rotZ: 0, spinX: 0, spinY: 0, spinZ: 0, objectScale: 1,
  pivot: 'origin', atX: 0, atY: 0, atZ: 0, rollRadius: 0, rollAxis: 'x', distance: 0, ...p,
});
const near = (a: readonly number[], b: readonly number[]) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i], 4));

const node = (id: string, type: string, p: Record<string, unknown> = {}): NodeInstance => ({ id, type, x: 0, y: 0, params: p });
const wire = (n: number, from: string, fp: string, to: string, tp: string): Edge => ({ id: `e${n}`, from: { node: from, port: fp }, to: { node: to, port: tp } });
const cube = (id: string, p: Record<string, unknown> = {}) => node(id, 'object-3d', { shape: 'cube', rotX: 0, rotY: 0, spinY: 0, ...p });
const doc = (nodes: NodeInstance[], edges: Edge[]): GraphDoc => {
  const base = createGraph('t');
  return { ...base, project: { ...base.project, width: 96, height: 64, fps: 24, duration: 4, loop: true }, nodes, edges };
};
const at = (m: ModelValue, i: number) => m.parts[i].matrix.slice(12, 15);

describe('group-3d: the one transform', () => {
  it('turns and sizes about the pivot, then moves; a motion goes on top', () => {
    near(applyPoint(groupMatrix(params({ objectScale: 2, rotY: 90, moveY: 1 }), [1, 0, 0], 0, null), [2, 0, 0]), [1, 1, -2]);
    const m = groupMatrix(params({ moveX: 1 }), [0, 0, 0], 0, { kind: 'motion', pos: [0, 0, 5], rot: [0, 90, 0] });
    near(applyPoint(m, [0, 0, 1]), [2, 0, 5]);
  });

  it('spins in whole turns per loop about the pivot', () => {
    near(applyPoint(groupMatrix(params({ spinY: 1 }), [1, 0, 0], 0.25, null), [2, 0, 0]), [1, 0, -1]);
  });

  it('a rolling wheel\'s lowest point stands still on the ground, about X going +z and about Z going +x', () => {
    const r = 0.5;
    for (const [rollAxis, fwd] of [['x', 2], ['z', 0]] as const) {
      for (const d of [0, 0.3, 1.7]) {
        // the point of the wheel that touches the ground at distance d
        const deg = ((d / r) * 180) / Math.PI;
        const back = rollAxis === 'x' ? turn4(-deg, 0, 0) : turn4(0, 0, deg);
        const local = applyPoint(back, [0, -r, 0]).map((v, i) => v + (i === 1 ? r : 0));
        const world = (dist: number) => {
          const pos: [number, number, number] = [0, 0, 0];
          pos[fwd] = dist;
          return applyPoint(groupMatrix(params({ rollRadius: r, rollAxis, distance: dist }), [0, r, 0], 0, { kind: 'motion', pos, rot: [0, 0, 0] }), local);
        };
        expect(world(d)[1]).toBeCloseTo(0, 6);
        const step = 1e-3;
        const v = world(d + step).map((x, i) => (x - world(d)[i]) / step);
        expect(Math.hypot(...v)).toBeLessThan(0.01);
      }
    }
  });

  it('moves lamps and liquids too', () => {
    const lamp = lightPart({ kind: 'point', pos: [0, 1, 0], dir: [0, -1, 0], color: [1, 1, 1], reach: 5, coneCos: [1, 0], size: 0.1, width: 0, height: 0, right: [1, 0, 0], up: [0, 0, 1], shadows: false }, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
    const m = groupMatrix(params({ moveX: 3, objectScale: 2 }), [0, 0, 0], 0, null);
    near(lampsOf([movePart(lamp, m)])[0].pos, [3, 2, 0]);
    const liquid = liquidPart({ positions: new Float32Array(0), spacing: 0.1, look: {} as never, box: { min: [0, 0, 0], max: [2, 2, 2] } }, [0, 0, 0]);
    // only a move: the middle of its box (1,1,1) goes to where the transform puts it
    near(movePart(liquid, m).matrix.slice(12, 15), [4, 1, 1]);
  });
});

describe('group-3d: the node', () => {
  it('moves its models as one, shares their meshes, and groups nest', async () => {
    const t = await harness();
    const g = doc(
      [cube('a', { posX: -1 }), cube('b', { posX: 1 }), node('g', 'group-3d', { moveY: 2 }), node('h', 'group-3d', { rotY: 90 })],
      [wire(1, 'a', 'model', 'g', 'models'), wire(2, 'b', 'model', 'g', 'models'), wire(3, 'g', 'model', 'h', 'models')],
    );
    const a = (await t.evalGraph(g, 'a', { port: 'model' })) as ModelValue;
    const inner = (await t.evalGraph(g, 'g', { port: 'model' })) as ModelValue;
    const outer = (await t.evalGraph(g, 'h', { port: 'model' })) as ModelValue;
    expect(inner.parts[0].mesh).toBe(a.parts[0].mesh);
    near(at(inner, 0), [-1, 2, 0]);
    near(at(outer, 0), [0, 2, 1]);
    near(at(outer, 1), [0, 2, -1]);
  });

  it('Middle of the group turns about what is wired in', async () => {
    const t = await harness();
    const g = doc([cube('a', { posX: 2 }), cube('b', { posX: 4 }), node('g', 'group-3d', { pivot: 'middle', rotY: 180 })], [wire(1, 'a', 'model', 'g', 'models'), wire(2, 'b', 'model', 'g', 'models')]);
    const m = (await t.evalGraph(g, 'g', { port: 'model' })) as ModelValue;
    near(at(m, 0), [4, 0, 0]);
    near(at(m, 1), [2, 0, 0]);
  });

  it('rides Follow Path through its Motion input and rolls by its Distance', async () => {
    const t = await harness();
    const g = doc(
      [
        cube('a'),
        node('p', 'path-3d', {}),
        node('f', 'follow-path', {}),
        node('g', 'group-3d', { rollRadius: 1 }),
      ],
      [wire(1, 'a', 'model', 'g', 'models'), wire(2, 'p', 'path', 'f', 'path'), wire(3, 'f', 'motion', 'g', 'motion'), wire(4, 'f', 'distance', 'g', 'distance')],
    );
    const m0 = (await t.evalGraph(g, 'g', { port: 'model', seconds: 0 })) as ModelValue;
    const m1 = (await t.evalGraph(g, 'g', { port: 'model', seconds: 1 })) as ModelValue;
    expect(at(m0, 0)).not.toEqual(at(m1, 0));
  });

  it('says what it is missing', () => {
    expect(group.summary!({} as never, new Set())).toBe('Wire 3D Models into Models');
    expect(group.guide!.steps.length).toBeLessThanOrEqual(4);
  });
});

describe('group-3d: speckle', () => {
  it('puts its Speckle on every part, and none at 0', async () => {
    const run = async (speckle: number) => {
      const t = await harness();
      const g = doc([cube('a'), node('g', 'group-3d', { speckle, speckleSize: 0.05 })], [wire(1, 'a', 'model', 'g', 'models')]);
      return (await t.evalGraph(g, 'g', { port: 'model' })) as ModelValue;
    };
    expect((await run(0.5)).parts[0].speckle).toEqual({ amount: 0.5, size: 0.05 });
    expect((await run(0)).parts[0].speckle).toBeUndefined();
  });
});
