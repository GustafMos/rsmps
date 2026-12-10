/**
 * MPM solver: what the node shows when nothing is wired. A block of blue liquid falls beside a block of sand that sits on the floor,
 * about 30 000 particles. The particles are seeded at the grid's own spacing (2 per cell per axis), so the spec comes with them.
 */
import { MAT_LIQUID, MAT_SAND, defaultMpmSpec, resolveGrid, type MpmSpec } from './spec';
import type { MpmParticles } from './solver';

/** A box of particles, `spacing` apart, jittered by a fixed hash so they do not sit on a lattice. Returns the count added. */
export function seedBox(P: number[], mat: number[], lo: [number, number, number], hi: [number, number, number], spacing: number, m: [number, number, number, number], salt = 0): number {
  const n = [0, 1, 2].map((k) => Math.max(1, Math.round((hi[k] - lo[k]) / spacing)));
  let c = 0;
  for (let x = 0; x < n[0]; x++)
    for (let y = 0; y < n[1]; y++)
      for (let z = 0; z < n[2]; z++) {
        const h = Math.imul(x * 73856093 + y * 19349663 + z * 83492791 + salt, 0x9e3779b1) >>> 0;
        const j = (k: number) => (((h >>> (k * 8)) & 255) / 255 - 0.5) * 0.3 * spacing;
        P.push(lo[0] + (x + 0.5) * spacing + j(0), lo[1] + (y + 0.5) * spacing + j(1), lo[2] + (z + 0.5) * spacing + j(2));
        mat.push(...m);
        c++;
      }
  return c;
}

export function demoSpec(): MpmSpec {
  return { ...defaultMpmSpec(), floorOn: true, floorY: 0, domain: { mode: 'fixed', lo: [-1.2, 0, -0.6], hi: [1.2, 2, 0.6] }, detail: 0.35 };
}

export function demoParticles(spec: MpmSpec = demoSpec()): { particles: MpmParticles; spec: MpmSpec } {
  const grid = resolveGrid(spec, { min: [-1.2, 0, -0.6], max: [1.2, 2, 0.6] });
  const h = grid.dx / 2;
  const P: number[] = [];
  const mat: number[] = [];
  // liquid, up in the air on the left; sand, resting on the floor on the right
  seedBox(P, mat, [-0.9, 0.8, -0.25], [-0.4, 1.3, 0.25], h, [MAT_LIQUID, 0.4, 0.2, 0]);
  seedBox(P, mat, [0.3, 0, -0.25], [0.8, 0.5, 0.25], h, [MAT_SAND, 0.5, 0.2, 0], 7);
  return { particles: { count: P.length / 3, P: new Float32Array(P), mat: new Float32Array(mat) }, spec };
}
