import { describe, expect, it } from 'vitest';
import { tearModel, tearPoints } from './mesh';
import { clearTearRuns, getTearRun, setTearRun, TearRun } from './run';
import { builtInSheet, gridSheet, sheetFromPoints } from './sheet';
import { createSolver, GooSolver, PaperSolver } from './solver';
import { gooSurface } from './goo-surface';
import { DEFAULT_SETTINGS, type TearMask, type TearSettings } from './types';
import { makePoints } from '../points';

const settings = (over: Partial<TearSettings> = {}): TearSettings => ({ ...DEFAULT_SETTINGS, ...over });
const frames = (sv: { advance(n: number): void; s: TearSettings }, n: number) => sv.advance(n * sv.s.substeps);
const paper = (over: Partial<TearSettings> = {}, mask: TearMask | null = null, detail = 48) => new PaperSolver(builtInSheet('paper', detail), settings(over), mask);
const goo = (over: Partial<TearSettings> = {}) => new GooSolver(builtInSheet('goo', 60), settings({ material: 'goo', ...over }), null);
const same = (a: Float32Array, b: Float32Array) => Buffer.from(a.buffer, a.byteOffset, a.byteLength).equals(Buffer.from(b.buffer, b.byteOffset, b.byteLength));
/** Triangle counts of the separate pieces of a mesh (indices), biggest first. */
function pieceSizes(idx: Uint32Array, m: number): number[] {
  const parent = Array.from({ length: m }, (_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (let t = 0; t < idx.length; t += 3) { parent[find(idx[t])] = find(idx[t + 1]); parent[find(idx[t + 1])] = find(idx[t + 2]); }
  const c = new Map<number, number>();
  for (let t = 0; t < idx.length; t += 3) c.set(find(idx[t]), (c.get(find(idx[t])) ?? 0) + 1);
  return [...c.values()].sort((a, b) => b - a);
}
/** Number of separate pieces: connected groups of triangles that share a point. */
function pieces(sv: PaperSolver): number {
  const T = sv.tris.length / 3;
  const parent = Array.from({ length: sv.n }, (_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (let t = 0; t < T; t++) { parent[find(sv.tris[t * 3])] = find(sv.tris[t * 3 + 1]); parent[find(sv.tris[t * 3 + 1])] = find(sv.tris[t * 3 + 2]); }
  const roots = new Set<number>();
  for (let t = 0; t < T; t++) roots.add(find(sv.tris[t * 3]));
  return roots.size;
}

describe('Tear Apart sheets', () => {
  it('the built-in card is a shaken net of triangles facing the front camera, the slime a 3D lump', () => {
    const card = builtInSheet('paper', 40);
    expect(card.tris.length / 3).toBeGreaterThan(2 * 39 * 28);
    const [a, b, c] = [card.tris[0], card.tris[1], card.tris[2]];
    const P = card.P;
    expect((P[b * 3] - P[a * 3]) * (P[c * 3 + 1] - P[a * 3 + 1]) - (P[b * 3 + 1] - P[a * 3 + 1]) * (P[c * 3] - P[a * 3])).toBeLessThan(0);
    const lump = builtInSheet('goo', 80);
    expect(lump.volume).toBe(true);
    expect(lump.tris.length).toBe(0);
    expect(lump.count).toBeGreaterThan(800);
    expect(lump.count).toBeLessThan(2500);
    expect(lump.box[5] - lump.box[2]).toBeGreaterThan(0.8);
  });

  it('points from a picture become a sheet of the picture\'s shape with its colours (Paper), or a slab (Goo)', () => {
    const pts: number[] = [], cd: number[] = [];
    const unit = 4 / 40;
    for (let r = 0; r < 10; r++) for (let c = 0; c < 20; c++) {
      const px = c * 2 + 1, py = r * 2 + 1;
      if (px > 30) continue;
      pts.push((px - 20) * unit, (10 - py) * unit, 0);
      cd.push(px / 40, 0.2, 0.7, 1);
    }
    const pv = makePoints(new Float32Array(pts), { Cd: { size: 4, data: new Float32Array(cd) } }, { from: { kind: 'picture', width: 40, height: 20, step: 2 } });
    const sheet = sheetFromPoints(pv, 32);
    expect(sheet.grid).toEqual({ cols: 32, rows: 16 });
    expect(sheet.present[0 * 32 + 31]).toBe(0);
    expect(sheet.present[8 * 32 + 5]).toBe(1);
    expect(sheet.color[(8 * 32 + 5) * 4 + 2]).toBeCloseTo(0.7, 5);
    const slab = sheetFromPoints(pv, 60, [1, 1, 1, 1], 'goo');
    expect(slab.volume).toBe(true);
    expect(slab.box[5] - slab.box[2]).toBeGreaterThan(0.05);
    expect(slab.box[3]).toBeLessThan(1.3);
  });

  it('points with triangles keep them; a loose flat cloud gets joined up', () => {
    const g = gridSheet({ cols: 6, rows: 5, width: 1, height: 1, colorAt: () => [1, 1, 1, 1] });
    expect(Array.from(sheetFromPoints(makePoints(g.P, {}, { tris: g.tris }), 40).tris)).toEqual(Array.from(g.tris));
    expect(sheetFromPoints(makePoints(g.P), 40).tris.length).toBeGreaterThan(0);
  });
});

describe('Tear Apart Paper', () => {
  it('a pulled sheet tears into 2 or more separate pieces by splitting points, with no triangle deleted', () => {
    const sv = paper();
    const T = sv.tris.length / 3;
    expect(pieces(sv)).toBe(1);
    const n0 = sv.n;
    frames(sv, 150);
    expect(sv.tris.length / 3).toBe(T);
    expect(sv.n).toBeGreaterThan(n0 + 20);
    expect(pieces(sv)).toBeGreaterThanOrEqual(2);
    expect(sv.brokenCount).toBeGreaterThan(30);
    // torn points are marked
    expect(sv.stats().torn.some((v) => v > 0)).toBe(true);
  });

  it('the torn edges get a white fibre rim and the model has no holes (front, back and rim)', () => {
    const sv = paper();
    frames(sv, 90);
    expect(sv.tornEdges().length).toBeGreaterThan(10);
    const m = tearModel(sv, { gooColor: [0.4, 0.85, 0.22] });
    expect(m.parts.length).toBe(3);
    expect(m.parts[0].mesh.triangleCount).toBe(sv.tris.length / 3);
  });

  it('is deterministic, and a frame is the same however it is reached', () => {
    const a = paper(), b = paper();
    frames(a, 60);
    frames(b, 60);
    expect(same(a.x, b.x)).toBe(true);
    const run = new TearRun(builtInSheet('paper', 32), settings(), null);
    const s1 = run.ensure(50);
    const x1 = (s1 as PaperSolver).x.slice(0, s1.n * 3);
    run.ensure(10);
    const s2 = run.ensure(50);
    expect(s2.n * 3).toBe(x1.length);
    expect(same((s2 as PaperSolver).x.slice(0, s2.n * 3), x1)).toBe(true);
    clearTearRuns();
    setTearRun('n', 'sig', run);
    expect(getTearRun('n', 'sig')).toBe(run);
    expect(getTearRun('n', 'other')).toBeNull();
  });

  it('"Tear here": a vertical line steers the crack sideways, and a horizontal line steers it up or down', () => {
    const W = 64, H = 48;
    const vline: TearMask = { width: W, height: H, data: new Float32Array(W * H).map((_, i) => (i % W >= 14 && i % W <= 17 ? 1 : 0)) };
    const hline: TearMask = { width: W, height: H, data: new Float32Array(W * H).map((_, i) => (Math.floor(i / W) >= 30 && Math.floor(i / W) <= 33 ? 1 : 0)) };
    const centre = (sv: PaperSolver, axis: 0 | 1) => {
      let s = 0, c = 0;
      for (let l = 0; l < sv.L; l++) if (sv.tornL[l] && sv.sB[l] < 0) { s += (sv.x[sv.la[l] * 3 + axis] + sv.x[sv.lb[l] * 3 + axis]) / 2; c++; }
      return c ? s / c : NaN;
    };
    const v = paper({}, vline);
    frames(v, 150);
    expect(centre(v, 0)).toBeLessThan(-0.4);
    const h = paper({}, hline);
    frames(h, 150);
    // the line is in the lower part of the sheet (rows 30-33 of 48 from the top: y of about -0.7)
    expect(centre(h, 1)).toBeLessThan(-0.2);
  });

  it('a pull makes one main rip: two big pieces and hardly any scraps; Raggedness adds side cracks', () => {
    const run = (rag: number) => {
      const sv = paper({ raggedness: rag });
      frames(sv, 150);
      return { sizes: pieceSizes(sv.tris, sv.n), edges: sv.tornEdges().length, T: sv.tris.length / 3 };
    };
    const calm = run(0.3);
    expect(calm.sizes.length).toBeLessThanOrEqual(3);
    expect(calm.sizes[0]).toBeGreaterThan(calm.T * 0.35);
    expect(calm.sizes[1]).toBeGreaterThan(calm.T * 0.35);
    // no confetti: everything outside the two big pieces together is a sliver of the sheet
    expect(calm.sizes.slice(2).reduce((a, b) => a + b, 0)).toBeLessThan(calm.T * 0.02);
    expect(run(1).edges).toBeGreaterThan(run(0).edges);
  });

  it('a tougher sheet gives way later', () => {
    const first = (t: number) => {
      const sv = paper({ toughness: t });
      for (let f = 0; f < 200; f++) { if (sv.brokenCount > 50) return f; frames(sv, 1); }
      return 200;
    };
    expect(first(2)).toBeGreaterThan(first(0.6));
  });
});

describe('Tear Apart Goo', () => {
  it('is a lump of linked particles that stretches, with rest lengths that grow (flow), and snaps', () => {
    const sv = goo();
    const rest0 = sv.rest.slice();
    frames(sv, 75);
    let grown = 0;
    for (let l = 0; l < sv.L; l++) if (sv.rest[l] > rest0[l] * 1.3) grown++;
    expect(grown).toBeGreaterThan(50);
    expect(sv.stats().stretch.some((v) => v > 1.5)).toBe(true);
    frames(sv, 100);
    expect(sv.brokenCount).toBeGreaterThan(0);
  });

  it('Paper snaps at a lower stretch than Goo', () => {
    const p = paper();
    let pf = -1;
    for (let f = 0; f < 150 && pf < 0; f++) { if (p.brokenCount > 60) pf = f; frames(p, 1); }
    const g = goo();
    const len = () => { let m = 0; for (let l = 0; l < g.L; l++) m = Math.max(m, g.elongation(l)); return m; };
    let gf = -1, gmax = 0;
    for (let f = 0; f < 200 && gf < 0; f++) { gmax = Math.max(gmax, len()); if (g.brokenCount > 0) gf = f; frames(g, 1); }
    expect(pf).toBeGreaterThan(0);
    expect(gmax).toBeGreaterThan(2);
    // paper's most stretched link never gets near that
    const q = paper();
    frames(q, 100);
    let pmax = 0;
    for (let l = 0; l < q.L; l++) pmax = Math.max(pmax, Math.hypot(q.x[q.la[l] * 3] - q.x[q.lb[l] * 3], q.x[q.la[l] * 3 + 1] - q.x[q.lb[l] * 3 + 1]) / q.rest[l]);
    expect(pmax).toBeLessThan(gmax);
  });

  it('is drawn as ONE smooth surface that stays whole while a strand holds and splits in two when the neck snaps', () => {
    const sv = goo();
    frames(sv, 40);
    const early = gooSurface(sv, [0.4, 0.85, 0.22])!;
    expect(early).toBeTruthy();
    expect(early.indices.length / 3).toBeGreaterThan(2000);
    expect(pieceSizes(early.indices, early.positions.length / 3).length).toBe(1);
    // colours and normals are there, normals are unit length
    expect(early.colors.length).toBe(early.positions.length);
    expect(Math.hypot(early.normals[0], early.normals[1], early.normals[2])).toBeCloseTo(1, 3);
    frames(sv, 140);
    const late = gooSurface(sv, [0.4, 0.85, 0.22])!;
    const sizes = pieceSizes(late.indices, late.positions.length / 3);
    expect(sv.brokenCount).toBeGreaterThan(100);
    expect(sizes.length).toBeGreaterThanOrEqual(2);
    // the two blobs are the big pieces (no beads from thin strands breaking up)
    expect(sizes[1]).toBeGreaterThan(sizes[0] * 0.3);
  });

  it('is deterministic and the model is one glossy surface; points carry torn and stretch', () => {
    const a = goo(), b = goo();
    frames(a, 90);
    frames(b, 90);
    expect(same(a.x, b.x)).toBe(true);
    const m = tearModel(a, { gooColor: [0.4, 0.85, 0.22] });
    expect(m.parts.length).toBe(1);
    expect(m.parts[0].mesh.triangleCount).toBeGreaterThan(1000);
    const pts = tearPoints(a);
    expect(pts.attrs.torn).toBeTruthy();
    expect(pts.attrs.stretch).toBeTruthy();
    expect(createSolver(builtInSheet('goo', 40), settings({ material: 'goo' }), null)).toBeInstanceOf(GooSolver);
  });
});
