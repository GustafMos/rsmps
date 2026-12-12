import { describe, expect, it } from 'vitest';
import { createGraph } from '../../graph';
import { PNG_DIR, writePng } from '../../lib/gen-3d-testutil';
import { harness } from '../../testing';
import type { Edge, GraphDoc, ImageValue, ModelValue, NodeInstance, PointsValue, SdfValue } from '../../types';

/** To Points from a shape, Blobs from Points and Fog from Points on the real graph (and the real card). */
const T = { timeout: 240_000 };
let shared: ReturnType<typeof harness> | null = null;
const H = () => (shared ??= harness());
const base = createGraph('t');
const node = (id: string, type: string, params: Record<string, unknown> = {}): NodeInstance => ({ id, type, x: 0, y: 0, params });
const wire = (n: number, from: string, fp: string, to: string, tp: string): Edge => ({ id: `e${n}`, from: { node: from, port: fp }, to: { node: to, port: tp } });
const doc = (nodes: NodeInstance[], edges: Edge[], w = 192, h = 192): GraphDoc => ({ ...base, project: { ...base.project, width: w, height: h, loop: false }, nodes, edges });
const torus = node('sh', 'sdf-shape', { shape: 'torus', radius: 0.6, tube: 0.22 });
const toPoints = (p: Record<string, unknown> = {}) => node('tp', 'to-points', { from: 'shape', count: 3000, ...p });

describe('To Points from a shape', () => {
  it('makes the points on the skin of the shape, or fills the inside', T, async () => {
    const t = await H();
    const surf = (await t.evalGraph(doc([torus, toPoints()], [wire(1, 'sh', 'sdf', 'tp', 'shape')]), 'tp', { port: 'points' })) as PointsValue;
    expect(surf.count).toBe(3000);
    const fill = (await t.evalGraph(doc([torus, toPoints({ shapeWhere: 'inside' })], [wire(1, 'sh', 'sdf', 'tp', 'shape')]), 'tp', { port: 'points' })) as PointsValue;
    expect(fill.count).toBeGreaterThan(2500);
    expect(fill.count).toBeLessThanOrEqual(3000);
  });

  it('a shape wired straight into a points socket becomes points by the wiring rule', T, async () => {
    const t = await H();
    const g = doc([torus, node('d', 'draw-points')], [wire(1, 'sh', 'sdf', 'd', 'points')]);
    const img = await t.pixels((await t.evalGraph(g, 'd')) as ImageValue);
    let lit = 0;
    for (let i = 3; i < img.data.length; i += 4) if (img.data[i] > 0) lit++;
    expect(lit).toBeGreaterThan(200);
  });

  it('is cached: the same shape gives the very same points', T, async () => {
    const t = await H();
    const g = doc([torus, toPoints()], [wire(1, 'sh', 'sdf', 'tp', 'shape')]);
    const a = (await t.evalGraph(g, 'tp', { port: 'points' })) as PointsValue;
    const b = (await t.evalGraph(g, 'tp', { port: 'points' })) as PointsValue;
    expect(Array.from(a.P.slice(0, 30))).toEqual(Array.from(b.P.slice(0, 30)));
  });
});

describe('Blobs from Points', () => {
  const chain = (blobs: Record<string, unknown> = {}) =>
    doc([torus, toPoints({ count: 4000 }), node('j', 'jitter-points', { amount: 0.03 }), node('b', 'blobs-from-points', blobs)], [wire(1, 'sh', 'sdf', 'tp', 'shape'), wire(2, 'tp', 'points', 'j', 'points'), wire(3, 'j', 'points', 'b', 'points')]);

  it('shows a blob picture as soon as points are wired, and a shape on its Shape output', T, async () => {
    const t = await H();
    const img = await t.pixels((await t.evalGraph(chain(), 'b', { port: 'image' })) as ImageValue);
    writePng('blobs-torus', img, false);
    let lit = 0;
    for (let i = 3; i < img.data.length; i += 4) if (img.data[i] > 200) lit++;
    expect(lit).toBeGreaterThan(img.width * img.height * 0.08);
    expect(img.data[3]).toBe(0); // a corner is clear
    const s = (await t.evalGraph(chain(), 'b', { port: 'sdf' })) as SdfValue;
    expect(s.root?.t).toBe('shape');
  });

  it('gives the same shape value again for the same points and settings, a new one when a setting changes', T, async () => {
    const t = await H();
    const a = (await t.evalGraph(chain(), 'b', { port: 'sdf' })) as SdfValue;
    const b = (await t.evalGraph(chain(), 'b', { port: 'sdf' })) as SdfValue;
    expect(b.root && a.root && (b.root as { grid?: unknown }).grid).toBe((a.root as { grid?: unknown }).grid);
    const c = (await t.evalGraph(chain({ smoothness: 0.9 }), 'b', { port: 'sdf' })) as SdfValue;
    expect((c.root as { grid?: unknown }).grid).not.toBe((a.root as { grid?: unknown }).grid);
  });

  it('a points wire into an SDF socket turns into blobs (the wiring rule)', T, async () => {
    const t = await H();
    const g = doc([torus, toPoints(), node('c', 'sdf-combine')], [wire(1, 'sh', 'sdf', 'tp', 'shape'), wire(2, 'tp', 'points', 'c', 'items')]);
    const v = (await t.evalGraph(g, 'c', { port: 'sdf' })) as SdfValue;
    expect(v.root).toBeTruthy();
  });

  it('with no points wired the node says so and gives an empty shape', T, async () => {
    const t = await H();
    const v = (await t.evalGraph(doc([node('b', 'blobs-from-points')], []), 'b', { port: 'sdf' })) as SdfValue | null;
    expect(v === null || v.root === null).toBe(true);
  });
});

