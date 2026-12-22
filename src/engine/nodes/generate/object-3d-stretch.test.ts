/** Scale X / Y / Z: the matrix and normal maths, the pivot, the collider and the Solid, and that the pictures really are stretched. */
import { describe, expect, it } from 'vitest';
import { rotationZYX } from '../../lib/gen-common';
import { pivotChangePatch, pivotedPos, pivotOffset, type PivotP } from '../../lib/gen-3d';
import { modelPlacement } from '../../lib/model-render';
import { modelPart, modelValue, splitModel } from '../../lib/model-value';
import { pointsFromModel } from '../../lib/points';
import { primitiveMesh } from '../../lib/primitive-mesh';
import { sdfDistance } from '../../lib/sdf-eval';
import { sdfMove, sdfShape } from '../../lib/sdf-scene';
import { colliderFor } from '../../lib/physics/objects';
import { addNode, connect, createGraph } from '../../graph';
import { harness } from '../../testing';
import type { NodeInstance } from '../../types';

const base = { autoFit: false, posX: 0, posY: 0, posZ: 0, objectScale: 2, rotX: 0, rotY: 0, rotZ: 0, spinX: 0, spinY: 0, spinZ: 0 };
const time = { phase: 0 };

describe('placement maths', () => {
  it('each column of the matrix is Size times that Scale; absent is the same matrix as 1', () => {
    const b = { min: [-1, -1, -1] as [number, number, number], max: [1, 1, 1] as [number, number, number] };
    const m = modelPlacement(b, { ...base, stretchX: 3, stretchY: 0.5 }, time).modelM;
    expect([m[0], m[5], m[10]]).toEqual([6, 1, 2]);
    expect(modelPlacement(b, base, time).modelM).toEqual(modelPlacement(b, { ...base, stretchX: 1, stretchY: 1, stretchZ: 1 }, time).modelM);
  });

  it('a stretched sphere gets the normals of an ellipsoid (inverse transpose), turned with the object', () => {
    const sphere = primitiveMesh('sphere')!;
    const k = [3, 1, 0.5];
    const R = rotationZYX(20, 40, 10);
    const cloud = pointsFromModel(modelValue([modelPart(sphere, { ...base, objectScale: 1, rotX: 20, rotY: 40, rotZ: 10, stretchX: k[0], stretchY: k[1], stretchZ: k[2] }, time)]));
    for (let v = 0; v < sphere.vertexCount; v += 17) {
      const p = [0, 1, 2].map((i) => cloud.P[v * 3 + i]);
      // back into the object's own space, then the gradient of x²/a² + y²/b² + z²/c² = 1
      const local = [0, 1, 2].map((c) => R[c] * p[0] + R[3 + c] * p[1] + R[6 + c] * p[2]);
      const g = local.map((x, i) => x / (k[i] * k[i]));
      const want = [0, 1, 2].map((r) => R[r * 3] * g[0] + R[r * 3 + 1] * g[1] + R[r * 3 + 2] * g[2]);
      const len = Math.hypot(...want);
      let dot = 0;
      for (let i = 0; i < 3; i++) dot += (want[i] / len) * cloud.attrs.N.data[v * 3 + i];
      expect(dot).toBeGreaterThan(0.999);
    }
  });

  it('the pivot is stretched too: it stays put and changing it does not move the object', () => {
    const p: PivotP & { rotX: number; rotY: number; rotZ: number } = { posX: 1, posY: 0, posZ: 0, objectScale: 1, rotX: 0, rotY: 0, rotZ: 90, pivotX: 1, stretchX: 3 };
    const R = rotationZYX(0, 0, 90);
    expect(pivotOffset(p, R)[1]).toBeCloseTo(3, 9);
    const next = { ...p, ...pivotChangePatch(p as never, [0, 0, 0]) };
    pivotedPos(next, R).forEach((v, i) => expect(v).toBeCloseTo(pivotedPos(p, R)[i], 9));
  });

  it('a part pulled out of a model can be stretched', () => {
    const part = modelPart(primitiveMesh('cube')!, { ...base, objectScale: 1 }, time);
    const m = splitModel(modelValue([part]), 1, { stretchY: 2 }).part.parts[0].matrix;
    expect([m[0], m[5], m[10]].map((v) => v / part.matrix[0])).toEqual([1, 2, 1]);
  });

  it('the Solid is stretched and its distance is never longer than the truth', () => {
    const solid = sdfMove('m', sdfShape('s', 'sphere', { size: [1, 0, 0] }), { stretch: [3, 1, 1] });
    expect(sdfDistance(solid, [3, 0, 0])).toBeCloseTo(0, 9);
    expect(sdfDistance(solid, [2.9, 0, 0])).toBeLessThan(0);
    const d = sdfDistance(solid, [5, 0, 0]);
    expect(d).toBeGreaterThan(0);
    expect(d).toBeLessThanOrEqual(2 + 1e-9);
  });

  it('the physics shape is stretched: a box keeps each side, a stretched ball bumps like a box', () => {
    const node = (params: Record<string, unknown>) => ({ id: 'o', type: 'object-3d', x: 0, y: 0, params }) as NodeInstance;
    expect(colliderFor(node({ shape: 'cube', stretchX: 2 })).spec).toEqual({ shape: 'box', size: [3.8, 1.9, 1.9] });
    expect(colliderFor(node({ shape: 'sphere' })).spec.shape).toBe('sphere');
    expect(colliderFor(node({ shape: 'sphere', stretchY: 0.5 })).spec).toEqual({ shape: 'box', size: [1.9, 0.95, 1.9] });
  });
});

