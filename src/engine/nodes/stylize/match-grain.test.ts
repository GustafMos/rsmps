import { expect, it } from 'vitest';
import { harness } from '../../testing';

function rng(seed: number) {
  let s = seed;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}
/** Roughly normal noise (sum of 4 uniforms), std = `sd` in 0..255 units. */
function noisy(seed: number, sd: number, cell = 1) {
  const r = rng(seed);
  const cache = new Map<string, number>();
  return (x: number, y: number): [number, number, number, number] => {
    const key = `${Math.floor(x / cell)},${Math.floor(y / cell)}`;
    if (!cache.has(key)) cache.set(key, (r() + r() + r() + r() - 2) * 1.7320508 * sd);
    const n = cache.get(key)!;
    return [128 + n, 128 + n * 0.8, 128 - n * 0.5, 255].map((v) => Math.max(0, Math.min(255, Math.round(v)))) as [number, number, number, number];
  };
}
async function std(t: Awaited<ReturnType<typeof harness>>, img: unknown, ch = 0) {
  const px = await t.pixels(img as never);
  let s = 0;
  let s2 = 0;
  let n = 0;
  for (let y = 4; y < 60; y++)
    for (let x = 4; x < 60; x++) {
      const v = px.at(x, y)[ch];
      s += v;
      s2 += v * v;
      n++;
    }
  return Math.sqrt(s2 / n - (s / n) ** 2);
}

it('grain on a flat picture has about the strength of the grain in the footage', async () => {
  const t = await harness();
  const ref = t.fromFn(128, 128, noisy(7, 12));
  const flat = t.solid(64, 64, [128, 128, 128, 255]);
  const refStd = await (async () => {
    const px = await t.pixels(ref as never);
    let s = 0;
    let s2 = 0;
    for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) { const v = px.at(x, y)[0]; s += v; s2 += v * v; }
    return Math.sqrt(s2 / 16384 - (s / 16384) ** 2);
  })();
  const out = (await t.run('match-grain', { amount: 1 }, { image: flat, reference: ref })).image;
  const got = await std(t, out);
  expect(got).toBeGreaterThan(refStd * 0.75);
  expect(got).toBeLessThan(refStd * 1.25);
  // a quieter reference gives quieter grain
  const quiet = (await t.run('match-grain', { amount: 1 }, { image: flat, reference: t.fromFn(128, 128, noisy(9, 4)) })).image;
  expect(await std(t, quiet)).toBeLessThan(got * 0.6);
  // Amount scales it
  const half = (await t.run('match-grain', { amount: 0.5 }, { image: flat, reference: ref })).image;
  expect(await std(t, half)).toBeLessThan(got * 0.65);
});

it('coarse grain in the footage gives coarse grain (neighbours alike)', async () => {
  const t = await harness();
  const flat = t.solid(64, 64, [128, 128, 128, 255]);
  const corr = async (ref: unknown) => {
    const px = await t.pixels((await t.run('match-grain', { amount: 1 }, { image: flat, reference: ref as never })).image as never);
    let same = 0;
    let n = 0;
    for (let y = 4; y < 60; y++) for (let x = 4; x < 60; x++) { if (px.at(x, y)[0] === px.at(x + 1, y)[0]) same++; n++; }
    return same / n;
  };
  const fine = await corr(t.fromFn(128, 128, noisy(3, 12, 1)));
  const coarse = await corr(t.fromFn(128, 128, noisy(3, 12, 4)));
  expect(coarse).toBeGreaterThan(fine + 0.2);
});

it('with no footage wired there is still plain grain', async () => {
  const t = await harness();
  const out = (await t.run('match-grain', {}, { image: t.solid(64, 64, [128, 128, 128, 255]) })).image;
  expect(await std(t, out)).toBeGreaterThan(4);
});

it('Only on the 3D keeps empty parts empty; off puts grain there too', async () => {
  const t = await harness();
  const pic = t.fromFn(64, 64, (x) => (x < 32 ? [128, 128, 128, 255] : [0, 0, 0, 0]));
  const ref = t.fromFn(128, 128, noisy(5, 12));
  const only = await t.pixels((await t.run('match-grain', { only3d: true }, { image: pic, reference: ref })).image as never);
  const all = await t.pixels((await t.run('match-grain', { only3d: false }, { image: pic, reference: ref })).image as never);
  let a1 = 0;
  let a2 = 0;
  for (let y = 0; y < 64; y++) for (let x = 40; x < 64; x++) { a1 += only.at(x, y)[3]; a2 += all.at(x, y)[3]; }
  expect(a1).toBe(0);
  expect(a2).toBeGreaterThan(0);
});

it('the grain moves every frame', async () => {
  const t = await harness();
  const r = await t.loopCheck('match-grain', {}, { image: t.solid(32, 32, [128, 128, 128, 255]), reference: t.fromFn(64, 64, noisy(2, 10)) });
  expect(r.motion).toBeGreaterThan(1);
});
