import { beforeEach, describe, expect, it } from 'vitest';
import { clearClothRuns, clothRunsStarted, clothSignature, getClothRun, MAX_RUN_FRAMES, RUN_BYTES, ClothRun } from './run';
import { DeviceReplacedError } from '../../gpu/gpu';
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

describe('stepper seam (T7)', () => {
  /** A stepper that answers late and moves every particle by the frame number, so frames are easy to compare. */
  const fake = (count = 4) => {
    const pos = new Float64Array(count * 3);
    let n = 0;
    const s: import('./stepper').ClothStepper & { steps: number; disposed: number } = {
      count, pos, steps: 0, disposed: 0,
      async reset(p) { await Promise.resolve(); pos.set(Array.from(p as ArrayLike<number>)); n = 0; },
      async step() { await Promise.resolve(); n++; s.steps++; for (let i = 0; i < pos.length; i++) pos[i] += n * 0.01 + i * 1e-3; },
      dispose() { s.disposed++; },
    };
    return s;
  };
  const base = setup().run;
  const mk = (extra: Partial<import('./run').ClothRunSetup> = {}) => {
    const l = flagLayout(spec);
    const f = fake();
    return { f, run: new ClothRun({ settings: l.settings, start: new Float64Array(12), stepper: () => f, ...extra }) };
  };

  it('hands the stepper the start positions at full double precision (Fast cloth output must not change)', async () => {
    let got: ArrayLike<number> = [];
    const f = fake();
    f.reset = async (p) => { got = p; };
    const l = flagLayout(spec);
    const x = 0.1 + 1e-12;
    const run = new ClothRun({ settings: l.settings, start: new Float64Array(12).fill(x), stepper: () => f });
    await run.ensure(0, () => ({}) as never);
    expect(got[0]).toBe(x);
  });

  it('a budgeted ensure returns early and later reaches the same frames as an unbudgeted run', async () => {
    const a = mk();
    let clock = 0;
    const now = () => clock++; // every look at the clock costs 1 ms
    const first = await a.run.ensure(20, () => ({}), { budgetMs: 5, now });
    expect(first).toBeLessThan(20);
    expect(a.run.reaches(20)).toBe(false);
    let at = first, guard = 0;
    while (!a.run.reaches(20) && guard++ < 100) at = await a.run.ensure(20, () => ({}), { budgetMs: 5, now });
    expect(at).toBe(20);
    const b = mk();
    await b.run.ensure(20, () => ({}));
    expect(a.run.frames.map((f) => Array.from(f))).toEqual(b.run.frames.map((f) => Array.from(f)));
  });

  it('a zero budget still makes progress each call', async () => {
    const a = mk();
    const r1 = await a.run.ensure(10, () => ({}), { budgetMs: 0 });
    const r2 = await a.run.ensure(10, () => ({}), { budgetMs: 0 });
    expect(r1).toBe(0); // frame 0 only
    expect(r2).toBe(0);
    expect(a.run.reaches(10)).toBe(false);
  });

  it('the solver is part of the signature, and a Fast signature is unchanged', () => {
    const l = flagLayout(spec);
    const fast = clothSignature(l.settings, 'k');
    expect(fast).not.toContain('solver');
    const detailed = clothSignature({ ...l.settings, solver: 'neural', neural: { model: 'm', iterations: 10, substeps: 8 } }, 'k');
    expect(detailed).not.toBe(fast);
    expect(clothSignature({ ...l.settings, solver: 'neural', neural: { model: 'm', iterations: 5, substeps: 8 } }, 'k')).not.toBe(detailed);
    const n = clothRunsStarted();
    getClothRun(fast, base);
    getClothRun(detailed, base);
    expect(clothRunsStarted()).toBe(n + 2);
  });

  it('a lost device restarts the run from frame 0 on a new stepper', async () => {
    const l = flagLayout(spec);
    const made: ReturnType<typeof fake>[] = [];
    let throwAt = 3;
    const run = new ClothRun({
      settings: l.settings, start: new Float64Array(12),
      stepper: () => {
        const f = fake();
        const step = f.step.bind(f);
        f.step = async (fr) => { if (made.length === 1 && f.steps === throwAt) { throwAt = -1; throw new DeviceReplacedError(); } await step(fr); };
        made.push(f);
        return f;
      },
    });
    expect(await run.ensure(8, () => ({}))).toBe(8);
    expect(made.length).toBe(2);
    expect(made[0].disposed).toBe(1);
    expect(run.frames.length).toBe(9);
    const clean = mk();
    await clean.run.ensure(8, () => ({}));
    expect(run.frames.map((f) => Array.from(f))).toEqual(clean.run.frames.map((f) => Array.from(f)));
  });

  it('a Detailed run that goes non-finite holds its last good frame', async () => {
    const l = flagLayout(spec);
    const f = fake();
    const step = f.step.bind(f);
    f.step = async (fr) => { await step(fr); if (f.steps === 4) (f.pos as Float64Array)[2] = NaN; };
    const run = new ClothRun({ settings: { ...l.settings, solver: 'neural' }, start: new Float64Array(12), stepper: () => f });
    expect(await run.ensure(20, () => ({}))).toBe(3);
    expect(run.unstable).toBe(true);
    expect(run.reaches(20)).toBe(true);
    expect(Array.from(run.positions(20)!).every(Number.isFinite)).toBe(true);
    expect(f.steps).toBe(4); // stopped stepping
  });

  it('A1: evicting or clearing a run disposes its stepper after the queued work settles', async () => {
    const l = flagLayout(spec);
    const made: ReturnType<typeof fake>[] = [];
    const run = (i: number) => ({ settings: l.settings, start: new Float64Array(12), stepper: () => { const f = fake(); made.push(f); return f; }, warmup: i * 0 });
    clearClothRuns();
    const first = getClothRun('a', run(0));
    const busy = first.ensure(5, () => ({}));
    for (const k of ['b', 'c', 'd', 'e']) getClothRun(k, run(0)); // 5 runs, at most 4 kept: 'a' goes
    expect(made[0].disposed).toBe(0); // its work is still queued
    await busy;
    await first.ensure(0, () => ({})).catch(() => undefined);
    expect(made[0].disposed).toBe(1);
    expect(made.slice(1).map((f) => f.disposed)).toEqual([0, 0, 0, 0]);
    clearClothRuns();
    await new Promise((r) => setTimeout(r, 0));
    expect(made.map((f) => f.disposed)).toEqual([1, 1, 1, 1, 1]);
  });

  /** A stepper that makes a frame in three slices, so a run can be cancelled part way through one. */
  const sliced = () => {
    const f = fake();
    let slice = 0;
    f.stepSome = async (fr, over) => {
      for (;;) {
        await Promise.resolve();
        slice++;
        if (slice === 3) { slice = 0; await f.step(fr); return true; }
        if (over()) return false;
      }
    };
    return f;
  };

  it('A1: an aborted ensure rejects with AbortError at the next piece, and the run finishes the frame later with the same bytes', async () => {
    const l = flagLayout(spec);
    const f = sliced();
    const run = new ClothRun({ settings: l.settings, start: new Float64Array(12), stepper: () => f });
    const ctl = new AbortController();
    let asked = 0;
    const p = run.ensure(6, () => { if (++asked === 4) ctl.abort(); return {}; }, { signal: ctl.signal });
    await expect(p).rejects.toMatchObject({ name: 'AbortError' });
    expect(run.frontier).toBeLessThan(6);
    expect(await run.ensure(6, () => ({}))).toBe(6);
    const clean = new ClothRun({ settings: l.settings, start: new Float64Array(12), stepper: () => sliced() });
    await clean.ensure(6, () => ({}));
    expect(run.frames.map((x) => Array.from(x))).toEqual(clean.frames.map((x) => Array.from(x)));
    // already aborted: nothing is stepped
    const dead = AbortSignal.abort();
    const steps = f.steps;
    await expect(run.ensure(9, () => ({}), { signal: dead })).rejects.toMatchObject({ name: 'AbortError' });
    expect(f.steps).toBe(steps);
  });
});
