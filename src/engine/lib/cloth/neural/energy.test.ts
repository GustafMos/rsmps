import { describe, expect, it } from 'vitest';
import { clothSettings } from '../presets';
import type { ClothCollider } from '../types';
import { Cloth } from '../solver';
import { TERM_NAMES, colliderPlanes, contactPotential, evaluateEnergy, frictionWork, stretching, type TermName } from './energy';
import { buildNeuralModel, NEURAL_BEND_SCALE, NEURAL_MEMBRANE_SCALE, neuralMaterialFor, neuralSubsteps } from './model';

/** Small deterministic generator (no Math.random). */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const settings = (nx = 5, ny = 4, pins: number[] = [0, 4]) => ({
  ...clothSettings({ width: 0.5, height: 0.4, fabric: 'cotton', quality: 'phone', fps: 30, pins }),
  nx, ny,
});

function jitter(model: ReturnType<typeof buildNeuralModel>, amount: number, seed: number): Float64Array {
  const r = rng(seed);
  const x = Float64Array.from(model.rest);
  for (let k = 0; k < x.length; k++) x[k] += (r() - 0.5) * 2 * amount;
  return x;
}

/** Worst |finite difference - gradient| over all coordinates, relative to the largest gradient entry of the term. */
function fdError(f: (x: Float64Array) => number, x: Float64Array, g: ArrayLike<number>, h = 1e-6): number {
  let worst = 0, gmax = 1e-30;
  for (let k = 0; k < x.length; k++) gmax = Math.max(gmax, Math.abs(g[k]));
  for (let k = 0; k < x.length; k++) {
    const a = x[k];
    x[k] = a + h;
    const fp = f(x);
    x[k] = a - h;
    const fm = f(x);
    x[k] = a;
    worst = Math.max(worst, Math.abs((fp - fm) / (2 * h) - g[k]));
  }
  return worst / gmax;
}

describe('NeDO rest model', () => {
  it('uses the same triangles as Cloth and builds consistent rest data', () => {
    const s = settings(6, 5);
    const m = buildNeuralModel(s);
    const cloth = new Cloth(s);
    expect(Array.from(m.faces)).toEqual(Array.from(cloth.tris));
    expect(m.count).toBe(30);
    // total area = sheet area, total mass = density * area
    const A = m.area.reduce((a, b) => a + b, 0);
    expect(A).toBeCloseTo(s.width * s.height, 12);
    expect(m.mass.reduce((a, b) => a + b, 0)).toBeCloseTo(m.material.density * A, 12);
    // edges: stretch + shear for a grid of triangles; hinges = interior edges
    const nx = 6, ny = 5;
    const edges = (nx - 1) * ny + nx * (ny - 1) + (nx - 1) * (ny - 1);
    expect(m.edges.length / 2).toBe(edges);
    expect(m.hinges.length / 4).toBe(edges - (2 * (nx - 1) + 2 * (ny - 1)));
    // hinge shape: two opposite vertices, then the shared edge
    for (let h = 0; h < m.hinges.length / 4; h++) {
      const [a, b, u, v] = [0, 1, 2, 3].map((c) => m.hinges[h * 4 + c]);
      expect(new Set([a, b, u, v]).size).toBe(4);
      expect(m.bendWeight[h]).toBeCloseTo(m.material.edgeKe * m.restEdgeLength.find((_, e) => m.edges[e * 2] === u && m.edges[e * 2 + 1] === v)!, 14);
    }
    // neighbours: self first, symmetric, 6 at most
    for (let v = 0; v < m.count; v++) {
      expect(m.nbrIdx[m.nbrStart[v]]).toBe(v);
      const n = m.nbrStart[v + 1] - m.nbrStart[v];
      expect(n).toBeGreaterThanOrEqual(3);
      expect(n).toBeLessThanOrEqual(7);
      for (let k = m.nbrStart[v] + 1; k < m.nbrStart[v + 1]; k++) {
        const w = m.nbrIdx[k];
        expect(Array.from(m.nbrIdx.slice(m.nbrStart[w], m.nbrStart[w + 1]))).toContain(v);
      }
    }
    // incidence: each triangle appears 3 times in total, each hinge 4 times
    expect(m.triIdx.length).toBe(m.faces.length);
    expect(m.hingeIdx.length).toBe(m.hinges.length);
    expect(m.gridI[7]).toBe(1);
    expect(m.gridJ[7]).toBe(1);
  });

  it('maps material and time step as the design says', () => {
    expect(neuralSubsteps(30).substeps).toBe(10);
    expect(neuralSubsteps(24).substeps).toBe(13);
    expect(neuralSubsteps(100).substeps).toBe(5);
    expect(neuralSubsteps(30).dt).toBeCloseTo(1 / 300, 12);
    const silk = neuralMaterialFor(0.1), heavy = neuralMaterialFor(5);
    expect(silk.triKe).toBe(5 * NEURAL_MEMBRANE_SCALE); // B1: membrane x10 for every fabric
    expect(silk.strainK).toBeGreaterThan(0);
    // B2: network runs a frame = iterations x small steps; Phone 3 x 7, Normal 5 x 5 at 30 fps
    expect(neuralSubsteps(30, 'phone').substeps).toBe(7);
    expect(neuralSubsteps(30, 'normal').substeps).toBe(5);
    expect(neuralSubsteps(30, 'high').substeps).toBe(10);
    expect(neuralSubsteps(60, 'phone').substeps).toBe(4);
    expect(heavy.density).toBe(0.9);
    expect(heavy.edgeKe).toBeCloseTo(5e-3 * NEURAL_BEND_SCALE.heavy, 12);
    expect(silk.edgeKe).toBeCloseTo(1e-5 * NEURAL_BEND_SCALE.silk, 12); // B2: bend stiffened per fabric
    const mid = neuralMaterialFor(0.29);
    expect(mid.triKe).toBeGreaterThan(10 * NEURAL_MEMBRANE_SCALE);
    expect(mid.triKe).toBeLessThan(20 * NEURAL_MEMBRANE_SCALE);
    expect(neuralMaterialFor(0.2, 9).friction).toBe(1.5);
  });
});

