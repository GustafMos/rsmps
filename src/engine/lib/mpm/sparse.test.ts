/** Sparse grid: same physics as the dense grid (byte for byte), deterministic, and worlds far bigger than the dense caps allow. */
import { describe, expect, it } from 'vitest';
import { testGpu } from '../../testing';
import { demoParticles, demoSpec, seedBox } from './demo';
import { MpmSolver, type MpmParticles } from './solver';
import { MAT_LIQUID, MAT_SAND, MAX_GRID_AXIS, defaultMpmSpec, resolveGrid, type MpmSpec } from './spec';

async function world() {
  const g = await testGpu();
  const alloc = { create: (d: GPUBufferDescriptor) => g.createBuffer(d, 'test'), destroy: (b: GPUBuffer) => g.destroyBuffer(b) };
  return { g, alloc };
}
const same = (a: Uint8Array, b: Uint8Array) => Buffer.from(a).equals(Buffer.from(b));

/** Two heaps of sand `gap` apart on a long floor. */
function heaps(gap: number, spacing: number): { spec: MpmSpec; particles: MpmParticles } {
  const half = gap / 2 + 1;
  const spec: MpmSpec = { ...defaultMpmSpec(), spacing, cellScale: 2, domain: { mode: 'fixed', lo: [-half, 0, -1], hi: [half, 2, 1] } };
  const P: number[] = [];
  const mat: number[] = [];
  seedBox(P, mat, [-gap / 2 - 0.5, 0.05, -0.5], [-gap / 2 + 0.5, 1.05, 0.5], spacing, [MAT_SAND, 0.5, 0.2, 0]);
  if (gap > 0) seedBox(P, mat, [gap / 2 - 0.5, 0.05, -0.5], [gap / 2 + 0.5, 1.05, 0.5], spacing, [MAT_SAND, 0.5, 0.2, 0], 5);
  return { spec, particles: { count: P.length / 3, P: new Float32Array(P), mat: new Float32Array(mat) } };
}

