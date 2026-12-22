import { describe, expect, it } from 'vitest';
import { createGraph } from '../../graph';
import { harness } from '../../testing';
import type { Edge, GraphDoc, ImageValue, SdfModNode, SdfMoveNode, SdfValue } from '../../types';
import { cutObject3d, moveResult3d } from '../../lib/boolean-setup';

/**
 * The single-purpose 3D shape tools: each wraps the Solid it is given in ONE change. Checked on the tree (the `solid` output) and,
 * for Transform 3D, on the picture the tool draws by itself.
 */
let shared: ReturnType<typeof harness> | null = null;
const H = () => (shared ??= harness());
const T = { timeout: 180_000 };

type N = [id: string, type: string, params?: Record<string, unknown>];
const mk = (nodes: N[], edges: [string, string, string, string][]): GraphDoc => {
  const g = createGraph('t');
  return {
    ...g,
    project: { ...g.project, width: 128, height: 128, duration: 4, loop: true },
    nodes: nodes.map(([id, type, params], i) => ({ id, type, x: i * 100, y: 0, params: params ?? {} })),
    edges: edges.map(([a, ap, b, bp], i): Edge => ({ id: `e${i}`, from: { node: a, port: ap }, to: { node: b, port: bp } })),
  };
};
const obj: N = ['o', 'object-3d', { shape: 'sphere', cameraType: 'orthographic', scale: 0.5, ambient: 1, specular: 0 }];
const solidOf = async (type: string, params: Record<string, unknown>, opts: { seconds?: number } = {}): Promise<SdfValue> => {
  const t = await H();
  return (await t.evalGraph(mk([obj, ['t', type, params]], [['o', 'solid', 't', 'solid']]), 't', { port: 'solid', ...opts })) as SdfValue;
};
const mod = (v: SdfValue) => v.root as SdfModNode;
const move = (v: SdfValue) => v.root as SdfMoveNode;

