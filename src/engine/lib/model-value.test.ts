import { describe, expect, it } from 'vitest';
import { cubeMesh, textBytes, toObjText } from './gen-model-testutil';
import { parseModelBytes } from './gen-model-load';
import { modelPlacement, type ModelPlaceParams } from './model-render';
import { modelPart, modelValue } from './model-value';
import { MESHABLE_SHAPES, primitiveMesh } from './primitive-mesh';
import { spunRotation } from './gen-common';
import { pivotedPos } from './gen-3d';

const P: ModelPlaceParams & { shading: string; colorMode: string; baseColor: number[] } = {
  autoFit: true, posX: 0.5, posY: -0.25, posZ: 1.5, objectScale: 1.3, rotX: 20, rotY: 40, rotZ: 10, spinX: 0, spinY: 1, spinZ: 0,
  pivotX: 0, pivotY: 0, pivotZ: 0, shading: 'flat', colorMode: 'tint', baseColor: [0.2, 0.4, 0.6, 0.8],
};

describe('modelPart / modelPlacement', () => {
  const mesh = parseModelBytes(textBytes(toObjText(cubeMesh(0.7))));

  it('the part matrix is the one renderModel draws with: world = T(pos) R S T(-centre), fit to view scaling the half diagonal to 0.95', () => {
    const phase = 0.25;
    const part = modelPart(mesh, P, { phase });
    const place = modelPlacement(mesh.bounds, P, { phase });
    expect(part.matrix).toEqual(place.modelM);
    // independent computation of the same thing for the box centre and one corner
    const R = spunRotation(P, phase);
    const pe = pivotedPos(P, R);
    const { min, max } = mesh.bounds;
    const c = [0, 1, 2].map((i) => (min[i] + max[i]) / 2);
    const radius = 0.5 * Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]);
    const s = (0.95 / radius) * P.objectScale;
    const world = (pt: number[]) => [0, 1, 2].map((r) => pe[r] + s * (R[r * 3] * (pt[0] - c[0]) + R[r * 3 + 1] * (pt[1] - c[1]) + R[r * 3 + 2] * (pt[2] - c[2])));
    const m = part.matrix;
    const apply = (pt: number[]) => [0, 1, 2].map((r) => m[r] * pt[0] + m[4 + r] * pt[1] + m[8 + r] * pt[2] + m[12 + r]);
    for (const pt of [c, [min[0], min[1], min[2]], [max[0], min[1], max[2]]]) {
      const a = apply(pt);
      const b = world(pt);
      for (let i = 0; i < 3; i++) expect(a[i]).toBeCloseTo(b[i], 5);
    }
    // the middle of the box lands on Move X / Y / Z
    expect(apply(c).map((v) => +v.toFixed(5))).toEqual([0.5, -0.25, 1.5].map((v) => +v.toFixed(5)));
  });

  it('Fit to view off keeps the mesh coordinates literal (the primitives and the 3D Modeler)', () => {
    const q = modelPart(mesh, { ...P, autoFit: false, spinY: 0, rotX: 0, rotY: 0, rotZ: 0, objectScale: 2 }, { phase: 0 });
    expect(q.matrix[0]).toBeCloseTo(2, 6);
    expect(q.matrix[5]).toBeCloseTo(2, 6);
    expect(q.matrix.slice(12, 15)).toEqual([0.5, -0.25, 1.5]);
  });

  it('carries the shading and the colour mode of the node; a no-spin node never reads the clock', () => {
    const part = modelPart(mesh, { ...P, spinY: 0 }, { get phase(): number { throw new Error('clock read'); } });
    expect(part.shading).toBe('flat');
    expect(part.tint).toEqual({ mode: 'tint', color: [0.2, 0.4, 0.6, 0.8] });
    expect(modelValue([part])).toEqual({ kind: 'model', parts: [part] });
  });
});

describe('primitive meshes', () => {
  const HALF: Record<string, number[]> = {
    cube: [0.55, 0.55, 0.55], sphere: [0.95, 0.95, 0.95], cylinder: [0.7, 0.7, 0.7], cone: [0.8, 0.8, 0.8], torus: [0.96, 0.28, 0.96],
    pyramid: [0.6, 0.6, 0.6], capsule: [0.5, 0.95, 0.5], octahedron: [1, 1, 1], plane: [0.95, 0.004, 0.95],
  };
  it('every primitive of the 3D Object can be meshed, at the size the node draws', () => {
    expect([...MESHABLE_SHAPES].sort()).toEqual(Object.keys(HALF).sort());
    for (const [shape, half] of Object.entries(HALF)) {
      const m = primitiveMesh(shape)!;
      expect(m.triangleCount, shape).toBeGreaterThan(5);
      for (let i = 0; i < 3; i++) {
        expect(m.bounds.max[i] - m.bounds.min[i], `${shape} axis ${i}`).toBeCloseTo(2 * half[i], 1);
      }
      expect(primitiveMesh(shape)).toBe(m); // one shared, cached mesh
    }
    expect(primitiveMesh('custom')).toBeNull();
  });

  it('closed, outward and wound for the rasteriser (engine space: z into the screen)', () => {
    for (const shape of MESHABLE_SHAPES) {
      const m = primitiveMesh(shape)!;
      const key = (i: number) => [0, 1, 2].map((k) => Math.round(m.positions[i * 3 + k] * 1e4)).join(',');
      const edges = new Map<string, number>();
      let outward = 0;
      let inward = 0;
      for (let t = 0; t < m.indices.length; t += 3) {
        const [a, b, c] = [m.indices[t], m.indices[t + 1], m.indices[t + 2]];
        const P = (i: number) => [m.positions[i * 3], m.positions[i * 3 + 1], m.positions[i * 3 + 2]];
        const [pa, pb, pc] = [P(a), P(b), P(c)];
        const u = pb.map((v, k) => v - pa[k]);
        const v = pc.map((x, k) => x - pa[k]);
        const cr = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
        // engine space is mirrored: the cross product of a front-facing triangle points AGAINST its outward normal
        const centre = [0, 1, 2].map((k) => (pa[k] + pb[k] + pc[k]) / 3);
        // for these convex shapes about the origin (the capsule / torus / cylinder are star-shaped enough at their triangles) compare with the vertex normal
        const n = [0, 1, 2].map((k) => m.normals[a * 3 + k] + m.normals[b * 3 + k] + m.normals[c * 3 + k]);
        const d = cr[0] * n[0] + cr[1] * n[1] + cr[2] * n[2];
        if (d < 0) outward++;
        else inward++;
        void centre;
        for (const [p, q] of [[a, b], [b, c], [c, a]]) {
          const e = [key(p), key(q)].sort().join('|');
          edges.set(e, (edges.get(e) ?? 0) + 1);
        }
      }
      expect(inward, `${shape} has triangles facing the wrong way`).toBe(0);
      expect(outward).toBeGreaterThan(0);
      if (shape !== 'plane') for (const [e, n] of edges) expect(n, `${shape} edge ${e} is shared by ${n} triangles`).toBe(2);
      for (let i = 0; i < m.vertexCount; i++) expect(Math.hypot(m.normals[i * 3], m.normals[i * 3 + 1], m.normals[i * 3 + 2])).toBeCloseTo(1, 4);
    }
  });
});