describe('energies (T2)', () => {
  const model = buildNeuralModel(settings());
  const dt = model.dt;

  it('a flat rest sheet has zero elastic gradient', () => {
    const r = evaluateEnergy(model, model.rest, { inertial: model.rest });
    expect(Math.max(...Array.from(r.terms.stretch).map(Math.abs))).toBeLessThan(1e-12);
    expect(Math.max(...Array.from(r.terms.bend).map(Math.abs))).toBeLessThan(1e-12);
    expect(Math.abs(r.values.stretch)).toBeLessThan(1e-12);
    expect(Math.abs(r.values.bend)).toBeLessThan(1e-20);
  });

  it('inertia and gravity gradients match finite differences', () => {
    const x = jitter(model, 0.03, 1);
    const y = jitter(model, 0.03, 2);
    const g = evaluateEnergy(model, x, { inertial: y });
    for (const t of ['inertia', 'gravity'] as TermName[]) {
      expect(fdError((p) => evaluateEnergy(model, p, { inertial: y }).values[t], x, g.terms[t])).toBeLessThan(1e-5);
    }
    expect(dt).toBeGreaterThan(0);
  });

  it('stretch gradient matches finite differences on random poses, including a nearly flat triangle', () => {
    for (let seed = 1; seed <= 5; seed++) {
      const x = jitter(model, 0.05, seed);
      const y = x;
      const g = evaluateEnergy(model, x, { inertial: y });
      expect(fdError((p) => evaluateEnergy(model, p, { inertial: y }).values.stretch, x, g.terms.stretch)).toBeLessThan(1e-5);
    }
    // vertex 6 (1, 1) pushed onto the line of its triangle's neighbours: nearly zero area, still inside the smooth range
    const x = Float64Array.from(model.rest);
    const v = 6;
    x[v * 3] = 0.5 * (x[5 * 3] + x[7 * 3]) + 1e-4;
    x[v * 3 + 1] = x[5 * 3 + 1] + 1e-4;
    const g = evaluateEnergy(model, x, { inertial: x });
    expect(fdError((p) => evaluateEnergy(model, p, { inertial: x }).values.stretch, x, g.terms.stretch, 1e-8)).toBeLessThan(1e-5);
  });

  it('stretch is continuous across the linear extension below det 1e-20', () => {
    const slope = (30 * (1e-10 - 1) - 10) / 2e-10; // the slope that goes with mu 10 and bulk 30 (the model's is for its own, stiffer, material)
    const mk = (s: number) => stretching([1, 0, 0], [0, s, 0], 1, 0, 0, 1, 0.5, 10, 30, slope);
    const a = mk(1.00001e-10), b = mk(0.99999e-10); // det = s^2 around 1e-20
    expect(Math.abs(a.value - b.value)).toBeLessThan(1e-6);
    for (let k = 0; k < 3; k++) expect(Math.abs(a.g1[k] - b.g1[k]) + Math.abs(a.g2[k] - b.g2[k])).toBeLessThan(1e-3);
  });

  it('strain limit: energy and gradient match finite differences, zero below 3 % and never pushes a relaxed cloth', () => {
    const rnd = (() => { let a = 7; return () => ((a = (a * 1664525 + 1013904223) >>> 0) / 2 ** 32) - 0.5; })();
    const limitK = 900;
    for (const stretch of [0.9, 1.0, 1.02, 1.1, 1.4]) {
      for (let trial = 0; trial < 5; trial++) {
        const a: [number, number, number] = [stretch + 0.05 * rnd(), 0.05 * rnd(), 0.05 * rnd()];
        const b: [number, number, number] = [0.05 * rnd(), stretch + 0.05 * rnd(), 0.05 * rnd()];
        const E = (a_: number[], b_: number[]) => stretching(a_ as never, b_ as never, 1, 0, 0, 1, 0.5, 10, 30, model.slope, limitK).value;
        const r = stretching(a, b, 1, 0, 0, 1, 0.5, 10, 30, model.slope, limitK);
        const h = 1e-6;
        for (let c = 0; c < 3; c++) {
          const ap = [...a], am = [...a], bp = [...b], bm = [...b];
          ap[c] += h; am[c] -= h; bp[c] += h; bm[c] -= h;
          expect(r.g1[c]).toBeCloseTo((E(ap, b) - E(am, b)) / (2 * h), 4);
          expect(r.g2[c]).toBeCloseTo((E(a, bp) - E(a, bm)) / (2 * h), 4);
        }
      }
    }
    // below the onset the term adds exactly nothing; above it it adds energy
    const base = (k: number, s: number) => stretching([s, 0, 0], [0, s, 0], 1, 0, 0, 1, 0.5, 10, 30, model.slope, k).value;
    expect(base(900, 1.02)).toBe(base(0, 1.02));
    expect(base(900, 1.3)).toBeGreaterThan(base(0, 1.3));
  });

  it('bend gradient matches finite differences, including a folded hinge', () => {
    for (let seed = 1; seed <= 4; seed++) {
      const x = jitter(model, 0.04, seed + 10);
      const g = evaluateEnergy(model, x, { inertial: x });
      expect(fdError((p) => evaluateEnergy(model, p, { inertial: x }).values.bend, x, g.terms.bend)).toBeLessThan(1e-5);
    }
    // fold the sheet about the row between j = 1 and j = 2 by about 160 degrees (columns 2..4 swing up and over)
    const x = Float64Array.from(model.rest);
    const a = (160 * Math.PI) / 180;
    const pivotY = x[(1 * 5 + 0) * 3 + 1] - 0.5 * (x[(1 * 5) * 3 + 1] - x[(2 * 5) * 3 + 1]);
    for (let j = 2; j < 4; j++) {
      for (let i = 0; i < 5; i++) {
        const k = (j * 5 + i) * 3;
        const d = x[k + 1] - pivotY;
        x[k + 1] = pivotY + d * Math.cos(a);
        x[k + 2] = d * Math.sin(a);
      }
    }
    const bend = evaluateEnergy(model, x, { inertial: x });
    expect(bend.values.bend).toBeGreaterThan(1e-9);
    expect(fdError((p) => evaluateEnergy(model, p, { inertial: x }).values.bend, x, bend.terms.bend, 1e-7)).toBeLessThan(1e-5);
  });

  it('body contact and friction gradients match finite differences', () => {
    const sphere: ClothCollider = { kind: 'sphere', center: [0.25, 0.1, 0.0], radius: 0.18 };
    const sphere0: ClothCollider = { kind: 'sphere', center: [0.245, 0.1, 0.002], radius: 0.18 };
    const x = Float64Array.from(model.rest);
    const r = rng(7);
    // lay the sheet on the sphere's skin: some vertices in contact (0 < pen < radius), tangential motion around eps
    for (let v = 0; v < model.count; v++) {
      const dx = x[v * 3] - 0.25, dy = x[v * 3 + 1] - 0.1;
      x[v * 3 + 2] = Math.sqrt(Math.max(0.18 * 0.18 - dx * dx - dy * dy, 0)) + 0.18 * 0 + (r() - 0.5) * 0.002 + 0.0015;
    }
    const cur = Float64Array.from(x);
    for (let k = 0; k < cur.length; k++) cur[k] -= (r() - 0.5) * 6e-5;
    const planes = colliderPlanes(x, [sphere0], [sphere], 3);
    const base = evaluateEnergy(model, x, { inertial: x, current: cur, planes });
    expect(base.values.bodyContact).toBeGreaterThan(0);
    expect(base.values.bodyFriction).toBeGreaterThan(0);
    const f = (t: TermName) => (p: Float64Array) => evaluateEnergy(model, p, { inertial: x, current: cur, planes, frozenLoads: base.loads }).values[t];
    expect(fdError(f('bodyContact'), x, base.terms.bodyContact, 1e-8)).toBeLessThan(1e-5);
    expect(fdError(f('bodyFriction'), x, base.terms.bodyFriction, 1e-9)).toBeLessThan(1e-5);
  });

  it('contact potential and friction pieces behave', () => {
    const rad = 0.002;
    const [v0, l0] = contactPotential(0.003, rad, 1000);
    expect(v0).toBe(0);
    expect(l0).toBe(0);
    const [v1, l1] = contactPotential(0.001, rad, 1000);
    expect(l1).toBeCloseTo(1000 * 0.5 * 0.001, 12);
    expect(v1).toBeCloseTo((l1 * 0.001) / 3, 14);
    // friction: no tangent motion = no force; beyond eps the force is the full load
    expect(frictionWork([0, 0, 0.5], [0, 0, 1], 2, 1e-3).grad).toEqual([0, 0, 0]);
    const far = frictionWork([1, 0, 0], [0, 0, 1], 2, 1e-3);
    expect(far.grad[0]).toBeCloseTo(2, 12);
    expect(far.value).toBeCloseTo(2 * (1 - 1e-3 / 3), 12);
  });

  it('every term sums into the gradient and pinned vertices are zero', () => {
    const x = jitter(model, 0.03, 3);
    const pl = colliderPlanes(x, null, [{ kind: 'plane', normal: [0, 1, 0], offset: 0.1 }]);
    const r = evaluateEnergy(model, x, { inertial: jitter(model, 0.01, 4), planes: pl });
    for (let v = 0; v < model.count; v++) {
      for (let c = 0; c < 3; c++) {
        let s = 0;
        for (const t of TERM_NAMES) s += r.terms[t][v * 3 + c];
        expect(r.gradient[v * 3 + c]).toBeCloseTo(model.pinned[v] ? 0 : s, 12);
      }
    }
    expect(model.pinned[0]).toBe(1);
  });

  it('f32 mode stays within 1e-5 of float64 and is deterministic', () => {
    const x = jitter(model, 0.03, 5);
    const y = jitter(model, 0.03, 6);
    const pl = colliderPlanes(x, null, [{ kind: 'sphere', center: [0.25, 0.1, 0], radius: 0.2 }]);
    const a = evaluateEnergy(model, x, { inertial: y, planes: pl });
    const b = evaluateEnergy(model, x, { inertial: y, planes: pl, f32: true });
    const c = evaluateEnergy(model, x, { inertial: y, planes: pl, f32: true });
    expect(b.gradient).toBeInstanceOf(Float32Array);
    expect(Array.from(b.gradient)).toEqual(Array.from(c.gradient));
    let gmax = 0, err = 0;
    for (let k = 0; k < a.gradient.length; k++) {
      gmax = Math.max(gmax, Math.abs(a.gradient[k]));
      err = Math.max(err, Math.abs(a.gradient[k] - b.gradient[k]));
    }
    expect(err / gmax).toBeLessThan(1e-5);
  });
});