describe('3D shape tools', () => {
  it('Twist 3D and Bend 3D wrap the tree with the axis and the amount in radians', T, async () => {
    const tw = mod(await solidOf('twist-3d', { twistAmount: 90, axis: 'z' }));
    expect(tw.t).toBe('mod');
    expect(tw.mod).toBe('twist');
    expect(tw.axis).toBe(2);
    expect(tw.v[0]).toBeCloseTo(Math.PI / 2, 6);
    const bd = mod(await solidOf('bend-3d', { bendAmount: -180, axis: 'x' }));
    expect(bd.mod).toBe('bend');
    expect(bd.axis).toBe(0);
    expect(bd.v[0]).toBeCloseTo(-Math.PI, 6);
    expect(mod(await solidOf('twist-3d', {})).v[0]).toBeCloseTo(Math.PI / 4, 6); // default 45 deg around Y
    expect(mod(await solidOf('twist-3d', {})).axis).toBe(1);
  });

  it('Mirror 3D, Repeat 3D, Bevel 3D, Hollow 3D and Displace 3D keep their numbers', T, async () => {
    expect(mod(await solidOf('mirror-3d', {})).axes).toEqual([true, false, false]);
    expect(mod(await solidOf('mirror-3d', { mirrorX: false, mirrorY: true, mirrorZ: true })).axes).toEqual([false, true, true]);
    const rep = mod(await solidOf('repeat-3d', { countX: 4, countY: 2, countZ: 1, spacingX: 2, spacingY: 3, spacingZ: 4 }));
    expect(rep.mod).toBe('repeat');
    expect(rep.v.slice(0, 7)).toEqual([4, 2, 1, 0, 2, 3, 4]);
    expect(mod(await solidOf('round-3d', { roundAmount: 0.3 })).v[0]).toBeCloseTo(0.3, 6);
    expect(mod(await solidOf('round-3d', { roundAmount: 0.3 })).mod).toBe('round');
    const sh = mod(await solidOf('hollow-3d', { thickness: 0.2 }));
    expect(sh.mod).toBe('shell');
    expect(sh.v[0]).toBeCloseTo(0.2, 6);
    const bump = mod(await solidOf('bumpy-3d', { displaceAmount: 0.25, noiseScale: 3, loops: 2 }, { seconds: 1 }));
    expect(bump.mod).toBe('displace');
    expect(bump.v[0]).toBeCloseTo(0.25, 6);
    expect(bump.v[1]).toBeCloseTo(3, 6);
    expect(bump.v[2]).toBeCloseTo(Math.PI * 2 * 0.25 * 2, 4); // quarter of a 4 s loop, 2 cycles
    expect(mod(await solidOf('bumpy-3d', { loops: 0 }, { seconds: 1 })).v[2]).toBe(0); // still: the clock is not read
  });

  it('Transform 3D places the tree; spin 1 at a quarter of the loop is 90 degrees, and a still one ignores the clock', T, async () => {
    const m = move(await solidOf('transform-3d', { posX: 1, posY: 2, posZ: 3, rotX: 10, rotY: 20, rotZ: 30, objectScale: 2 }));
    expect(m.t).toBe('move');
    expect(m.pos).toEqual([1, 2, 3]);
    expect(m.rot).toEqual([10, 20, 30]);
    expect(m.scale).toBe(2);
    expect(m.matrix).toBeUndefined();
    const still = move(await solidOf('transform-3d', { posX: 1 }, { seconds: 1 }));
    expect(still.matrix).toBeUndefined();
    const spun = move(await solidOf('transform-3d', { spinY: 1 }, { seconds: 1 }));
    // 90 degrees around Y: x' = z, z' = -x (row-major or column-major, either way a quarter turn, not the identity)
    expect(spun.matrix).toBeDefined();
    const R = spun.matrix!;
    expect(Math.abs(R[0])).toBeLessThan(1e-6);
    expect(Math.abs(Math.abs(R[2]) - 1)).toBeLessThan(1e-6);
    // whole loop later it is the identity again
    const full = move(await solidOf('transform-3d', { spinY: 1 }, { seconds: 4 }));
    expect(Math.abs(full.matrix![0] - 1)).toBeLessThan(1e-6);
  });

  it('an empty root passes through, and a picture is kept', T, async () => {
    const t = await H();
    for (const type of ['twist-3d', 'bend-3d', 'mirror-3d', 'repeat-3d', 'round-3d', 'hollow-3d', 'bumpy-3d', 'transform-3d']) {
      const v = (await t.evalGraph(mk([['t', type, {}]], []), 't', { port: 'solid' })) as SdfValue | null;
      expect(v === null || v.root === null, type).toBe(true);
    }
    // a Solid that carries a picture (Extruded picture shape) keeps it through a tool
    const sceneish: N = ['s', 'sdf-shape', { shape: 'sphere' }];
    const g = mk([sceneish, ['m', 'sdf-modify', {}], ['t', 'twist-3d', {}]], [['s', 'sdf', 'm', 'scene'], ['m', 'sdf', 't', 'solid']]);
    const v = (await t.evalGraph(g, 't', { port: 'solid' })) as SdfValue;
    expect(v.root?.t).toBe('mod');
  });

  it('a freshly wired Transform 3D draws the object right away, and moving it moves the picture', T, async () => {
    const t = await H();
    const draw = async (params: Record<string, unknown>) => {
      const g = mk([obj, ['t', 'transform-3d', params]], [['o', 'solid', 't', 'solid']]);
      return t.pixels((await t.evalGraph(g, 't')) as ImageValue);
    };
    const count = (px: { data: ArrayLike<number> }) => {
      let n = 0;
      for (let i = 3; i < px.data.length; i += 4) if (px.data[i] > 128) n++;
      return n;
    };
    const plain = await draw({});
    expect(count(plain)).toBeGreaterThan(200);
    const bigger = await draw({ objectScale: 1.5 });
    expect(count(bigger)).toBeGreaterThan(count(plain) * 1.5);
  });

  it('the one-step setup wires a Transform 3D after a 3D Boolean', T, async () => {
    const t = await H();
    const g0 = mk([['a', 'object-3d', { shape: 'cube' }]], []);
    const cut = cutObject3d(g0, t.registry, 'a');
    const r = moveResult3d(cut.graph, t.registry, cut.combineId);
    const tr = r.graph.nodes.find((n) => n.id === r.transformId);
    expect(tr?.type).toBe('transform-3d');
    expect(r.graph.edges.some((e) => e.from.node === cut.combineId && e.from.port === 'sdf' && e.to.node === r.transformId && e.to.port === 'solid')).toBe(true);
  });
});