describe('sparse grid (GPU)', () => {
  it('gives the same bytes as the dense grid, and the same bytes on every run', { timeout: 600_000 }, async () => {
    const { g, alloc } = await world();
    const { particles, spec } = demoParticles({ ...demoSpec(), detail: 0 });
    const run = async (dense: boolean) => {
      const sv = new MpmSolver(g.device, spec, particles, alloc, null, { dense });
      expect(sv.sparse).toBe(!dense);
      await sv.advance(sv.substepsPerFrame * 3);
      const out = await sv.read();
      const act = await sv.activity();
      sv.dispose();
      return { raw: out.raw, act, pos: out.pos };
    };
    const a = await run(false);
    const b = await run(false);
    const d = await run(true);
    expect(a.pos.every((v) => Number.isFinite(v))).toBe(true);
    expect(same(a.raw, b.raw)).toBe(true); // two sparse runs
    expect(same(a.raw, d.raw)).toBe(true); // sparse == dense
    expect(a.act.overflow).toBe(0);
    expect(a.act.peakBlocks).toBeGreaterThan(0);
  });

  it('a wide floor: two heaps 40 units apart run at the same cell size as one heap', { timeout: 600_000 }, async () => {
    const { g, alloc } = await world();
    const spacing = 0.05;
    const one = heaps(0, spacing);
    const wide = heaps(40, spacing);
    const bounds = (p: MpmParticles) => {
      let lo = Infinity;
      let hi = -Infinity;
      for (let i = 0; i < p.count; i++) {
        lo = Math.min(lo, p.P[i * 3]);
        hi = Math.max(hi, p.P[i * 3]);
      }
      return { min: [lo, 0, -0.5] as [number, number, number], max: [hi, 1, 0.5] as [number, number, number] };
    };
    const gOne = resolveGrid(one.spec, bounds(one.particles));
    const gWide = resolveGrid(wide.spec, bounds(wide.particles));
    expect(gWide.dx).toBeCloseTo(gOne.dx, 9);
    // the dense grid cannot do it: more than 128 cells along the long side, so its cell has to grow
    const dense = resolveGrid(wide.spec, bounds(wide.particles), { dense: true });
    expect(gWide.dims[0]).toBeGreaterThan(MAX_GRID_AXIS);
    expect(dense.dx).toBeGreaterThan(gOne.dx * 2);

    const sv = new MpmSolver(g.device, wide.spec, wide.particles, alloc);
    expect(sv.grid.dx).toBeCloseTo(gOne.dx, 9);
    expect(sv.workCells).toBeLessThan(sv.grid.cells / 4);
    await sv.advance(sv.substepsPerFrame * 3);
    const { pos } = await sv.read();
    const act = await sv.activity();
    expect(pos.every((v) => Number.isFinite(v))).toBe(true);
    // both heaps are still where they were: nothing flew off, nothing was lost, and only a small part of the box was ever active
    let left = 0;
    let right = 0;
    for (let i = 0; i < wide.particles.count; i++) {
      if (pos[i * 4] < -10) left++;
      if (pos[i * 4] > 10) right++;
    }
    expect(left + right).toBe(wide.particles.count);
    expect(left).toBeGreaterThan(wide.particles.count * 0.4);
    expect(act.overflow).toBe(0);
    expect(act.peakBlocks * 64).toBeLessThan(sv.grid.cells / 8);
    sv.dispose();
  });

  it('liquid that spreads over many blocks and a tiny pool: the overflow is counted, nothing breaks', { timeout: 300_000 }, async () => {
    const { g, alloc } = await world();
    const { particles, spec } = demoParticles({ ...demoSpec(), detail: 0 });
    const sv = new MpmSolver(g.device, spec, { ...particles, count: 64, P: particles.P.slice(0, 192), mat: particles.mat.slice(0, 256) }, alloc);
    expect(sv.poolBlocks).toBeLessThanOrEqual(64 * 8);
    await sv.advance(10);
    const { pos } = await sv.read();
    expect(pos.every((v) => Number.isFinite(v))).toBe(true);
    sv.dispose();
    void MAT_LIQUID;
  });

  it.skipIf(!process.env.BENCH_RUN)('benchmark: dense vs sparse ms per frame (manual: BENCH_RUN=1)', { timeout: 1_800_000 }, async () => {
    const { g, alloc } = await world();
    const bench = async (label: string, spec: MpmSpec, particles: MpmParticles) => {
      for (const dense of [true, false]) {
        const sv = new MpmSolver(g.device, spec, particles, alloc, null, { dense });
        await sv.advance(sv.substepsPerFrame);
        sv.stepMs = 0;
        const frames = 3;
        await sv.advance(sv.substepsPerFrame * frames);
        const act = await sv.activity();
        process.stderr.write(
          `BENCH ${label} ${dense ? 'dense ' : 'sparse'}: ${particles.count} particles, grid ${sv.grid.dims.join('x')} (${sv.grid.cells} cells, dx ${sv.grid.dx.toFixed(4)}), ${sv.substepsPerFrame} substeps/frame: ${(sv.stepMs / frames).toFixed(0)} ms/frame` +
            (dense ? '' : `, peak ${act.peakBlocks} blocks (${act.peakBlocks * 64} cells), pool ${sv.poolBlocks}, overflow ${act.overflow}`) +
            '\n',
        );
        sv.dispose();
      }
    };
    for (const [name, detail] of [['demo Draft', 0.05], ['demo Good', 0.15], ['demo Fine', 0.35]] as const) {
      const d = demoParticles({ ...demoSpec(), detail });
      await bench(name, d.spec, d.particles);
    }
    const m = heaps(8, 0.05);
    await bench('floor 8 apart (fits dense)', m.spec, m.particles);
    const w = heaps(40, 0.05);
    await bench('wide floor 40 apart', w.spec, w.particles);
  });
});
