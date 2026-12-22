/** Point Expression on the graphics card gives the processor's numbers. */
import { describe, expect, it } from 'vitest';
import { testGpu } from '../../testing';
import type { PointsValue } from '../../types';
import { makePoints } from '../points';
import { pointsOnCpu, pointsToGpu } from '../points-gpu';
import { limitToPicked } from '../points-select';
import { compileFormula, type Program } from './compile';
import { runFormula, type FormulaClock } from './run';
import { formulaPipeline, runFormulaOnGpu } from './wgsl';

const clock: FormulaClock = { time: 1.7, frame: 42, phase: 0.35 };

const cloud = (n = 3000, o: { bare?: boolean } = {}): PointsValue => {
  const P = new Float32Array(n * 3).map((_, i) => ((i * 37) % 101) / 25 - 2 + (i % 3) * 0.013);
  const fill = (s: 1 | 2 | 3 | 4, f: (i: number) => number) => ({ size: s, data: new Float32Array(n * s).map((_, i) => f(i)) });
  if (o.bare) return makePoints(P, {});
  return makePoints(P, {
    Cd: fill(4, (i) => ((i * 13) % 17) / 17), size: fill(1, (i) => 0.01 + (i % 7) / 100), age: fill(1, (i) => (i % 50) / 7),
    N: fill(3, (i) => ((i * 7) % 13) / 13 - 0.4), selected: fill(1, (i) => [0, 1, 0.25, 0.75, 0][i % 5]), mine: fill(1, (i) => (i % 97) / 97), uv: fill(2, (i) => (i % 31) / 31),
  });
};

async function setup() {
  const g = await testGpu();
  const gpu = g.facade();
  const run = async (src: PointsValue, text: string, pick: string | null = null, input?: PointsValue) => {
    const c = compileFormula(text);
    if (!c.ok) throw new Error(c.message);
    const want = runFormula(src, c.program as Program, clock);
    const expected = pick ? limitToPicked(src, want, pick) : want;
    return g.scopedAsync(async () => {
      const made = await runFormulaOnGpu(gpu, input ?? pointsToGpu(gpu, src), text, c.program, clock, pick);
      expect(made, text).not.toBeNull();
      expect(made!.P.length).toBe(0);
      return { got: await pointsOnCpu(gpu, made!), expected, made: made! };
    });
  };
  return { g, gpu, run };
}

/** Every value the processor gives, the card gives too (it may also carry filler the processor leaves out). */
const same = (got: PointsValue, want: PointsValue, label: string, eps = 1e-3) => {
  const worst = (a: ArrayLike<number>, b: ArrayLike<number>) => {
    expect(a.length, label).toBe(b.length);
    let m = 0, at = -1;
    for (let i = 0; i < a.length; i++) {
      const d = Math.abs(a[i] - b[i]) / Math.max(1, Math.abs(b[i]));
      if (!(d <= m)) { m = d; at = i; }
    }
    return { m, at };
  };
  const p = worst(got.P, want.P);
  expect(p.m, `${label} P[${p.at}] ${got.P[p.at]} vs ${want.P[p.at]}`).toBeLessThan(eps);
  expect(Object.keys(got.attrs).sort(), label).toEqual(Object.keys(want.attrs).sort());
  for (const k in want.attrs) {
    const d = worst(got.attrs[k].data, want.attrs[k].data);
    expect(d.m, `${label} ${k}[${d.at}] ${got.attrs[k].data[d.at]} vs ${want.attrs[k].data[d.at]}`).toBeLessThan(eps);
  }
};