describe('Fog from Points', () => {
  const chain = (fog: Record<string, unknown> = {}) =>
    doc([torus, toPoints({ count: 2500 }), node('f', 'fog-from-points', fog)], [wire(1, 'sh', 'sdf', 'tp', 'shape'), wire(2, 'tp', 'points', 'f', 'points')]);

  it('shows a cloud picture as soon as points are wired', T, async () => {
    const t = await H();
    const img = await t.pixels((await t.evalGraph(chain(), 'f', { port: 'image' })) as ImageValue);
    writePng('fog-torus', img, false);
    let lit = 0;
    for (let i = 3; i < img.data.length; i += 4) if (img.data[i] > 40) lit++;
    expect(lit).toBeGreaterThan(img.width * img.height * 0.03);
    expect(img.data[3]).toBe(0);
  });

  it('its 3D Model output carries a fog part whose box holds the points, and it draws in a 3D Scene', T, async () => {
    const t = await H();
    const m = (await t.evalGraph(chain(), 'f', { port: 'model' })) as ModelValue;
    expect(m.parts).toHaveLength(1);
    const gas = m.parts[0].volume!.gas!;
    expect(m.parts[0].mesh.triangleCount).toBe(0);
    expect(gas.lo[0]).toBeLessThan(-0.8);
    expect(gas.hi[0]).toBeGreaterThan(0.8);
    const g = doc(
      [torus, toPoints({ count: 2500 }), node('f', 'fog-from-points'), node('cam', 'camera', { elevation: 20, distance: 5 }), node('s', 'scene-3d')],
      [wire(1, 'sh', 'sdf', 'tp', 'shape'), wire(2, 'tp', 'points', 'f', 'points'), wire(3, 'f', 'model', 's', 'models'), wire(4, 'cam', 'camera', 's', 'camera')],
    );
    const img = await t.pixels((await t.evalGraph(g, 's', { port: 'image' })) as ImageValue);
    writePng('fog-in-scene', img, false);
    let lit = 0;
    for (let i = 3; i < img.data.length; i += 4) if (img.data[i] > 40) lit++;
    expect(lit).toBeGreaterThan(img.width * img.height * 0.02);
  });

  it('is thicker where there are points and clear far from them; thickness 0 and no points make no fog', T, async () => {
    const t = await H();
    const gas = ((await t.evalGraph(chain(), 'f', { port: 'model' })) as ModelValue).parts[0].volume!.gas!;
    const px = { width: gas.atlas.width, data: await t.gpu.read(gas.atlas, false) };
    const at = (x: number, y: number, z: number) => {
      const ix = Math.round(((x - gas.lo[0]) / (gas.hi[0] - gas.lo[0])) * gas.nx - 0.5);
      const iy = Math.round(((y - gas.lo[1]) / (gas.hi[1] - gas.lo[1])) * gas.ny - 0.5);
      const iz = Math.round(((z - gas.lo[2]) / (gas.hi[2] - gas.lo[2])) * gas.nz - 0.5);
      const o = ((Math.floor(iz / gas.cols) * gas.ny + iy) * px.width + (iz % gas.cols) * gas.nx + ix) * 4;
      return px.data[o];
    };
    // on the skin of the ring (0.6 + 0.22 along x) there is fog; in the hole of the ring and far outside there is none
    expect(at(0.82, 0, 0)).toBeGreaterThan(at(0, 0, 0) + 20);
    expect(at(0.82, 0, 0)).toBeGreaterThan(at(1.3, 0, 0) + 20);
    const off = (await t.evalGraph(chain({ thickness: 0 }), 'f', { port: 'model' })) as ModelValue;
    expect(off.parts).toHaveLength(0);
    const none = (await t.evalGraph(doc([node('f', 'fog-from-points')], []), 'f', { port: 'model' })) as ModelValue | null;
    expect(!none || none.parts.length === 0).toBe(true);
  });
});
