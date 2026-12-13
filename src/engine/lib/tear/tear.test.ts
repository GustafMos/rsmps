import { describe, expect, it } from 'vitest';
import { tearModel, tearPoints } from './mesh';
import { clearTearRuns, getTearRun, setTearRun, TearRun } from './run';
import { builtInSheet, gridSheet, sheetFromPoints } from './sheet';
import { seamOf, TearSolver } from './solver';
import { DEFAULT_SETTINGS, type TearMask, type TearSettings } from './types';
import { makePoints } from '../points';

const settings = (over: Partial<TearSettings> = {}): TearSettings => ({ ...DEFAULT_SETTINGS, ...over });
const frames = (sv: TearSolver, n: number) => sv.advance(n * sv.s.substeps);
const same = (a: Float32Array, b: Float32Array) => Buffer.from(a.buffer, a.byteOffset, a.byteLength).equals(Buffer.from(b.buffer, b.byteOffset, b.byteLength));
/** The first frame at which more than `over` links are broken, or -1. */
function firstBreak(sv: TearSolver, over: number, upto = 150): number {
  for (let f = 0; f <= upto; f++) {
    if (sv.brokenCount > over) return f;
    frames(sv, 1);
  }
  return -1;
}

describe('Tear Apart sheets', () => {
  it('the built-in card is a grid of triangles facing the front camera, the slime a domed lump', () => {
    const card = builtInSheet('paper', 40);
    expect(card.grid).toBeTruthy();
    expect(card.tris.length / 3).toBeGreaterThan(2 * 39 * 28);
    // a triangle's direction (cross product) faces -z, where the front camera sits
    const [a, b, c] = [card.tris[0], card.tris[1], card.tris[2]];
    const P = card.P;
    const ux = P[b * 3] - P[a * 3], uy = P[b * 3 + 1] - P[a * 3 + 1], vx = P[c * 3] - P[a * 3], vy = P[c * 3 + 1] - P[a * 3 + 1];
    expect(ux * vy - uy * vx).toBeLessThan(0);
    const goo = builtInSheet('goo', 40);
    expect(goo.box[2]).toBeLessThan(-0.3);
    expect(goo.present.filter((v) => v === 0).length).toBeGreaterThan(0);
  });

  it('points from a picture become a regular grid of the picture\'s shape, with its colours', () => {
    // a 40 x 20 picture, one point per 2 pixels, the right half clear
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
    // the clear right quarter takes no part
    expect(sheet.present[0 * 32 + 31]).toBe(0);
    expect(sheet.present[8 * 32 + 5]).toBe(1);
    expect(sheet.color[(8 * 32 + 5) * 4 + 2]).toBeCloseTo(0.7, 5);
    // 4 wide, as picture points are
    expect(sheet.box[3] - sheet.box[0]).toBeGreaterThan(2.9);
  });

  it('points with triangles keep them; a loose flat cloud gets joined up', () => {
    const g = gridSheet({ cols: 6, rows: 5, width: 1, height: 1, colorAt: () => [1, 1, 1, 1] });
    const withTris = sheetFromPoints(makePoints(g.P, {}, { tris: g.tris }), 40);
    expect(Array.from(withTris.tris)).toEqual(Array.from(g.tris));
    const cloud = sheetFromPoints(makePoints(g.P), 40);
    expect(cloud.tris.length).toBeGreaterThan(0);
  });
});

