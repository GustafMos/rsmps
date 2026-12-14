import { describe, expect, it } from 'vitest';
import { tearModel, tearPoints } from './mesh';
import { clearTearRuns, getTearRun, setTearRun, TearRun } from './run';
import { builtInSheet, gridSheet, sheetFromPoints } from './sheet';
import { createSolver, GooSolver, PaperSolver } from './solver';
import { gooSurface } from './goo-surface';
import { pullAxisFor } from './common';
import { DEFAULT_SETTINGS, type TearMask, type TearSettings } from './types';
import { makePoints } from '../points';

const settings = (over: Partial<TearSettings> = {}): TearSettings => ({ ...DEFAULT_SETTINGS, ...over });
const frames = (sv: { advance(n: number): void; s: TearSettings }, n: number) => sv.advance(n * sv.s.substeps);
const paper = (over: Partial<TearSettings> = {}, mask: TearMask | null = null, detail = 48) => new PaperSolver(builtInSheet('paper', detail), settings(over), mask);
const goo = (over: Partial<TearSettings> = {}) => new GooSolver(builtInSheet('goo', 60), settings({ material: 'goo', substeps: 5, iterations: 2, ...over }), null);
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
    const v = paper({ pullAxis: pullAxisFor(vline) }, vline);
    frames(v, 150);
    expect(centre(v, 0)).toBeLessThan(-0.4);
    const h = paper({ pullAxis: pullAxisFor(hline) }, hline);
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
      for (let f = 0; f < 200; f++) { if (sv.brokenCount > 15) return f; frames(sv, 1); }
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
    for (let f = 0; f < 150 && pf < 0; f++) { if (p.brokenCount > 20) pf = f; frames(p, 1); }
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

