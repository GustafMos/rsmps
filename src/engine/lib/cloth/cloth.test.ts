import { describe, expect, it } from 'vitest';
import { Cloth, particleIndex } from './solver';
import { clothSettings, QUALITY, type Quality } from './presets';
import type { ClothCollider, ClothSettings, ClothWind } from './types';
import { budget } from '../../test-budget';

const FPS = 24;
const QUALITIES: Quality[] = ['phone', 'normal', 'high'];

/** A flag-like sheet pinned along its left edge (column 0), standing in the x-y plane. */
function flag(q: Quality, over: Partial<ClothSettings> = {}): { cloth: Cloth; pins: number[] } {
  const probe = clothSettings({ width: 1.5, height: 1, fabric: 'cotton', quality: q, fps: FPS, pins: [] });
  const pins: number[] = [];
  for (let j = 0; j < probe.ny; j++) pins.push(particleIndex(probe.nx, 0, j));
  const cloth = new Cloth({ ...probe, pins, ...over });
  cloth.reset(cloth.flatPose());
  return { cloth, pins };
}
const finite = (a: Float64Array): boolean => a.every((v) => Number.isFinite(v) && Math.abs(v) < 1e3);

describe('pins', () => {
  it('stay exactly on their target, which may move every frame', () => {
    const { cloth, pins } = flag('normal');
    const target = new Float64Array(pins.length * 3);
    for (let f = 1; f <= 60; f++) {
      const shift = Math.sin(f * 0.2) * 0.5;
      pins.forEach((p, i) => {
        target[i * 3] = cloth.pos[p * 3] * 0 + shift; // the whole hoist edge walks along x
        target[i * 3 + 1] = 1 - (Math.floor(p / cloth.nx) / (cloth.ny - 1)) * 1;
        target[i * 3 + 2] = 0;
      });
      cloth.step({ pins: target });
      for (let i = 0; i < pins.length; i++) {
        const p = pins[i] * 3;
        expect(Math.abs(cloth.pos[p] - target[i * 3])).toBeLessThan(1e-9);
        expect(Math.abs(cloth.pos[p + 1] - target[i * 3 + 1])).toBeLessThan(1e-9);
      }
    }
  });

  it('a moving pin drags the cloth along', () => {
    const { cloth, pins } = flag('normal');
    const target = new Float64Array(pins.length * 3);
    for (let f = 1; f <= 48; f++) {
      pins.forEach((p, i) => {
        target[i * 3] = f * 0.05;
        target[i * 3 + 1] = 1 - (Math.floor(p / cloth.nx) / (cloth.ny - 1));
      });
      cloth.step({ pins: target });
    }
    const far = particleIndex(cloth.nx, cloth.nx - 1, 0) * 3;
    expect(cloth.pos[far]).toBeGreaterThan(2.0);
    expect(finite(cloth.pos)).toBe(true);
  });
});

describe('hanging cloth', () => {
  for (const q of QUALITIES) {
    it(`settles and stays finite for 600 frames (${q})`, () => {
      const { cloth } = flag(q);
      let last = 0;
      for (let f = 0; f < 600; f++) {
        cloth.step({});
        if (f === 540) last = cloth.pos[(cloth.count - 1) * 3 + 1];
      }
      expect(finite(cloth.pos)).toBe(true);
      // it hangs: the free corner is below the hoist edge and no longer moving much
      const now = cloth.pos[(cloth.count - 1) * 3 + 1];
      expect(now).toBeLessThan(0.6);
      expect(Math.abs(now - last)).toBeLessThan(0.06);
      // links do not stretch much (the hoist edge is rigid, the rest hangs under its own weight)
      const a = particleIndex(cloth.nx, 0, 0) * 3, b = particleIndex(cloth.nx, 0, cloth.ny - 1) * 3;
      const len = Math.hypot(cloth.pos[a] - cloth.pos[b], cloth.pos[a + 1] - cloth.pos[b + 1], cloth.pos[a + 2] - cloth.pos[b + 2]);
      expect(len).toBeCloseTo(1, 5);
    });

    it(`stays finite in a gale (${q})`, () => {
      const { cloth } = flag(q);
      const wind: ClothWind = { velocity: [25, 0, 3], gust: 1, turbulence: 1 };
      for (let f = 0; f < 600; f++) cloth.step({ wind });
      expect(finite(cloth.pos)).toBe(true);
    });
  }
});