describe('Tear Apart solver', () => {
  it('a sheet that is pulled apart tears, from the top, along the middle', () => {
    const sh = builtInSheet('paper', 64);
    const sv = new TearSolver(sh, settings());
    const start = sv.brokenCount;
    expect(sv.aliveTris().length).toBeGreaterThan(sh.tris.length * 0.99);
    frames(sv, 45);
    expect(sv.brokenCount).toBeGreaterThan(start + 20);
    // the broken links are in the middle column band and in the upper part first
    let mid = 0, up = 0, total = 0;
    const [x0, y0, , x1, y1] = sh.box;
    for (let l = 0; l < sv.L; l++) {
      if (!sv.broken[l] || sv.kind[l] !== 0) continue;
      const a = sv.la[l], b = sv.lb[l];
      const mx = (sh.P[a * 3] + sh.P[b * 3]) / 2, my = (sh.P[a * 3 + 1] + sh.P[b * 3 + 1]) / 2;
      total++;
      if (Math.abs(mx - (x0 + x1) / 2) < 0.25 * (x1 - x0)) mid++;
      if (my > (y0 + y1) / 2) up++;
    }
    expect(mid / total).toBeGreaterThan(0.9);
    expect(up / total).toBeGreaterThan(0.7);
    // later the sheet is in two pieces: fewer whole triangles, and the points output carries them
    frames(sv, 90);
    const alive = sv.aliveTris();
    expect(alive.length).toBeLessThan(sh.tris.length * 0.97);
    const pts = tearPoints(sv);
    expect(pts.tris!.length).toBe(alive.length);
    expect(pts.attrs.torn.data.some((v) => v > 0.2)).toBe(true);
    expect(pts.attrs.Cd.size).toBe(4);
  });

  it('Paper breaks before Goo snaps, and Goo\'s links grow longer as it flows', () => {
    const paper = new TearSolver(builtInSheet('paper', 48), settings({ material: 'paper' }));
    const goo = new TearSolver(builtInSheet('goo', 48), settings({ material: 'goo' }));
    const fp = firstBreak(paper, 60);
    const fg = firstBreak(goo, 20, 200);
    expect(fp).toBeGreaterThan(0);
    expect(fg === -1 || fg > fp).toBe(true);
    // goo: some link rests at a longer length than it started with (strands), many times longer after a while
    frames(goo, 60);
    let maxE = 0;
    for (let l = 0; l < goo.L; l++) maxE = Math.max(maxE, goo.elongation(l));
    expect(maxE).toBeGreaterThan(1.8);
    // thin strands are drawn where the skin opened
    expect(goo.strandLinks().length).toBeGreaterThan(0);
    // paper links never change their rest length
    for (let l = 0; l < paper.L; l++) expect(paper.rest[l]).toBe(paper.rest0[l]);
  });

  it('Toughness: a tougher sheet gives way later; a higher Stretchiness makes goo snap later', () => {
    const weak = new TearSolver(builtInSheet('paper', 40), settings({ toughness: 0.5, raggedness: 0 }));
    const strong = new TearSolver(builtInSheet('paper', 40), settings({ toughness: 2, raggedness: 0 }));
    const a = firstBreak(weak, 20, 80);
    const b = firstBreak(strong, 20, 80);
    expect(a).toBeGreaterThan(0);
    expect(b === -1 || b >= a).toBe(true);
    const short = new TearSolver(builtInSheet('goo', 40), settings({ material: 'goo', stretchiness: 1.6 }));
    const long = new TearSolver(builtInSheet('goo', 40), settings({ material: 'goo', stretchiness: 9 }));
    frames(short, 70);
    frames(long, 70);
    expect(short.brokenCount).toBeGreaterThan(long.brokenCount);
  });

  it('is the same every time: two runs agree bit for bit, a different seed tears differently', () => {
    const run = () => {
      const sv = new TearSolver(builtInSheet('paper', 40), settings());
      frames(sv, 50);
      return sv;
    };
    const a = run(), b = run();
    expect(same(a.x, b.x)).toBe(true);
    expect(Buffer.from(a.broken).equals(Buffer.from(b.broken))).toBe(true);
    const c = new TearSolver(builtInSheet('paper', 40), settings({ seed: 7 }));
    frames(c, 50);
    expect(same(a.x, c.x)).toBe(false);
  });

  it('frame k is the same however it is reached: playing, scrubbing back, jumping', () => {
    const sh = builtInSheet('paper', 40);
    const play = new TearRun(sh, settings(), null);
    for (let f = 0; f <= 70; f++) play.ensure(f);
    const want = play.solver.x.slice();
    const wantBroken = play.solver.broken.slice();
    const scrub = new TearRun(sh, settings(), null);
    scrub.ensure(90);
    scrub.ensure(30);
    scrub.ensure(10);
    scrub.ensure(70);
    expect(same(scrub.solver.x, want)).toBe(true);
    expect(Buffer.from(scrub.solver.broken).equals(Buffer.from(wantBroken))).toBe(true);
    const jump = new TearRun(sh, settings(), null);
    jump.ensure(70);
    expect(same(jump.solver.x, want)).toBe(true);
    // checkpoints exist (every 24 frames) and are used
    expect(jump.checkpointCount).toBeGreaterThan(0);
  });

  it('"Tear here": the rip follows the drawn line, not the middle', () => {
    const sh = builtInSheet('paper', 56);
    const mask: TearMask = { width: 64, height: 48, data: new Float32Array(64 * 48) };
    for (let y = 0; y < 48; y++) for (let x = 14; x <= 17; x++) mask.data[y * 64 + x] = 1; // a line a quarter of the way across, top to bottom
    const xs = seamOf(mask);
    expect(xs[10]).toBeCloseTo(16 / 64, 1);
    const [x0, , , x1] = sh.box;
    const line = x0 + (16 / 64) * (x1 - x0), mid = (x0 + x1) / 2;
    const meanX = (m: TearMask | null) => {
      const sv = new TearSolver(sh, settings(), m);
      frames(sv, 90);
      let sum = 0, n = 0;
      for (let l = 0; l < sv.L; l++) {
        if (!sv.broken[l] || sv.kind[l] !== 0) continue;
        sum += (sh.P[sv.la[l] * 3] + sh.P[sv.lb[l] * 3]) / 2;
        n++;
      }
      return sum / n;
    };
    const without = meanX(null), withLine = meanX(mask);
    expect(Math.abs(without - mid)).toBeLessThan(0.3);
    expect(Math.abs(withLine - line)).toBeLessThan(0.4);
    expect(withLine).toBeLessThan(without - 0.5);
  });

  it('every way of tearing and both materials runs and breaks something', () => {
    for (const material of ['paper', 'goo'] as const) {
      for (const how of ['pulled', 'rip', 'hang', 'burst'] as const) {
        const sv = new TearSolver(builtInSheet(material, 40), settings({ material, how }));
        const before = sv.aliveTris().length;
        frames(sv, 100);
        for (let i = 0; i < sv.x.length; i++) expect(Number.isFinite(sv.x[i]), `${material} ${how}`).toBe(true);
        const stillAlive = sv.aliveTris().length;
        expect(stillAlive, `${material} ${how}`).toBeLessThan(before);
      }
    }
  });
});

