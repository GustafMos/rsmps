import { beforeEach, describe, expect, it } from 'vitest';
import { clearClothRuns, clothRunsStarted, clothSignature, getClothRun, MAX_RUN_FRAMES, RUN_BYTES, ClothRun } from './run';
import { flagFrame, flagLayout, flagMesh, poleMesh, type FlagSpec } from './flag';

const spec: FlagSpec = { aspect: 1.5, width: 1.5, wind: 5, windDir: 0, gusts: 0.5, fabric: 'cotton', pole: true, quality: 'normal', fps: 24 };
const setup = (s: FlagSpec = spec) => {
  const l = flagLayout(s);
  return { l, sig: clothSignature(l.settings, JSON.stringify(s)), run: { settings: l.settings, start: l.start, warmup: l.warmup } };
};

beforeEach(() => clearClothRuns());

describe('frame cache', () => {
  it('steps once per frame and gives the same frames when scrubbing or jumping', async () => {
    const { l, sig, run } = setup();
    const r = getClothRun(sig, run);
    const asked: number[] = [];
    const inputs = (k: number) => (asked.push(k), flagFrame(l));
    expect(await r.ensure(30, inputs)).toBe(30);
    expect(asked[0]).toBe(0);
    expect(asked.slice(1)).toEqual(Array.from({ length: 30 }, (_, i) => i + 1)); // each frame once, in order
    const f10 = Array.from(r.positions(10)!);
    await r.ensure(5, inputs); // scrub back: nothing new is stepped
    expect(asked.length).toBe(31);
    expect(Array.from(r.positions(10)!)).toEqual(f10);
    // a cold run reaches the same numbers
    clearClothRuns();
    const cold = getClothRun(sig, run);
    await cold.ensure(10, () => flagFrame(l));
    expect(Array.from(cold.positions(10)!)).toEqual(f10);
  });

  it('shares a run by signature and starts a new one when a setting changes', async () => {
    const a = setup();
    const b = setup({ ...spec, wind: 6 });
    const n = clothRunsStarted();
    expect(getClothRun(a.sig, a.run)).toBe(getClothRun(a.sig, a.run));
    expect(clothRunsStarted()).toBe(n + 1);
    expect(getClothRun(b.sig, b.run)).not.toBe(getClothRun(a.sig, a.run));
    expect(clothRunsStarted()).toBe(n + 2);
  });

  it('keeps memory bounded: the number of kept frames follows a byte budget', () => {
    for (const q of ['phone', 'normal', 'high'] as const) {
      const { l } = setup({ ...spec, quality: q });
      const r = new ClothRun({ settings: l.settings, start: l.start });
      expect(r.maxFrames * l.settings.nx * l.settings.ny * 12).toBeLessThanOrEqual(RUN_BYTES);
      expect(r.maxFrames).toBeLessThanOrEqual(MAX_RUN_FRAMES);
    }
  });

  it('holds its last frame past the cap', async () => {
    const { run } = setup({ ...spec, quality: 'high' });
    const r = new ClothRun({ ...run, warmup: 0 });
    const at = await r.ensure(r.maxFrames + 500, () => ({}));
    expect(at).toBe(r.maxFrames - 1);
  }, 120000);

  it('a moving pin is followed by the cloth (a cape on moving shoulders)', async () => {
    const { l, run } = setup({ ...spec, wind: 0 });
    const r = new ClothRun({ ...run, warmup: 0 });
    const targets = (k: number) => {
      const t = new Float64Array(l.pinTargets);
      for (let i = 0; i < t.length; i += 3) t[i + 2] += k * 0.03;
      return { pins: t };
    };
    await r.ensure(40, targets);
    const p = r.positions(40)!;
    const pin0 = l.settings.pins[0] * 3;
    expect(p[pin0 + 2]).toBeCloseTo(l.pinTargets[2] + 40 * 0.03, 3);
  });
});

describe('flag mesh', () => {
  it('builds a double-sided live mesh with fixed bounds, uvs with v = 0 on top and finite normals', () => {
    const l = flagLayout(spec);
    const mat = { baseColor: [1, 1, 1, 1] as [number, number, number, number], doubleSided: false, alphaMode: 'opaque' as const, alphaCutoff: 0.5, texture: null };
    const m = flagMesh(l, l.start, 'n/1', mat);
    expect(m.liveKey).toBe('n/1');
    expect(m.materials[0].doubleSided).toBe(true);
    expect(m.vertexCount).toBe(l.settings.nx * l.settings.ny);
    expect(m.normals.every((v) => Number.isFinite(v))).toBe(true);
    expect(m.uvs[1]).toBe(0);
    expect(m.uvs[m.uvs.length - 1]).toBe(1);
    // flat flag in a wind along its plane: the normals face the camera (-z) or away from it, never along the cloth
    expect(Math.abs(m.normals[2])).toBeGreaterThan(0.9);
    expect(poleMesh(l)).toBe(poleMesh(l));
    expect(Math.hypot(...l.bounds.max.map((v, i) => v - l.bounds.min[i]))).toBeCloseTo(1.9, 0);
  });
});

describe('failed inputs', () => {
  it('a first pull that throws leaves the run able to start over, with the same frames as a clean run', async () => {
    const { l, sig, run } = setup();
    const clean = getClothRun(sig, run);
    await clean.ensure(8, () => flagFrame(l));
    const want = Array.from(clean.positions(8)!);
    clearClothRuns();
    const r = getClothRun(sig, run);
    let fail = true;
    await expect(r.ensure(8, (k) => { if (fail) { fail = false; throw new Error('cancelled'); } return flagFrame(l); })).rejects.toThrow('cancelled');
    expect(r.frames.length).toBe(0);
    await r.ensure(8, () => flagFrame(l));
    expect(Array.from(r.positions(8)!)).toEqual(want);
  });
});