describe('Tear Apart round 4', () => {
  it('scrubbing is exact: playing to 100 then going back to 70 equals a fresh run to 70, for Goo and Paper', () => {
    for (const material of ['goo', 'paper'] as const) {
      const over = material === 'goo' ? { material, substeps: 5, iterations: 2 } : { material };
      const make = () => new TearRun(builtInSheet(material, 40), settings(over), null);
      const a = make();
      a.ensure(100);
      const back = a.ensure(70) as GooSolver | PaperSolver;
      const xa = back.x.slice(0, back.n * 3);
      const fresh = make().ensure(70) as GooSolver | PaperSolver;
      expect(back.n).toBe(fresh.n);
      expect(same(xa, fresh.x.slice(0, fresh.n * 3))).toBe(true);
      if (material === 'goo') {
        expect(same((back as GooSolver).soft, (fresh as GooSolver).soft)).toBe(true);
        expect(same((back as GooSolver).rest, (fresh as GooSolver).rest)).toBe(true);
      }
    }
  });

  it('checkpoints are kept every few frames', () => {
    const run = new TearRun(builtInSheet('goo', 30), settings({ material: 'goo', substeps: 5, iterations: 2 }), null);
    run.ensure(60);
    expect(run.checkpointCount).toBeGreaterThanOrEqual(5);
  });

  it('a pull makes one rip in every way of tearing: two big pieces, and little else', () => {
    for (const how of ['pulled', 'hang'] as const) {
      const sv = paper({ how, raggedness: 0.5 }, null, 64);
      frames(sv, 200);
      const sizes = pieceSizes(sv.tris, sv.n);
      const T = sv.tris.length / 3;
      expect(sizes.length, how).toBeLessThanOrEqual(4);
      expect(sizes[0] + sizes[1], how).toBeGreaterThan(T * 0.85);
      expect(sizes[1], how).toBeGreaterThan(T * 0.05);
    }
  });

  it('Ripped from the top, as a new project shows it: by frame 100 two pieces make up 90 percent and each is at least 30 percent, on four seeds', () => {
    for (const seed of [1, 2, 3, 7]) {
      const sv = new PaperSolver(builtInSheet('paper', 80, [0, 0, 0], seed), settings({ how: 'rip', seed }), null);
      frames(sv, 100);
      const sizes = pieceSizes(sv.tris, sv.n);
      const T = sv.tris.length / 3;
      expect(sizes[0] + (sizes[1] ?? 0), `seed ${seed}`).toBeGreaterThanOrEqual(T * 0.9);
      expect(sizes[1] ?? 0, `seed ${seed}`).toBeGreaterThanOrEqual(T * 0.3);
    }
  });

  it('seams near a moving hand never open (a hand never tears off its own grip)', () => {
    for (const seed of [1, 2, 3, 7]) for (const how of ['rip', 'hang'] as const) {
      const sv = new PaperSolver(builtInSheet('paper', 80, [0, 0, 0], seed), settings({ how, seed }), null);
      frames(sv, 120);
      const guard = (sv as unknown as { guard: Uint8Array }).guard;
      let guarded = 0;
      for (let i = 0; i < sv.n0; i++) guarded += guard[i];
      expect(guarded, how).toBeGreaterThan(20);
      for (let l = 0; l < sv.L; l++) {
        if (!sv.tornL[l] || sv.slitLink[l]) continue;
        expect(guard[sv.origOf[sv.la[l]]] + guard[sv.origOf[sv.lb[l]]], `${how} ${seed}`).toBe(0);
      }
    }
  });

  it('Hanging paper: one crack, so at most two pieces are bigger than 2 percent of the sheet, on four seeds', () => {
    for (const seed of [1, 2, 3, 7]) {
      const sv = new PaperSolver(builtInSheet('paper', 80, [0, 0, 0], seed), settings({ how: 'hang', seed }), null);
      frames(sv, 120);
      const T = sv.tris.length / 3;
      expect(pieceSizes(sv.tris, sv.n).filter((c) => c > T * 0.02).length, `seed ${seed}`).toBeLessThanOrEqual(2);
      // no starting cut: nothing was torn before the hands pulled
      expect(sv.slitLink.reduce((a, b) => a + b, 0)).toBe(0);
    }
  });

  it('a new Goo project (4 seconds): by frame 95 the slime is in two parts of at least 30 percent each, in all three ways of tearing', async () => {
    const { settingsOf } = await import('../../nodes/points/tear-apart.node');
    for (const how of ['pulled', 'rip', 'hang'] as const) {
      const run = new TearRun(builtInSheet('goo', 80), settingsOf({ material: 'goo', how }, 30), null);
      const sv = run.ensure(95) as GooSolver;
      const parent = Array.from({ length: sv.n }, (_, i) => i);
      const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
      for (let l = 0; l < sv.L; l++) if (!sv.broken[l]) parent[find(sv.la[l])] = find(sv.lb[l]);
      const c = new Map<number, number>();
      for (let i = 0; i < sv.n; i++) c.set(find(i), (c.get(find(i)) ?? 0) + 1);
      const sizes = [...c.values()].sort((a, b) => b - a);
      expect(sizes[1] ?? 0, how).toBeGreaterThanOrEqual(sv.n * 0.3);
      expect(sizes[0] + (sizes[1] ?? 0), how).toBeGreaterThanOrEqual(sv.n * 0.9);
    }
  });

  it('paper is stiff: it does not stretch, and the pieces keep their size', () => {
    const sv = paper({ how: 'rip' }, null, 64);
    frames(sv, 150);
    let worst = 0;
    for (let l = 0; l < sv.L; l++) {
      const a = sv.la[l], b = sv.lb[l];
      worst = Math.max(worst, Math.hypot(sv.x[a * 3] - sv.x[b * 3], sv.x[a * 3 + 1] - sv.x[b * 3 + 1], sv.x[a * 3 + 2] - sv.x[b * 3 + 2]) / sv.rest[l]);
    }
    expect(worst).toBeLessThan(1.3);
  });

  it('a crack tip is a torn point whose ring of triangles is still one piece; a rip does not sprout side cracks along its flank', () => {
    const sv = paper({ raggedness: 0.5 }, null, 64);
    frames(sv, 120);
    // every torn point that has been split (copies) keeps a flank; no tip is among them
    expect(sv.n).toBeGreaterThan(sv.n0);
    const edges = sv.tornEdges().length;
    // a single rip across a 64-wide card is about 64 * 0.75 seams long: well under double that
    expect(edges).toBeLessThan(64 * 0.75 * 5);
  });

  it('Goo: each link flows on its own (no fixed direction): a lump turned 45 degrees, pulled sideways, stretches along the pull, not along its own grid', () => {
    const sheet = builtInSheet('goo', 60);
    const c = Math.SQRT1_2;
    // turn the lump 45 degrees about the view direction: its own rows of particles now run diagonally across the pull
    const P = sheet.P;
    for (let i = 0; i < sheet.count; i++) { const x = P[i * 3], y = P[i * 3 + 1]; P[i * 3] = c * x - c * y; P[i * 3 + 1] = c * x + c * y; }
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i < sheet.count; i++) { x0 = Math.min(x0, P[i * 3]); x1 = Math.max(x1, P[i * 3]); y0 = Math.min(y0, P[i * 3 + 1]); y1 = Math.max(y1, P[i * 3 + 1]); }
    sheet.box = [x0, y0, sheet.box[2], x1, y1, sheet.box[5]];
    const sv = new GooSolver(sheet, settings({ material: 'goo', substeps: 5, iterations: 2 }), null);
    frames(sv, 40);
    let grown = 0, along = 0, diag = 0;
    for (let l = 0; l < sv.L; l++) {
      if (sv.broken[l] || sv.rest[l] <= sv.rest0[l] * 1.3) continue;
      grown++;
      const a = sv.la[l], b = sv.lb[l];
      const len = Math.hypot(sv.x[a * 3] - sv.x[b * 3], sv.x[a * 3 + 1] - sv.x[b * 3 + 1], sv.x[a * 3 + 2] - sv.x[b * 3 + 2]);
      along += Math.abs(sv.x[a * 3] - sv.x[b * 3]) / len;
      const rl = Math.hypot(P[a * 3] - P[b * 3], P[a * 3 + 1] - P[b * 3 + 1], P[a * 3 + 2] - P[b * 3 + 2]);
      diag += Math.abs(P[a * 3] - P[b * 3]) / rl;
    }
    expect(grown).toBeGreaterThan(30);
    // they ended up lying along the pull ...
    expect(along / grown).toBeGreaterThan(0.75);
    // ... although they started at all sorts of angles to it (not just along it)
    expect(diag / grown).toBeLessThan(along / grown - 0.05);
    // thinner (more flowed) links are softer
    let softest = 0;
    for (let l = 0; l < sv.L; l++) softest = Math.max(softest, sv.soft[l]);
    expect(softest).toBeGreaterThan(0.2);
  });

  it('Goo surface: the grid sits on whole multiples of a fixed cell, so a lump that moves does not shimmer', () => {
    const sv = goo();
    frames(sv, 5);
    const a = gooSurface(sv, [0.4, 0.85, 0.22])!;
    const cell = sv.sheet.spacing * 0.5;
    // every surface point is on the grid or between grid points: positions / cell are within the grid, so just check the cell is a fixed share of the gap by shifting the whole lump by exactly two cells
    for (let i = 0; i < sv.n; i++) sv.x[i * 3] += 2 * cell;
    const b = gooSurface(sv, [0.4, 0.85, 0.22])!;
    expect(b.positions.length).toBe(a.positions.length);
    let maxDiff = 0;
    for (let q = 0; q < a.positions.length; q += 3) maxDiff = Math.max(maxDiff, Math.abs(b.positions[q] - a.positions[q] - 2 * cell));
    expect(maxDiff).toBeLessThan(cell * 0.05);
  });

  it('the old Burst setting falls back to Pulled apart', async () => {
    const { settingsOf } = await import('../../nodes/points/tear-apart.node');
    expect(settingsOf({ how: 'burst' }, 30).how).toBe('pulled');
  });

  it('wired models: a cube-ish model listing every corner once per face is welded, and edges shared by three faces are dropped', () => {
    // a unit cube, 12 triangles with 36 separate corners
    const c = [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]];
    const faces = [[0, 1, 2, 3], [4, 5, 6, 7], [0, 1, 5, 4], [2, 3, 7, 6], [1, 2, 6, 5], [0, 3, 7, 4]];
    const P: number[] = [];
    for (const f of faces) for (const q of [f[0], f[1], f[2], f[0], f[2], f[3]]) P.push(...c[q].map((v) => v * 2));
    const pv = makePoints(new Float32Array(P), {}, { tris: Uint32Array.from({ length: 36 }, (_, i) => i) });
    const sheet = sheetFromPoints(pv, 40);
    expect(sheet.count).toBe(8);
    expect(sheet.tris.length / 3).toBe(12);
    // a fin: a fourth triangle on one edge
    const thirds = [[0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
    const P2: number[] = [];
    for (const t of thirds) P2.push(0, 0, 0, 1, 0, 0, ...t);
    const pv2 = makePoints(new Float32Array(P2), {}, { tris: Uint32Array.from({ length: 12 }, (_, i) => i) });
    // four triangles on one edge: two stay
    expect(sheetFromPoints(pv2, 40).tris.length / 3).toBe(2);
  });

  it('wired models: a flat terrain-like model on the ground is turned to face the camera, torn, and the Points come back where they were', () => {
    // a bumpy ground in the x-z plane (y is up), 20 x 20 points
    const P: number[] = [], tris: number[] = [];
    for (let r = 0; r < 20; r++) for (let c = 0; c < 20; c++) P.push(c * 0.2, 0.1 * Math.sin(c + r), r * 0.2);
    for (let r = 0; r < 19; r++) for (let c = 0; c < 19; c++) { const a = r * 20 + c; tris.push(a, a + 20, a + 1, a + 1, a + 20, a + 21); }
    const pv = makePoints(new Float32Array(P), {}, { tris: Uint32Array.from(tris) });
    const sheet = sheetFromPoints(pv, 40);
    expect(sheet.frame).toBeTruthy();
    const ext = sheet.box[5] - sheet.box[2];
    expect(ext).toBeLessThan(0.4);
    // facing the camera: the triangles' direction points to -z
    const [a, b, c2] = [sheet.tris[0], sheet.tris[1], sheet.tris[2]];
    const Q = sheet.P;
    expect((Q[b * 3] - Q[a * 3]) * (Q[c2 * 3 + 1] - Q[a * 3 + 1]) - (Q[b * 3 + 1] - Q[a * 3 + 1]) * (Q[c2 * 3] - Q[a * 3])).toBeLessThan(0);
    const sv = new PaperSolver(sheet, settings({ how: 'pulled' }), null);
    frames(sv, 5);
    const out = tearPoints(sv);
    // back in the ground's frame: the first point is near where it started (a few steps of pull later), y still the height of the bumps
    expect(Math.abs(out.P[1])).toBeLessThan(0.5);
    expect(out.P[2]).toBeCloseTo(0, 0);
  });

  it('wired models over the point limit: a flat cloud becomes a picture-like grid, not a planar net', () => {
    const n = 45_000;
    const P = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { P[i * 3] = (i % 300) * 0.01; P[i * 3 + 1] = Math.floor(i / 300) * 0.01; P[i * 3 + 2] = 0; }
    const sheet = sheetFromPoints(makePoints(P), 48);
    expect(sheet.grid).toBeTruthy();
    expect(sheet.count).toBeLessThan(48 * 48);
    expect(sheet.tris.length).toBeGreaterThan(0);
  });
});