describe('Tear Apart pictures', () => {
  it('Paper gets a front and a darker back; torn edges turn light; Goo gets a skin with thickness and strand tubes', () => {
    const sv = new TearSolver(builtInSheet('paper', 40), settings());
    expect(tearModel(sv, { gooColor: [0.4, 0.85, 0.22] }).parts).toHaveLength(2);
    frames(sv, 70);
    const m = tearModel(sv, { gooColor: [0.4, 0.85, 0.22] });
    const front = m.parts[0].mesh, back = m.parts[1].mesh;
    expect(front.triangleCount).toBe(back.triangleCount);
    expect(front.triangleCount).toBeLessThan(builtInSheet('paper', 40).tris.length / 3);
    const lum = (mesh: typeof front, i: number) => mesh.colors[i * 4] + mesh.colors[i * 4 + 1] + mesh.colors[i * 4 + 2];
    const stats = sv.stats();
    let edge = -1, plain = -1;
    for (let i = 0; i < sv.n; i++) {
      if (sv.sheet.present[i] && stats.torn[i] > 0.4 && edge < 0) edge = i;
      if (sv.sheet.present[i] && stats.torn[i] === 0 && plain < 0) plain = i;
    }
    expect(edge).toBeGreaterThanOrEqual(0);
    // a torn edge is light even where the card is dark
    expect(lum(back, edge)).toBeGreaterThan(0);
    const goo = new TearSolver(builtInSheet('goo', 40), settings({ material: 'goo' }));
    frames(goo, 90);
    const gm = tearModel(goo, { gooColor: [0.4, 0.85, 0.22] });
    expect(gm.parts.length).toBeGreaterThanOrEqual(3);
    expect(gm.parts[gm.parts.length - 1].mesh.materials[0].doubleSided).toBe(true);
  });
});

describe('Tear Apart kept runs', () => {
  it('a run is kept per node and signature', () => {
    clearTearRuns();
    const run = new TearRun(builtInSheet('paper', 24), settings(), null);
    setTearRun('n1', 'a', run);
    expect(getTearRun('n1', 'a')).toBe(run);
    expect(getTearRun('n1', 'b')).toBeNull();
    expect(getTearRun('n1', 'a')).toBeNull();
    clearTearRuns();
  });
});
