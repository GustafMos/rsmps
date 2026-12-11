/** Part 2 of the materials: Metal, Foam and materials that change into another (melt, crumble, tear). Software GPU, small boxes. */
import { describe, expect, it } from 'vitest';
import { harness, testGpu } from '../../testing';
import { makePoints } from '../points';
import { particlesFromPoints } from './input';
import type { PointsValue } from '../../types';
import { seedBox } from './demo';
import { MpmRun } from './run';
import type { MpmParticles } from './solver';
import { CHANGE_AGE, CHANGE_HIT, CHANGE_SPEED, CHANGE_STRETCH, MAT_FOAM, MAT_JELLY, MAT_LIQUID, MAT_METAL, MAT_SAND, MAT_SET_COLOR, MAT_SNOW, changeThreshold, defaultMpmSpec, materialsPresent, resolveGrid, type MpmSpec } from './spec';

async function world() {
  const g = await testGpu();
  const alloc = { create: (d: GPUBufferDescriptor) => g.createBuffer(d, 'test'), destroy: (b: GPUBuffer) => g.destroyBuffer(b) };
  return { g, alloc };
}
const spec = (over: Partial<MpmSpec> = {}): MpmSpec => ({ ...defaultMpmSpec(), domain: { mode: 'fixed', lo: [-0.6, 0, -0.6], hi: [0.6, 1.2, 0.6] }, detail: 0, ...over });
const dxOf = (s: MpmSpec) => resolveGrid(s, { min: [0, 0, 0], max: [1, 1, 1] }).dx;

type To = [number, number, number, number];
/** Several blocks as one particle set. `to` = matTo of the block (default: nothing), `vel` = start velocity of each particle from its position. */
function blocks(s: MpmSpec, list: { lo: [number, number, number]; hi: [number, number, number]; m: [number, number, number, number]; to?: To }[], vel?: (p: [number, number, number]) => [number, number, number]): MpmParticles {
  const P: number[] = [];
  const mat: number[] = [];
  const matTo: number[] = [];
  list.forEach((b, k) => {
    const n = seedBox(P, mat, b.lo, b.hi, dxOf(s) / 2, b.m, k * 11);
    for (let i = 0; i < n; i++) matTo.push(...(b.to ?? [-1, 0, 0, 0]));
  });
  const count = P.length / 3;
  let v: Float32Array | undefined;
  if (vel) {
    v = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) v.set(vel([P[i * 3], P[i * 3 + 1], P[i * 3 + 2]]), i * 3);
  }
  return { count, P: new Float32Array(P), mat: new Float32Array(mat), matTo: new Float32Array(matTo), vel: v };
}
/** The state on the processor: per particle position, type, damage. */
async function look(run: MpmRun) {
  const { raw } = await run.solver.read();
  const n = run.solver.count;
  const f = new Float32Array(raw.buffer, raw.byteOffset, raw.byteLength / 4);
  const pos = new Float32Array(n * 3);
  const type = new Int32Array(n);
  const dmg = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    pos.set([f[i * 8], f[i * 8 + 1], f[i * 8 + 2]], i * 3);
    type[i] = Math.round(f[n * 8 + i * 8]);
    dmg[i] = f[n * 8 + i * 8 + 6] + 10 * f[n * 8 + i * 8 + 7];
  }
  return { pos, type, dmg, f };
}
const ext = (pos: Float32Array, k: number) => {
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < pos.length / 3; i++) { lo = Math.min(lo, pos[i * 3 + k]); hi = Math.max(hi, pos[i * 3 + k]); }
  return [lo, hi, hi - lo];
};
const share = (type: Int32Array, t: number) => type.reduce((a, b) => a + (b === t ? 1 : 0), 0) / type.length;


const finite = (a: ArrayLike<number>) => Array.prototype.every.call(a, (v: number) => Number.isFinite(v));
const same = (a: Uint8Array, b: Uint8Array) => Buffer.from(a).equals(Buffer.from(b));
const mk = async (s: MpmSpec, p: MpmParticles) => {
  const { alloc, g } = await world();
  return new MpmRun(g.device, s, p, alloc);
};

