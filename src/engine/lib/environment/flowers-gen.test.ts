import { describe, expect, it } from 'vitest';
import { buildFlowers, flowerColors, FLOWER_KINDS, type FlowerLook, type FlowerShape } from './flowers-gen';
import { swayPositions, windClock } from './grass-gen';

const shape = (o: Partial<FlowerShape> = {}): FlowerShape => ({ kind: 'daisy', seed: 1, height: 0, count: 5, petalSize: 1, petalCount: 0, detail: 'normal', ...o });
const look: FlowerLook = { petal: [0.96, 0.96, 0.92, 1], centre: [0.96, 0.76, 0.1, 1], leaf: [0.2, 0.46, 0.16, 1], picture: false, variety: 0.4, variant: 0 };
const key = (a: Float32Array) => Array.from(a.slice(0, 300)).join();
const tris = (f: ReturnType<typeof buildFlowers>) => f.plant.mesh.triangleCount + f.petals.mesh.triangleCount;

describe('flowers-gen', () => {
  it('is deterministic and seeds differ', () => {
    const a = buildFlowers(shape(), look), b = buildFlowers(shape(), look), c = buildFlowers(shape({ seed: 2 }), look);
    expect(key(a.plant.mesh.positions)).toBe(key(b.plant.mesh.positions));
    expect(key(a.petals.mesh.positions)).not.toBe(key(c.petals.mesh.positions));
  });
  it.each(FLOWER_KINDS)('%s stands on y = 0, has petals, and is lean', (kind) => {
    const f = buildFlowers(shape({ kind, petalCount: 0 }), kind === 'mix' ? { ...look, petal: [] } : look);
    expect(f.plant.mesh.bounds.min[1]).toBeGreaterThan(-1e-4);
    expect(f.plant.mesh.bounds.min[1]).toBeLessThan(0.01);
    expect(f.petals.mesh.triangleCount).toBeGreaterThan(10);
    expect(Math.max(f.plant.mesh.bounds.max[1], f.petals.mesh.bounds.max[1])).toBeGreaterThan(0.2);
    expect(tris(f)).toBeLessThan(3000);
    expect(tris(buildFlowers(shape({ kind, count: 24, detail: 'high' }), look))).toBeLessThan(8000);
  });
  it('Count adds stems, petal count and size change the heads, Low is lighter', () => {
    expect(tris(buildFlowers(shape({ count: 10 }), look))).toBeGreaterThan(tris(buildFlowers(shape({ count: 3 }), look)) * 2);
    expect(buildFlowers(shape({ petalCount: 20 }), look).petals.mesh.triangleCount).toBeGreaterThan(buildFlowers(shape({ petalCount: 6 }), look).petals.mesh.triangleCount);
    expect(tris(buildFlowers(shape({ detail: 'low' }), look))).toBeLessThan(tris(buildFlowers(shape(), look)));
    expect(buildFlowers(shape({ height: 1 }), look).plant.mesh.bounds.max[1]).toBeGreaterThan(0.8);
  });
  it('kinds use their own colours until one is set', () => {
    expect(flowerColors('poppy', look.petal, look.centre).petal).not.toEqual(look.petal);
    expect(flowerColors('poppy', [0, 0, 1, 1], look.centre).petal).toEqual([0, 0, 1, 1]);
    expect(flowerColors('mix', look.petal, look.centre).petal).toBeNull();
  });
  it('wind keeps counts and loops', () => {
    const f = buildFlowers(shape(), look);
    const clock = (ph: number) => windClock({ seconds: ph * 4, phase: ph, loop: true, duration: 4 });
    const a = swayPositions(f.petals.mesh.positions, f.petals.frac, f.petals.phase, 0.3, 6, clock(0.2));
    const b = swayPositions(f.petals.mesh.positions, f.petals.frac, f.petals.phase, 0.3, 6, clock(0.5));
    expect(a.length).toBe(f.petals.mesh.positions.length);
    expect(key(a)).not.toBe(key(b));
    const s = swayPositions(f.plant.mesh.positions, f.plant.frac, f.plant.phase, 0.3, 6, clock(0));
    const e = swayPositions(f.plant.mesh.positions, f.plant.frac, f.plant.phase, 0.3, 6, clock(1));
    for (let i = 0; i < s.length; i++) expect(Math.abs(s[i] - e[i])).toBeLessThan(1e-4);
  });
});