describe('colliderPlanes', () => {
  const pt = (x: number, y: number, z: number) => Float64Array.from([x, y, z]);
  const planeOf = (p: Float64Array, prev: ClothCollider[] | null, next: ClothCollider[]) => {
    const r = colliderPlanes(p, prev, next, 4);
    return { point: Array.from(r.points.slice(0, 3)), normal: Array.from(r.normals.slice(0, 3)), motion: Array.from(r.motion.slice(0, 3)), r };
  };

  it('sphere: surface point, outward normal, and the motion of the surface', () => {
    const next: ClothCollider = { kind: 'sphere', center: [1, 0, 0], radius: 1 };
    const prev: ClothCollider = { kind: 'sphere', center: [0.9, 0, 0], radius: 1 };
    const a = planeOf(pt(3, 0, 0), [prev], [next]);
    expect(a.point).toEqual([2, 0, 0]);
    expect(a.normal).toEqual([1, 0, 0]);
    expect(a.motion[0]).toBeCloseTo(0.1, 12);
  });

  it('capsule: nearest point on the axis, clamped at the ends', () => {
    const c: ClothCollider = { kind: 'capsule', a: [0, 0, 0], b: [0, 2, 0], radius: 0.5 };
    const side = planeOf(pt(2, 1, 0), null, [c]);
    expect(side.point).toEqual([0.5, 1, 0]);
    const end = planeOf(pt(0, 4, 0), null, [c]);
    expect(end.point[1]).toBeCloseTo(2.5, 12);
    expect(end.normal).toEqual([0, 1, 0]);
  });

  it('box: outside face, inside pushes out through the nearest face, rotated box', () => {
    const b: ClothCollider = { kind: 'box', center: [0, 0, 0], half: [1, 1, 1] };
    const o = planeOf(pt(3, 0.3, 0.2), null, [b]);
    expect(o.point).toEqual([1, 0.3, 0.2]);
    expect(o.normal).toEqual([1, 0, 0]);
    const i = planeOf(pt(0.2, 0.9, 0), null, [b]);
    expect(i.normal).toEqual([0, 1, 0]);
    expect(i.point[1]).toBe(1);
    const s = Math.SQRT1_2;
    const rot: ClothCollider = { kind: 'box', center: [0, 0, 0], half: [1, 1, 1], rot: [0, 0, s, s] }; // 90 degrees about z: local x -> world y
    const r = planeOf(pt(0, 3, 0), null, [rot]);
    expect(r.normal[1]).toBeCloseTo(1, 12);
    expect(r.point[1]).toBeCloseTo(1, 12);
  });

  it('plane: point on the plane, motion along the normal; k nearest are sorted and the rest padded', () => {
    const p: ClothCollider = { kind: 'plane', normal: [0, 2, 0], offset: 0.4 };
    const p0: ClothCollider = { kind: 'plane', normal: [0, 2, 0], offset: 0.2 };
    const a = planeOf(pt(1, 3, 1), [p0], [p]);
    expect(a.point[0]).toBe(1);
    expect(a.point[1]).toBeCloseTo(0.2, 12);
    expect(a.motion[1]).toBeCloseTo(0.1, 12);
    const two = colliderPlanes(pt(0, 5, 0), null, [{ kind: 'sphere', center: [0, 0, 0], radius: 1 }, p], 3);
    expect(two.normals[1]).toBe(1);
    expect(two.points[1]).toBeCloseTo(1, 12);
    expect(two.points[4]).toBeCloseTo(0.2, 12); // the sphere (gap 4) comes first, then the plane (gap 4.6)
    expect(two.points[3 * 2 + 1]).toBe(-1e8); // third slot padded
  });
});