const FORMULAS = [
  'x = x + y * 2 - z / 3\ny = -y + index % 7\nz = x / (y - y) + z % (x - x) + 2 ^ 3',
  'r = x < y\ng = x > y\nb = x <= 0\na = y >= 0',
  'r = index % 3 == 0\ng = floor(index / 10) != 4\nb = x > 0 && y > 0\na = x > 0 || !(y > 0)',
  'size = x < 0 ? 0.1 : y < 0 ? 0.2 : 0.3\nage = age + 1 ; age *= 2 ; age -= 0.5 ; age /= 3',
  'x = sin(x) + cos(y) + tan(z / 4)\ny = abs(y) + floor(x) + ceil(z) + round(y * 3)\nz = sqrt(x) + exp(y) + log(z) + fract(x * 3) + sign(y)',
  'x = min(x, y) + max(y, z)\ny = pow(abs(y), 1.5) + x ^ 2 + z ^ 3 + pow(x, 4)\nz = atan2(y, x) + step(0, z)',
  'x = clamp(x, -1, 1)\ny = mix(x, y, 0.25)\nz = smoothstep(-1, 1, z) + smoothstep(1, 1, x)',
  'x = length(x) + length(x, y)\ny = length(x, y, z)\nz = dist(x, y, 1, 2) + dist(x, y, z, 1, 0, -1)',
  'r = rand(id)\ng = rand(id + 1000)\nb = rand(index * 3)\nsize = 0.05 + 0.02 * noise(x * 3, y * 3, z * 3 + time) + 0.01 * noise(x) + 0.01 * noise(x, y)',
  'x = x + time * 0.1 + frame * 0.01 + phase * tau + pi\ny = height01 + width01 * 2 + depth01 * 3\nz = count / 1000 + selected',
  '_t = mine * 2\nwobble = _t + uv\nmine += 1\ny = y + wobble + nothing\nnx = ny + 1\nnz += x\nage = id',
  // the node's examples
  'y = y + sin(x * 3 + phase * tau) * 0.2',
  '# turn each height by a different amount\n_turn = (height01 - 0.5) * 3 + phase * tau\n_nx = x * cos(_turn) - z * sin(_turn)\n_nz = x * sin(_turn) + z * cos(_turn)\nx = _nx\nz = _nz',
  '# big near the middle, small far away, and it breathes\n_far = length(x, y, z)\nsize = 0.02 + 0.1 * clamp(1 - _far / 2 + sin(phase * tau) * 0.3, 0, 1)',
  'r = 0.5 + 0.5 * sin(height01 * 6 + phase * tau)\ng = 0.5 + 0.5 * sin(height01 * 6 + 2 + phase * tau)\nb = 0.5 + 0.5 * sin(height01 * 6 + 4 + phase * tau)',
  'size = 0.06 + 0.04 * sin(phase * tau + id * 0.1)',
  'r = rand(id)\ng = rand(id + 1000)\nb = rand(id + 2000)',
  'r = height01 ; g = 0.2 ; b = 1 - height01',
];

describe('Point Expression on the card', () => {
  it('matches the processor for every operator and function', { timeout: 180_000 }, async () => {
    const { run } = await setup();
    const src = cloud();
    for (const f of FORMULAS) {
      const { got, expected } = await run(src, f);
      same(got, expected, f);
    }
  });

  it('works on points that carry nothing, and only writes what changes', { timeout: 60_000 }, async () => {
    const { g, gpu, run } = await setup();
    const src = cloud(1500, { bare: true });
    for (const f of ['y = y + 0.5', 'x = x * 3', 'r = 0.5', 'size = size * 2', 'nx = 1', 'wobble = height01 ; size = wobble', 'age += 1']) {
      const { got, expected } = await run(src, f);
      for (const k in got.attrs) if (!expected.attrs[k]) delete got.attrs[k]; // filler from the upload
      same(got, expected, f);
    }
    await g.scopedAsync(async () => {
      const on = pointsToGpu(gpu, cloud(1500));
      const c = compileFormula('r = 1');
      if (!c.ok) throw new Error();
      const out = (await runFormulaOnGpu(gpu, on, 'r = 1', c.program, clock))!;
      expect(out.gpu!.pos).toBe(on.gpu!.pos);
      expect(out.gpu!.col).not.toBe(on.gpu!.col);
      expect(out.gpu!.extra!.tex).toEqual(on.gpu!.extra!.tex);
    });
  });

  it('Only selected, on points already on the card', { timeout: 60_000 }, async () => {
    const { run } = await setup();
    const src = cloud();
    for (const pick of ['selected', 'mine', 'nobody']) {
      const f = 'y = y + 1\nr = 0\nnx = 1\nmine = mine + 5\nfresh = 2';
      const { got, expected } = await run(src, f, pick);
      same(got, expected, `${pick}`);
    }
  });

  it('leaves to the processor what the card cannot do', { timeout: 60_000 }, async () => {
    const { g, gpu } = await setup();
    const tryIt = (src: PointsValue, f: string, pick: string | null = null) =>
      g.scopedAsync(async () => {
        const c = compileFormula(f);
        if (!c.ok) throw new Error(c.message);
        return runFormulaOnGpu(gpu, src, f, c.program, clock, pick);
      });
    expect(await tryIt(cloud(1000), 'y = 1')).toBeNull(); // small cloud
    expect(await tryIt(cloud(60_000), 'y = 1')).not.toBeNull();
    expect(await tryIt(cloud(60_000), '_a = 1')).toBeNull(); // changes nothing
    expect(await tryIt(cloud(60_000), 'v = 1')).toBeNull();
    expect(await tryIt(cloud(60_000), 'aa = 1\nbb = 2')).toBeNull(); // no room for both
    expect(await tryIt(cloud(60_000), 'y = 1', 'size')).toBeNull();
    // a shader the card refuses is remembered as such
    expect(await formulaPipeline(gpu.device, 'not a shader', 1)).toBeNull();
    expect(await formulaPipeline(gpu.device, 'not a shader', 1)).toBeNull();
  });
});