describe('materials part 2 (GPU)', () => {
  it('spec: thresholds, defaults and what counts for the time step', () => {
    expect(changeThreshold(CHANGE_AGE, 1.5)).toBe(1.5);
    expect(changeThreshold(CHANGE_SPEED, 0)).toBeLessThan(changeThreshold(CHANGE_SPEED, 1));
    expect(changeThreshold(CHANGE_STRETCH, 1)).toBeGreaterThan(1);
    expect(changeThreshold(CHANGE_HIT, 0.5)).toBeGreaterThan(changeThreshold(CHANGE_HIT, 0.1));
    // a snow block that melts counts as snow AND liquid; a metal cube alone has no liquid
    const present = materialsPresent(new Float32Array([MAT_SNOW, 0.5, 0, 0]), 1, new Float32Array([MAT_LIQUID, 0, 1, 0]));
    expect(present[MAT_SNOW]).toBeGreaterThanOrEqual(0);
    expect(present[MAT_LIQUID]).toBeGreaterThan(0);
    expect(materialsPresent(new Float32Array([MAT_METAL, 0.5, 0, 0]), 1)[MAT_LIQUID]).toBe(-1);
  });

  it('melt: a snow block keeps its shape for 1 s, then turns into liquid and slumps into a puddle', { timeout: 600_000 }, async () => {
    const s = spec();
    const run = await mk(s, blocks(s, [{ lo: [-0.2, 0, -0.2], hi: [0.2, 0.4, 0.2], m: [MAT_SNOW, 0.5, 0, 0], to: [MAT_LIQUID, CHANGE_AGE, 1, 0] }]));
    await run.frame(20);
    const before = await look(run);
    expect(share(before.type, MAT_SNOW)).toBe(1);
    const h0 = ext(before.pos, 1)[1];
    expect(h0).toBeGreaterThan(0.36);
    await run.frame(36);
    const mid = await look(run);
    expect(share(mid.type, MAT_LIQUID)).toBe(1);
    await run.frame(120);
    const after = await look(run);
    expect(finite(after.f)).toBe(true);
    expect(ext(after.pos, 1)[1]).toBeLessThan(h0 * 0.5);
    expect(ext(after.pos, 0)[2]).toBeGreaterThan(ext(before.pos, 0)[2] * 1.8);
    run.dispose();
  });

  it('melt with a spread goes point by point, not all at once', { timeout: 600_000 }, async () => {
    const s = spec();
    const run = await mk(s, blocks(s, [{ lo: [-0.2, 0, -0.2], hi: [0.2, 0.4, 0.2], m: [MAT_SNOW, 0.5, 0, 0], to: [MAT_LIQUID, CHANGE_AGE, 1, 0.8] }]));
    await run.frame(30);
    const a = share((await look(run)).type, MAT_LIQUID);
    await run.frame(45);
    const b = share((await look(run)).type, MAT_LIQUID);
    expect(a).toBeGreaterThan(0.1);
    expect(a).toBeLessThan(0.9);
    expect(b).toBeGreaterThan(a);
    run.dispose();
  });

  it('crumble: a jelly cube keeps its shape in the air, turns into sand when it lands and slumps into a pile', { timeout: 600_000 }, async () => {
    const s = spec();
    const run = await mk(s, blocks(s, [{ lo: [-0.15, 0.4, -0.15], hi: [0.15, 0.7, 0.15], m: [MAT_JELLY, 0.7, 0.4, 0], to: [MAT_SAND, CHANGE_HIT, changeThreshold(CHANGE_HIT, 0.1), 0.3] }]));
    await run.frame(6);
    const air = await look(run);
    expect(share(air.type, MAT_JELLY)).toBe(1);
    await run.frame(14);
    expect(share((await look(run)).type, MAT_SAND)).toBeGreaterThan(0.9);
    await run.frame(30);
    const soon = await look(run);
    await run.frame(90);
    const late = await look(run);
    expect(finite(late.f)).toBe(true);
    expect(share(late.type, MAT_SAND)).toBeGreaterThan(0.95);
    expect(ext(late.pos, 0)[2]).toBeGreaterThan(ext(air.pos, 0)[2] * 1.8);
    expect(ext(late.pos, 0)[2]).toBeGreaterThan(ext(soon.pos, 0)[2] - 0.01);
    expect(ext(late.pos, 1)[2]).toBeLessThan(ext(air.pos, 1)[2] * 0.75);
    run.dispose();
  });

  it('crumble: a small drop does not break a cube that needs a harder hit', { timeout: 600_000 }, async () => {
    const s = spec();
    const run = await mk(s, blocks(s, [{ lo: [-0.15, 0.12, -0.15], hi: [0.15, 0.42, 0.15], m: [MAT_JELLY, 0.7, 0.4, 0], to: [MAT_SAND, CHANGE_HIT, changeThreshold(CHANGE_HIT, 0.5), 0] }]));
    await run.frame(14);
    expect(share((await look(run)).type, MAT_JELLY)).toBe(1);
    run.dispose();
  });

  it('tear: a jelly bar pulled apart turns into sand where it is stretched, not at the ends', { timeout: 600_000 }, async () => {
    const s = spec();
    const run = await mk(s, blocks(s, [{ lo: [-0.3, 0.3, -0.1], hi: [0.3, 0.5, 0.1], m: [MAT_JELLY, 0.4, 0.6, 0], to: [MAT_SAND, CHANGE_STRETCH, changeThreshold(CHANGE_STRETCH, 0.2), 0] }], (p) => [Math.max(-5, Math.min(5, p[0] * 40)), 0, 0]));
    await run.frame(10);
    const l = await look(run);
    let mid = 0, midN = 0, end = 0, endN = 0;
    for (let i = 0; i < l.type.length; i++) {
      const x = Math.abs(l.pos[i * 3]);
      if (x < 0.1) { midN++; if (l.type[i] === MAT_SAND) mid++; }
      if (x > 0.35) { endN++; if (l.type[i] === MAT_SAND) end++; }
    }
    expect(mid / midN).toBeGreaterThan(0.8);
    expect(end / endN).toBeLessThan(0.2);
    run.dispose();
  });

  it('speed: fast points change, slow ones do not', { timeout: 600_000 }, async () => {
    const s = spec();
    const parts = blocks(s, [{ lo: [-0.3, 0.5, -0.1], hi: [0.3, 0.7, 0.1], m: [MAT_JELLY, 0.5, 0.5, 0], to: [MAT_SNOW, CHANGE_SPEED, 2, 0] }]);
    const run = await mk(s, parts);
    await run.frame(3); // falling at about 1 m/s after 0.1 s
    expect(share((await look(run)).type, MAT_SNOW)).toBe(0);
    await run.frame(12);
    expect(share((await look(run)).type, MAT_SNOW)).toBeGreaterThan(0.5);
    run.dispose();
  });

  it('metal dents and stays dented; a softer one dents more', { timeout: 600_000 }, async () => {
    const s = spec();
    const drop = async (give: number) => {
      const run = await mk(s, blocks(s, [{ lo: [-0.15, 0.4, -0.15], hi: [0.15, 0.7, 0.15], m: [MAT_METAL, 0.6, give, 0] }]));
      const h0 = ext((await look(run)).pos, 1)[2];
      await run.frame(30);
      const a = ext((await look(run)).pos, 1)[2];
      await run.frame(90);
      const l = await look(run);
      const b = ext(l.pos, 1)[2];
      expect(finite(l.f)).toBe(true);
      run.dispose();
      return { h0, a, b };
    };
    const firm = await drop(0.2);
    const soft = await drop(0.8);
    expect(firm.b).toBeLessThan(firm.h0 * 0.97); // dented
    expect(Math.abs(firm.a - firm.b)).toBeLessThan(0.006); // and it stays: no springing back
    expect(soft.b).toBeLessThan(firm.b - 0.03);
  });

  it('foam sits on liquid and holds its heap', { timeout: 600_000 }, async () => {
    const s = spec();
    const run = await mk(s, blocks(s, [
      { lo: [-0.55, 0, -0.3], hi: [0.55, 0.2, 0.3], m: [MAT_LIQUID, 0.3, 0.1, 0] },
      { lo: [-0.15, 0.3, -0.15], hi: [0.15, 0.6, 0.15], m: [MAT_FOAM, 0.4, 0.7, 0] },
    ]));
    await run.frame(60);
    const l = await look(run);
    let fy = 0, fn = 0, ly = 0, ln = 0, x0 = 1e9, x1 = -1e9;
    for (let i = 0; i < l.type.length; i++) {
      if (l.type[i] === MAT_FOAM) { fy += l.pos[i * 3 + 1]; fn++; x0 = Math.min(x0, l.pos[i * 3]); x1 = Math.max(x1, l.pos[i * 3]); } else { ly += l.pos[i * 3 + 1]; ln++; }
    }
    expect(finite(l.f)).toBe(true);
    expect(fy / fn).toBeGreaterThan(ly / ln + 0.1);
    expect(x1 - x0).toBeLessThan(0.45);
    run.dispose();
  });

  it('all six materials mixed, with changes: no NaN after 300 frames; the same twice', { timeout: 1_200_000 }, async () => {
    const s = spec();
    const make = () => blocks(s, [
      { lo: [-0.5, 0.3, -0.2], hi: [-0.25, 0.6, 0.05], m: [MAT_LIQUID, 0.8, 0.5, 0] },
      { lo: [0, 0, -0.2], hi: [0.25, 0.25, 0.05], m: [MAT_SAND, 0.9, 0.5, 0] },
      { lo: [-0.1, 0.6, -0.1], hi: [0.1, 0.8, 0.1], m: [MAT_SNOW, 0.5, 0, 0], to: [MAT_LIQUID, CHANGE_AGE, 2, 0.5] },
      { lo: [0.2, 0.6, 0.1], hi: [0.4, 0.8, 0.3], m: [MAT_JELLY, 0.3, 0.2, 0], to: [MAT_SAND, CHANGE_HIT, changeThreshold(CHANGE_HIT, 0.2), 0.3] },
      { lo: [-0.45, 0.7, 0.2], hi: [-0.25, 0.9, 0.4], m: [MAT_METAL, 0.8, 0.9, 0], to: [MAT_FOAM, CHANGE_SPEED, changeThreshold(CHANGE_SPEED, 0.3), 0.2] },
      { lo: [0.3, 0.3, -0.45], hi: [0.5, 0.5, -0.25], m: [MAT_FOAM, 0.5, 0.5, 0], to: [MAT_JELLY, CHANGE_AGE, 3, 0] },
    ]);
    const play = async () => {
      const run = await mk(s, make());
      await run.frame(300);
      const l = await look(run);
      const raw = (await run.solver.read()).raw;
      run.dispose();
      return { l, raw };
    };
    const a = await play();
    expect(finite(a.l.f)).toBe(true);
    for (let i = 0; i < a.l.pos.length / 3; i++) expect(a.l.pos[i * 3 + 1]).toBeGreaterThanOrEqual(-1e-4);
    expect(share(a.l.type, MAT_SNOW)).toBe(0); // the snow has melted
    const b = await play();
    expect(same(a.raw, b.raw)).toBe(true);
  });

  it('a changed particle takes the colour of its new material when asked, and keeps its own otherwise', { timeout: 600_000 }, async () => {
    const s = spec();
    const parts = blocks(s, [
      { lo: [-0.3, 0, -0.1], hi: [-0.1, 0.2, 0.1], m: [MAT_SNOW, 0.5, 0, 0], to: [MAT_LIQUID, CHANGE_AGE + 4, 0.3, 0] },
      { lo: [0.1, 0, -0.1], hi: [0.3, 0.2, 0.1], m: [MAT_SNOW, 0.5, 0, 0], to: [MAT_LIQUID, CHANGE_AGE, 0.3, 0] },
    ]);
    parts.color = new Float32Array(parts.count * 4).fill(1);
    const run = await mk(s, parts);
    await run.frame(20);
    const packed = await run.solver.readPacked();
    const rgba = (i: number) => {
      const w = packed[i * 3 + 2];
      return [w & 255, (w >>> 8) & 255, (w >>> 16) & 255];
    };
    const l = await look(run);
    const want = MAT_SET_COLOR[MAT_LIQUID].slice(0, 3).map((v) => Math.round(v * 255));
    let recoloured = 0, kept = 0;
    for (let i = 0; i < l.type.length; i++) {
      const c = rgba(i);
      if (l.pos[i * 3] < 0) { if (c.every((v, k) => Math.abs(v - want[k]) <= 2)) recoloured++; } else if (c.every((v) => v === 255)) kept++;
    }
    const left = l.pos.filter((_, k) => k % 3 === 0 && _ < 0).length;
    expect(l.type.every((t) => t === MAT_LIQUID)).toBe(true);
    expect(recoloured).toBeGreaterThan(left * 0.95);
    expect(kept).toBeGreaterThan((l.type.length - left) * 0.95);
    run.dispose();
  });

  it('checkpoints keep the changes: scrubbing back and forward gives the same bytes', { timeout: 600_000 }, async () => {
    const s = spec();
    const run = await mk(s, blocks(s, [{ lo: [-0.15, 0.4, -0.15], hi: [0.15, 0.7, 0.15], m: [MAT_JELLY, 0.7, 0.4, 0], to: [MAT_SAND, CHANGE_HIT, changeThreshold(CHANGE_HIT, 0.1), 0.3] }]));
    await run.frame(30);
    const at30 = (await run.solver.read()).raw;
    const snap = run.solver.snapshot();
    await run.frame(40);
    const at40 = (await run.solver.read()).raw;
    run.solver.restore(snap);
    expect(same((await run.solver.read()).raw, at30)).toBe(true);
    run.solver.freeSnapshot(snap);
    await run.frame(5);
    await run.frame(40);
    expect(same((await run.solver.read()).raw, at40)).toBe(true);
    run.dispose();
  });

  it('Set Material into the solver: matTo travels with the points (also thinned) and the block melts', { timeout: 600_000 }, async () => {
    const P: number[] = [];
    const mat: number[] = [];
    seedBox(P, mat, [-0.2, 0, -0.2], [0.2, 0.4, 0.2], 0.1, [MAT_SNOW, 0.5, 0, 0]);
    const pts = makePoints(new Float32Array(P), { mat: { size: 4, data: new Float32Array(mat) } });
    const t = await harness();
    const set = (await t.run('set-material', { material: 'snow', changeTo: 'liquid', changeWhen: 'age', changeAt: 0.5, changeSpread: 0 }, { points: pts as never })).points as unknown as PointsValue;
    const inp = particlesFromPoints(set);
    expect(inp.particles.matTo).toBeTruthy();
    expect(Array.from(inp.particles.matTo!.slice(0, 4))).toEqual([MAT_LIQUID, 4, 0.5, 0]);
    expect(inp.present[MAT_LIQUID]).toBeGreaterThan(0);
    const thin = particlesFromPoints(set, 20);
    expect(thin.particles.matTo!.length).toBe(thin.particles.count * 4);
    expect(particlesFromPoints(pts as PointsValue).particles.matTo).toBeUndefined();
    const s = spec({ spacing: inp.spacing });
    const run = await mk(s, inp.particles);
    await run.frame(30);
    expect(share((await look(run)).type, MAT_LIQUID)).toBe(1);
    run.dispose();
  });
});
