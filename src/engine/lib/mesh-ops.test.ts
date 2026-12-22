import { describe, expect, it } from 'vitest';
import { catmullClarkModel } from './subdivide-model';
import { startMesh, toParsedModel } from './mesh-edit';
import smooth from '../nodes/mesh3d/smooth-3d.node';
import lumpy from '../nodes/mesh3d/lumpy-3d.node';
import { lumpModel, noise3, subdivideModel, weldByPosition } from './mesh-ops';
import { primitiveMesh } from './primitive-mesh';
import { modelPart, modelValue } from './model-value';
import type { ParsedModel } from './gen-model';

const cube = (): ParsedModel => primitiveMesh('cube') as ParsedModel;
const torus = (): ParsedModel => primitiveMesh('torus') as ParsedModel;

/** Edges used by exactly one triangle (after welding): 0 for a closed surface. */
function openEdges(m: ParsedModel): number {
  const w = weldByPosition(m.positions);
  const e = new Map<string, number>();
  for (let t = 0; t < m.indices.length; t += 3) {
    for (let k = 0; k < 3; k++) {
      const a = w.ids[m.indices[t + k]], b = w.ids[m.indices[t + ((k + 1) % 3)]];
      const key = a < b ? `${a},${b}` : `${b},${a}`;
      e.set(key, (e.get(key) ?? 0) + 1);
    }
  }
  return [...e.values()].filter((n) => n !== 2).length;
}

describe('subdivideModel', () => {
  it('quadruples the triangles per step, stays closed (no cracks) and has unit normals', () => {
    for (const make of [cube, torus]) {
      const m = make();
      expect(openEdges(m)).toBe(0);
      const r1 = subdivideModel(m, 1);
      expect(r1.model.triangleCount).toBe(m.triangleCount * 4);
      expect(r1.steps).toBe(1);
      expect(openEdges(r1.model)).toBe(0);
      // welded vertex count follows V' = V + E (Euler): sane, not exploding
      const wv = weldByPosition(m.positions).count, wv1 = weldByPosition(r1.model.positions).count;
      expect(wv1).toBe(wv + (m.triangleCount * 3) / 2);
      for (let i = 0; i < r1.model.vertexCount; i++) expect(Math.hypot(r1.model.normals[i * 3], r1.model.normals[i * 3 + 1], r1.model.normals[i * 3 + 2])).toBeCloseTo(1, 4);
      expect(subdivideModel(m, 2).model.triangleCount).toBe(m.triangleCount * 16);
    }
  });
  it('shrinks a cube toward a rounder shape and keeps the input untouched', () => {
    const m = cube();
    const before = Float32Array.from(m.positions);
    const r = subdivideModel(m, 2).model;
    expect(Array.from(m.positions)).toEqual(Array.from(before));
    expect(r.bounds.max[0]).toBeLessThan(m.bounds.max[0]);
  });
  it('respects the triangle cap', () => {
    const r = subdivideModel(cube(), 3, 100);
    expect(r.capped).toBe(true);
    expect(r.model.triangleCount).toBeLessThanOrEqual(100);
  });
  it('keeps open borders in place', () => {
    const plane = primitiveMesh('plane') as ParsedModel | null;
    if (!plane) return;
    const r = subdivideModel(plane, 1).model;
    expect(r.bounds.min[0]).toBeCloseTo(plane.bounds.min[0], 5);
    expect(r.bounds.max[0]).toBeCloseTo(plane.bounds.max[0], 5);
  });
});

describe('lumpModel', () => {
  const opts = { amount: 0.1, size: 0.3, seed: 3, octaves: 2, theta: 0 };
  it('is deterministic per seed and changes with the seed', () => {
    const m = subdivideModel(torus(), 1).model;
    const a = lumpModel(m, opts), b = lumpModel(m, opts), c = lumpModel(m, { ...opts, seed: 4 });
    expect(Array.from(a.positions)).toEqual(Array.from(b.positions));
    expect(Array.from(a.positions)).not.toEqual(Array.from(c.positions));
    expect(openEdges(a)).toBe(0);
  });
  it('amount 0 leaves the positions unchanged, and a full animation turn comes back', () => {
    const m = subdivideModel(torus(), 1).model;
    expect(Array.from(lumpModel(m, { ...opts, amount: 0 }).positions)).toEqual(Array.from(m.positions));
    const still = lumpModel(m, opts), turned = lumpModel(m, { ...opts, theta: Math.PI * 2 });
    for (let i = 0; i < still.positions.length; i++) expect(turned.positions[i]).toBeCloseTo(still.positions[i], 4);
    for (let i = 0; i < still.vertexCount; i++) expect(Math.hypot(still.normals[i * 3], still.normals[i * 3 + 1], still.normals[i * 3 + 2])).toBeCloseTo(1, 4);
  });
  it('noise is bounded and continuous', () => {
    for (let i = 0; i < 200; i++) expect(Math.abs(noise3(i * 0.37, i * 0.11, i * 0.53, 2))).toBeLessThanOrEqual(1);
    expect(Math.abs(noise3(1.2, 3.4, 5.6) - noise3(1.2001, 3.4, 5.6))).toBeLessThan(0.01);
  });
});