let shared: ReturnType<typeof harness> | null = null;
const H = () => (shared ??= harness());
const proj = { width: 64, height: 64 };
const flat = { rotX: 0, rotY: 0, rotZ: 0, cameraType: 'orthographic', scale: 0.35, baseColor: [1, 1, 1, 1] };

/** Width and height (texels) of what is drawn. */
async function extent(type: string, params: Record<string, unknown>) {
  const t = await H();
  const px = await t.pixels((await t.run(type, { ...flat, ...params }, {}, { project: proj })).image as never);
  let x0 = 99, x1 = -1, y0 = 99, y1 = -1;
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) if (px.data[(y * 64 + x) * 4 + 3] > 128) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  return { w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

describe('pictures', () => {
  it('every shape stretched along X is drawn twice as wide, the same height', async () => {
    for (const shape of ['cube', 'sphere', 'cylinder', 'torus', 'octahedron']) {
      const a = await extent('object-3d', { shape });
      const b = await extent('object-3d', { shape, stretchX: 2 });
      expect(b.w / a.w, shape).toBeGreaterThan(1.85);
      expect(b.w / a.w, shape).toBeLessThan(2.15);
      expect(Math.abs(b.h - a.h), shape).toBeLessThanOrEqual(2); // sharp tips gain a texel
    }
  });

  it('the 3D Modeler (a mesh) is stretched by the same settings', async () => {
    const a = await extent('modeler-3d', {});
    const b = await extent('modeler-3d', { stretchX: 2 });
    expect(b.w / a.w).toBeGreaterThan(1.85);
    expect(Math.abs(b.h - a.h)).toBeLessThanOrEqual(1);
  });

  it('a stretched mesh is lit like the stretched shape (normals in the rasteriser)', async () => {
    const t = await H();
    const look = { shape: 'sphere', rotX: 0, rotY: 0, rotZ: 0, stretchX: 2.5, objectScale: 0.8, baseColor: [1, 1, 1, 1], ambient: 0.1, specular: 0, lightAzimuth: -50, lightElevation: 25 };
    let g = createGraph();
    g = { ...g, project: { ...g.project, ...proj } };
    const add = (type: string, params: Record<string, unknown>) => {
      const r = addNode(g, t.registry, type, { x: 0, y: 0 }, params);
      g = r.graph;
      return r.node.id;
    };
    const cam = add('camera', {});
    const obj = add('object-3d', look);
    const scene = add('scene-3d', { ambient: 0.1, specular: 0, lightAzimuth: -50, lightElevation: 25 });
    g = connect(g, t.registry, { node: cam, port: 'camera' }, { node: obj, port: 'camera' });
    g = connect(g, t.registry, { node: cam, port: 'camera' }, { node: scene, port: 'camera' });
    g = connect(g, t.registry, { node: obj, port: 'model' }, { node: scene, port: 'models' });
    const a = await t.pixels((await t.evalGraph(g, obj, { port: 'image' })) as never);
    const b = await t.pixels((await t.evalGraph(g, scene, { port: 'image' })) as never);
    let n = 0, sum = 0;
    for (let i = 0; i < a.data.length; i += 4) {
      if (a.data[i + 3] < 255 || b.data[i + 3] < 255) continue;
      n++;
      sum += Math.abs(a.data[i] - b.data[i]);
    }
    expect(n).toBeGreaterThan(200);
    expect(sum / n).toBeLessThan(6);
  });
});
