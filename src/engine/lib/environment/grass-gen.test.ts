import { describe, expect, it } from 'vitest';
import { buildGrass, GRASS_KINDS, grassColors, swayPositions, windClock, type GrassShape, type GrassLook } from './grass-gen';

const shape = (o: Partial<GrassShape> = {}): GrassShape => ({ kind: 'meadow', seed: 1, height: 0, patch: 0.5, thickness: 0.5, width: 1, bend: 1, detail: 'normal', ...o });
const look: GrassLook = { root: [0.2, 0.45, 0.12, 1], tip: [0.58, 0.78, 0.28, 1], picture: false, variety: 0.4, variant: 0 };
const key = (a: Float32Array) => Array.from(a.slice(0, 300)).join();

describe('grass-gen', () => {
  it('is deterministic and seeds differ', () => {
    const a = buildGrass(shape(), look), b = buildGrass(shape(), look), c = buildGrass(shape({ seed: 2 }), look);
    expect(key(a.mesh.positions)).toBe(key(b.mesh.positions));
    expect(key(a.mesh.positions)).not.toBe(key(c.mesh.positions));
  });
  it.each(GRASS_KINDS)('%s stands on y = 0 inside its patch and stays under the phone triangle budget', (kind) => {
    for (const detail of ['low', 'normal', 'high'] as const) {
      const m = buildGrass(shape({ kind, detail, thickness: 1 }), look).mesh;
      expect(m.triangleCount).toBeGreaterThan(10);
      expect(m.triangleCount).toBeLessThanOrEqual({ low: 1800, normal: 4000, high: 8000 }[detail]);
      expect(m.bounds.min[1]).toBeGreaterThan(-1e-4);
      expect(m.bounds.max[1]).toBeGreaterThan(0.05);
    }
    expect(buildGrass(shape({ kind }), look).mesh.triangleCount).toBeLessThan(4000);
  });
  it('Height, Thickness and Low detail change the clump', () => {
    const tall = buildGrass(shape({ height: 1.5 }), look).mesh;
    expect(tall.bounds.max[1]).toBeGreaterThan(1.2);
    expect(tall.bounds.max[1]).toBeLessThan(1.6);
    const thin = buildGrass(shape({ thickness: 0.1 }), look).mesh.triangleCount;
    const thick = buildGrass(shape({ thickness: 0.9 }), look).mesh.triangleCount;
    expect(thick).toBeGreaterThan(thin * 2);
    expect(buildGrass(shape({ detail: 'low' }), look).mesh.triangleCount).toBeLessThan(buildGrass(shape(), look).mesh.triangleCount);
  });
  it('colours run from root to tip and a picture makes them grey-white', () => {
    const m = buildGrass(shape(), look).mesh;
    let rootG = 0, tipG = 0;
    for (let i = 0; i < m.vertexCount; i++) (m.positions[i * 3 + 1] < 0.05 ? (rootG = m.colors[i * 4 + 1]) : (tipG = m.colors[i * 4 + 1]));
    expect(rootG).toBeLessThan(tipG + 200);
    const pic = buildGrass(shape(), { ...look, picture: true }).mesh;
    expect(Math.abs(pic.colors[0] - pic.colors[1])).toBeLessThan(3);
    expect(grassColors('dry', look.root, look.tip).root).not.toEqual(look.root);
    expect(grassColors('dry', [1, 0, 0, 1], look.tip).root).toEqual([1, 0, 0, 1]);
  });
  it('wind keeps counts, root stays put, and loops', () => {
    const g = buildGrass(shape(), look);
    const clock = (ph: number) => windClock({ seconds: ph * 4, phase: ph, loop: true, duration: 4 });
    expect(swayPositions(g.mesh.positions, g.frac, g.phase, 0.6, 0, clock(0.3))).toBe(g.mesh.positions);
    const a = swayPositions(g.mesh.positions, g.frac, g.phase, 0.6, 6, clock(0.3));
    const b = swayPositions(g.mesh.positions, g.frac, g.phase, 0.6, 6, clock(0.6));
    expect(a.length).toBe(g.mesh.positions.length);
    expect(key(a)).not.toBe(key(b));
    const s = swayPositions(g.mesh.positions, g.frac, g.phase, 0.6, 6, clock(0));
    const e = swayPositions(g.mesh.positions, g.frac, g.phase, 0.6, 6, clock(1));
    for (let i = 0; i < s.length; i++) expect(Math.abs(s[i] - e[i])).toBeLessThan(1e-4);
    for (let i = 0; i < g.frac.length; i++) if (g.frac[i] === 0) expect(a[i * 3]).toBe(g.mesh.positions[i * 3]);
  });
});