describe('nodes', () => {
  const part = (m: ParsedModel) => modelPart(m, { autoFit: false, posX: 0, posY: 0, posZ: 0, objectScale: 1, rotX: 0, rotY: 0, rotZ: 0, spinX: 0, spinY: 0, spinZ: 0 } as never, { phase: 0 });
  const ctx = (params: Record<string, unknown>, model: unknown) => ({ params, in: { model }, wants: () => false, time: { phase: 0, loop: true }, path: 'n' }) as never;
  it('smooth keeps the part matrix and caches by mesh + settings', async () => {
    const src = modelValue([part(cube())]);
    const a = (await smooth.render!(ctx({ levels: 1, shading: 'smooth' }, src))) as { model: { parts: { mesh: ParsedModel; matrix: number[] }[] } };
    const b = (await smooth.render!(ctx({ levels: 1, shading: 'smooth' }, src))) as typeof a;
    expect(a.model.parts[0].matrix).toEqual(src.parts[0].matrix);
    expect(a.model.parts[0].mesh).toBe(b.model.parts[0].mesh);
    expect(a.model.parts[0].mesh.triangleCount).toBe(src.parts[0].mesh.triangleCount * 4);
  });
  it('lumpy with amount 0 passes positions through', async () => {
    const src = modelValue([part(torus())]);
    const r = (await lumpy.render!(ctx({ amount: 0, size: 0.3, seed: 1, loops: 0, detail: 2 }, src))) as { model: { parts: { mesh: ParsedModel }[] } };
    expect(Array.from(r.model.parts[0].mesh.positions)).toEqual(Array.from(src.parts[0].mesh.positions));
  });
  it('lumpy and smooth keep normals pointing out of the shape (engine winding)', () => {
    const outward = (m: ParsedModel) => {
      let bad = 0;
      for (let i = 0; i < m.positions.length; i += 3) {
        const r = Math.hypot(m.positions[i], m.positions[i + 2]) || 1;
        const ox = m.positions[i] - (m.positions[i] / r) * 0.68, oy = m.positions[i + 1], oz = m.positions[i + 2] - (m.positions[i + 2] / r) * 0.68;
        if (ox * m.normals[i] + oy * m.normals[i + 1] + oz * m.normals[i + 2] < 0) bad++;
      }
      return bad;
    };
    expect(outward(torus())).toBe(0);
    expect(outward(lumpModel(torus(), { amount: 0.04, size: 0.3, seed: 1, octaves: 3, theta: 0 }))).toBe(0);
    expect(outward(subdivideModel(torus(), 1).model)).toBe(0);
  });
  it('say what is missing', () => {
    expect(smooth.summary!({ levels: 1, renderLevels: 'same', method: 'loop', creaseAngle: 180, sharpness: 2, shading: 'smooth' }, new Set())).toBe('Wire a 3D Model in');
    expect(lumpy.summary!({ amount: 0.12, size: 0.3, seed: 1, loops: 0, detail: 2 }, new Set(['model']))).toBe('Lumpy');
  });
});

describe('Subdivision (Catmull-Clark) on a model', () => {
  const model = () => toParsedModel(startMesh('cube'), { smooth: 0, flat: true });
  const run = (angle: number, m = model()) => catmullClarkModel(m, { levels: 3, angle, sharp: 5, maxTriangles: 1e6 }).model;
  it('keeps a cube crisp under the crease angle and rounds it over', () => {
    expect(run(40).bounds.max[0]).toBeCloseTo(0.5, 6);
    expect(run(180).bounds.max[0]).toBeLessThan(0.45);
  });
  it('joins triangle pairs back into quads when the model has no polygons', () => {
    const bare = { ...model(), polys: undefined };
    expect(run(180, bare).triangleCount).toBe(run(180).triangleCount);
  });
  it('stops at the triangle budget', () => {
    const r = catmullClarkModel(model(), { levels: 4, angle: 180, sharp: 0, maxTriangles: 200 });
    expect(r.capped).toBe(true);
    expect(r.model.triangleCount).toBeLessThanOrEqual(200);
  });
});