describe('wind', () => {
  it('moves a flag downwind and makes it flap', () => {
    const { cloth } = flag('normal');
    const wind: ClothWind = { velocity: [0, 0, 8], gust: 0.3, turbulence: 0.4 };
    for (let f = 0; f < 120; f++) cloth.step({ wind });
    let z = 0;
    for (let p = 0; p < cloth.count; p++) z += cloth.pos[p * 3 + 2];
    expect(z / cloth.count).toBeGreaterThan(0.1); // blown toward +z
    // still air: it hangs instead
    const calm = flag('normal');
    for (let f = 0; f < 120; f++) calm.cloth.step({});
    let zc = 0;
    for (let p = 0; p < calm.cloth.count; p++) zc += calm.cloth.pos[p * 3 + 2];
    expect(Math.abs(zc / calm.cloth.count)).toBeLessThan(0.01);
  });

  it('a flag in a wind along its own plane streams out and moves in z', () => {
    const { cloth } = flag('normal');
    const wind: ClothWind = { velocity: [8, 0, 0], gust: 0.4, turbulence: 0.5 };
    let zmin = 1e9, zmax = -1e9, reach = 0;
    for (let f = 0; f < 240; f++) {
      cloth.step({ wind });
      if (f > 60) {
        const k = (particleIndex(cloth.nx, cloth.nx - 1, 0)) * 3;
        zmin = Math.min(zmin, cloth.pos[k + 2]); zmax = Math.max(zmax, cloth.pos[k + 2]);
        reach = Math.max(reach, cloth.pos[k]);
      }
    }
    expect(zmax - zmin).toBeGreaterThan(0.05);
    expect(reach).toBeGreaterThan(1.0);
  });
});

