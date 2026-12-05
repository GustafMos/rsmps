import { describe, expect, it } from 'vitest';
import { buildRockGeometry, cachedRockMesh, ROCK_KINDS, rockColors, type RockColor, type RockShape } from './rock-gen';

const shape = (o: Partial<RockShape> = {}): RockShape => ({ kind: 'boulder', seed: 1, size: 1, roughness: 0.5, sharp: 0.35, detail: 'normal', stretch: [1, 1, 1], flat: false, ...o });
const color: RockColor = { color: [0.5, 0.5, 0.5], pictured: false, moss: 0, mossColor: [0.3, 0.5, 0.15], variation: 0.5, seed: 1 };

describe('rock generator', () => {
  it('is deterministic', () => {
    const a = buildRockGeometry(shape()), b = buildRockGeometry(shape());
    expect(Array.from(a.positions)).toEqual(Array.from(b.positions));
    expect(Array.from(a.normals)).toEqual(Array.from(b.normals));
  });
  it('different seeds give different rocks', () => {
    const a = buildRockGeometry(shape({ seed: 1 })), b = buildRockGeometry(shape({ seed: 2 }));
    expect(a.triangleCount).toBe(b.triangleCount);
    expect(Array.from(a.positions)).not.toEqual(Array.from(b.positions));
  });
  it('stands on y = 0, centred, with the longest side equal to the size, for every kind', () => {
    for (const kind of ROCK_KINDS) {
      const g = buildRockGeometry(shape({ kind, size: 2 }));
      expect(g.bounds.min[1]).toBeCloseTo(0, 5);
      const ext = [0, 1, 2].map((i) => g.bounds.max[i] - g.bounds.min[i]);
      expect(Math.max(...ext)).toBeGreaterThan(1.99);
      expect(Math.max(...ext)).toBeLessThanOrEqual(2.0001);
      for (const v of g.positions) expect(Number.isFinite(v)).toBe(true);
      for (let i = 1; i < g.positions.length; i += 3) expect(g.positions[i]).toBeGreaterThanOrEqual(-1e-5);
    }
  });
  it('the kinds look different (proportions)', () => {
    const h = (kind: RockShape['kind']) => { const b = buildRockGeometry(shape({ kind })).bounds; return (b.max[1] - b.min[1]) / Math.max(b.max[0] - b.min[0], b.max[2] - b.min[2]); };
    expect(h('slab')).toBeLessThan(0.4);
    expect(h('standing')).toBeGreaterThan(1.5);
    expect(h('shard')).toBeGreaterThan(h('boulder'));
  });
  it('stays under the triangle budget by default and on every detail level', () => {
    expect(buildRockGeometry(shape()).triangleCount).toBeLessThan(5000);
    expect(buildRockGeometry(shape({ detail: 'low' })).triangleCount).toBeLessThan(buildRockGeometry(shape()).triangleCount);
    expect(buildRockGeometry(shape({ detail: 'high' })).triangleCount).toBeLessThan(6000);
  });
  it('sharp edges change the shape; unit normals; faces point outward', () => {
    const smooth = buildRockGeometry(shape({ sharp: 0 })), sharp = buildRockGeometry(shape({ sharp: 1 }));
    expect(Array.from(smooth.positions)).not.toEqual(Array.from(sharp.positions));
    const g = buildRockGeometry(shape());
    const c = [0, 1, 2].map((i) => (g.bounds.min[i] + g.bounds.max[i]) / 2);
    let outward = 0;
    for (let v = 0; v < g.positions.length / 3; v++) {
      expect(Math.hypot(g.normals[v * 3], g.normals[v * 3 + 1], g.normals[v * 3 + 2])).toBeCloseTo(1, 4);
      if ((g.positions[v * 3] - c[0]) * g.normals[v * 3] + (g.positions[v * 3 + 1] - c[1]) * g.normals[v * 3 + 1] + (g.positions[v * 3 + 2] - c[2]) * g.normals[v * 3 + 2] > 0) outward++;
    }
    expect(outward / (g.positions.length / 3)).toBeGreaterThan(0.9);
  });
  it('moss tints the faces that look up and not the ones that look down', () => {
    const g = buildRockGeometry(shape());
    const bare = rockColors(g, color), mossy = rockColors(g, { ...color, moss: 1 });
    let up = 0, upGreen = 0;
    for (let v = 0; v < g.positions.length / 3; v++) {
      if (g.normals[v * 3 + 1] > 0.9) { up++; if (mossy[v * 4 + 1] > mossy[v * 4]) upGreen++; }
      if (g.normals[v * 3 + 1] < -0.5) expect([mossy[v * 4], mossy[v * 4 + 1], mossy[v * 4 + 2]]).toEqual([bare[v * 4], bare[v * 4 + 1], bare[v * 4 + 2]]);
    }
    expect(up).toBeGreaterThan(0);
    expect(upGreen / up).toBeGreaterThan(0.8);
  });
  it('caches meshes by shape and colour', () => {
    expect(cachedRockMesh(shape(), color)).toBe(cachedRockMesh(shape(), color));
    expect(cachedRockMesh(shape({ seed: 2 }), color)).not.toBe(cachedRockMesh(shape(), color));
  });
});