describe('colliders', () => {
  const free = (q: Quality): Cloth => {
    const s = clothSettings({ width: 1.2, height: 1.2, fabric: 'cotton', quality: q, fps: FPS, pins: [] });
    const c = new Cloth(s);
    // lying flat, face up, 0.6 m above the origin
    const pos = new Float64Array(c.count * 3);
    for (let j = 0; j < c.ny; j++) for (let i = 0; i < c.nx; i++) {
      const k = (j * c.nx + i) * 3;
      pos[k] = (i / (c.nx - 1) - 0.5) * 1.2; pos[k + 1] = 0.6; pos[k + 2] = (j / (c.ny - 1) - 0.5) * 1.2;
    }
    c.reset(pos);
    return c;
  };
  const minDistTo = (c: Cloth, dist: (x: number, y: number, z: number) => number): number => {
    let m = 1e9;
    for (let p = 0; p < c.count; p++) m = Math.min(m, dist(c.pos[p * 3], c.pos[p * 3 + 1], c.pos[p * 3 + 2]));
    return m;
  };

  for (const q of QUALITIES) {
    it(`cloth dropped on a sphere does not go inside it (${q})`, () => {
      const c = free(q);
      const col: ClothCollider = { kind: 'sphere', center: [0, 0, 0], radius: 0.3 };
      for (let f = 0; f < 240; f++) c.step({ colliders: [col] });
      expect(finite(c.pos)).toBe(true);
      const m = minDistTo(c, (x, y, z) => Math.hypot(x, y, z) - 0.3);
      expect(m).toBeGreaterThan(c.settings.thickness * 0.9);
      // and it rests on top, not on the ground far below
      expect(c.pos[(Math.floor(c.ny / 2) * c.nx + Math.floor(c.nx / 2)) * 3 + 1]).toBeGreaterThan(0.25);
    });

    it(`cloth dropped on a capsule does not go inside it (${q})`, () => {
      const c = free(q);
      const col: ClothCollider = { kind: 'capsule', a: [-0.5, 0, 0], b: [0.5, 0, 0], radius: 0.12 };
      for (let f = 0; f < 240; f++) c.step({ colliders: [col] });
      const m = minDistTo(c, (x, y, z) => {
        const t = Math.min(0.5, Math.max(-0.5, x));
        return Math.hypot(x - t, y, z) - 0.12;
      });
      expect(m).toBeGreaterThan(c.settings.thickness * 0.9);
      // it drapes over the capsule: the middle sits on it, the sides hang lower
      const mid = (Math.floor(c.ny / 2) * c.nx + Math.floor(c.nx / 2)) * 3 + 1;
      expect(c.pos[mid]).toBeGreaterThan(0.1);
    });
  }

  it('a box and a ground plane hold the cloth up', () => {
    const c = free('normal');
    const cols: ClothCollider[] = [
      { kind: 'box', center: [0, 0.1, 0], half: [0.2, 0.1, 0.2], rot: [0, Math.sin(0.4), 0, Math.cos(0.4)] },
      { kind: 'plane', normal: [0, 1, 0], offset: -0.2 },
    ];
    for (let f = 0; f < 300; f++) c.step({ colliders: cols });
    expect(finite(c.pos)).toBe(true);
    let lowest = 1e9;
    for (let p = 0; p < c.count; p++) lowest = Math.min(lowest, c.pos[p * 3 + 1]);
    expect(lowest).toBeGreaterThan(-0.2 + c.settings.thickness * 0.8);
  });

  it('a moving collider pushes the cloth instead of tunnelling through it', () => {
    const c = free('normal');
    // a sphere rises through the sheet from below at 3 m/s
    let y = -0.5;
    for (let f = 0; f < 60; f++) {
      y += 3 / FPS;
      c.step({ colliders: [{ kind: 'sphere', center: [0, y, 0], radius: 0.25 }] });
    }
    // the sphere is now at y = 1.0: the cloth must be above it, not below with the sphere poking through
    const mid = (Math.floor(c.ny / 2) * c.nx + Math.floor(c.nx / 2)) * 3;
    expect(c.pos[mid + 1]).toBeGreaterThan(y);
    expect(finite(c.pos)).toBe(true);
  });
});

describe('determinism and speed', () => {
  it('the same inputs give identical positions', () => {
    const run = () => {
      const { cloth } = flag('normal');
      const wind: ClothWind = { velocity: [6, 0, 1], gust: 0.5, turbulence: 0.5 };
      for (let f = 0; f < 90; f++) cloth.step({ wind, colliders: [{ kind: 'sphere', center: [0.7, 0.2, 0.3], radius: 0.2 }] });
      return Array.from(cloth.pos);
    };
    expect(run()).toEqual(run());
  });

  it('presets have the particle counts of the three qualities', () => {
    expect(QUALITY.phone.long).toBeLessThan(QUALITY.normal.long);
    expect(QUALITY.normal.long).toBeLessThan(QUALITY.high.long);
  });
});

describe('cost', () => {
  it('a Normal cloth steps in under 4 ms per frame', () => {
    const { cloth } = flag('normal');
    const wind: ClothWind = { velocity: [6, 0, 0], gust: 0.4, turbulence: 0.4 };
    for (let f = 0; f < 30; f++) cloth.step({ wind }); // warm up
    let best = Infinity;
    for (let rep = 0; rep < 3; rep++) {
      const t0 = performance.now();
      for (let f = 0; f < 60; f++) cloth.step({ wind });
      best = Math.min(best, (performance.now() - t0) / 60);
    }
    expect(best).toBeLessThan(budget(4)); // 4 ms on a developer machine, scaled on CI (shared runner)
  });
});
