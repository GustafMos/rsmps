import { describe, expect, it } from 'vitest';
import { applyH, evalMesh, homography, invert3, isConvexQuad, limitMove, meshFolds, meshFor, pushMove, regularMesh, resampleMesh, tessellate, UNIT_QUAD, validMesh, type Pt } from './warp';

const near = (a: Pt, b: Pt, e = 1e-6) => Math.hypot(a[0] - b[0], a[1] - b[1]) < e;

describe('warp maths', () => {
  it('homography sends the four source points to the four destination points', () => {
    const dst: Pt[] = [[0.1, 0.2], [0.9, 0.1], [0.8, 0.9], [0.2, 0.7]];
    const h = homography(UNIT_QUAD, dst)!;
    expect(h).not.toBeNull();
    UNIT_QUAD.forEach((p, i) => expect(near(applyH(h, p), dst[i])).toBe(true));
  });
  it('the inverse undoes it', () => {
    const dst: Pt[] = [[0.1, 0.2], [0.9, 0.1], [0.8, 0.9], [0.2, 0.7]];
    const h = homography(UNIT_QUAD, dst)!;
    const inv = invert3(h)!;
    expect(near(applyH(inv, applyH(h, [0.3, 0.6])), [0.3, 0.6])).toBe(true);
  });
  it('is null for a degenerate quad', () => {
    expect(homography(UNIT_QUAD, [[0, 0], [1, 1], [0.5, 0.5], [0.2, 0.2]])).toBeNull();
    expect(homography(UNIT_QUAD, [[0, 0], [0, 0], [0, 0], [0, 0]])).toBeNull();
  });
  it('knows convex from crossed and dented quads', () => {
    expect(isConvexQuad(UNIT_QUAD)).toBe(true);
    expect(isConvexQuad([[0, 0], [1, 1], [1, 0], [0, 1]])).toBe(false);
    expect(isConvexQuad([[0, 0], [1, 0], [0.2, 0.2], [0, 1]])).toBe(false);
    expect(isConvexQuad([[0, 0], [0.5, 0], [1, 0], [0, 1]])).toBe(false);
  });
});

describe('mesh helpers', () => {
  it('regularMesh is a rows x cols grid over 0..1', () => {
    const m = regularMesh(3, 2);
    expect(m.length).toBe(2);
    expect(m[0].length).toBe(3);
    expect(m[1][2]).toEqual([1, 1]);
    expect(m[0][1]).toEqual([0.5, 0]);
  });
  it('validMesh checks the shape exactly', () => {
    expect(validMesh(regularMesh(3, 2), 3, 2)).not.toBeNull();
    expect(validMesh(regularMesh(3, 2), 2, 3)).toBeNull();
    expect(validMesh([], 3, 2)).toBeNull();
    expect(validMesh([[[0, 0], [NaN, 1]], [[0, 1], [1, 1]]], 2, 2)).toBeNull();
  });
  it('a regular mesh evaluates to the identity, smooth or linear', () => {
    const m = regularMesh(4, 4);
    for (const smooth of [true, false]) for (const [u, v] of [[0.13, 0.77], [0.5, 0.5], [1, 0], [0.99, 0.01]]) expect(near(evalMesh(m, smooth, u, v), [u, v], 1e-9)).toBe(true);
  });
  it('the smooth surface passes through every control point', () => {
    const m = regularMesh(4, 3);
    m[1][2] = [0.7, 0.62];
    expect(near(evalMesh(m, true, 2 / 3, 0.5), [0.7, 0.62], 1e-9)).toBe(true);
  });
  it('resample keeps the shape on a new grid', () => {
    const m = regularMesh(4, 4);
    m[1][1] = [0.4, 0.35];
    m[2][2] = [0.62, 0.7];
    const r = resampleMesh(m, 7, 7);
    expect(r.length).toBe(7);
    expect(r[0].length).toBe(7);
    // the new grid lies on the old surface
    for (const [rr, cc] of [[0, 0], [3, 3], [6, 6], [2, 5], [4, 1]]) expect(near(r[rr][cc], evalMesh(m, true, cc / 6, rr / 6), 1e-4)).toBe(true);
    // and the old points that survive stay put (old point (1,1) is at u=1/3, which is new column 2)
    expect(near(r[2][2], [0.4, 0.35], 1e-4)).toBe(true);
    expect(meshFor(m, 4, 4)).toEqual(m);
    expect(meshFor([], 3, 3)).toEqual(regularMesh(3, 3));
  });
  it('tessellate gives 2 triangles per piece with a regular uv grid', () => {
    const m = regularMesh(3, 3);
    const t = tessellate(m, true, 2);
    expect(t.length).toBe(4 * 4 * 6 * 4);
    for (let i = 0; i < t.length; i += 4) {
      expect(t[i]).toBeCloseTo(t[i + 2], 5);
      expect(t[i + 1]).toBeCloseTo(t[i + 3], 5);
    }
  });
});

describe('mesh folding', () => {
  it('a regular mesh does not fold; a dented, crossed or flipped one does', () => {
    expect(meshFolds(regularMesh(4, 4))).toBe(false);
    const dent = regularMesh(3, 3);
    dent[1][1] = [0.9, 0.9]; // past its lower right neighbour region -> cell flips
    dent[1][1] = [1.2, 1.2];
    expect(meshFolds(dent)).toBe(true);
    const flat = regularMesh(3, 3);
    flat[1][1] = [0.5, 0];
    expect(meshFolds(flat)).toBe(true);
    const mirrored = regularMesh(3, 3).map((row) => row.map((p) => [1 - p[0], p[1]] as Pt));
    expect(meshFolds(mirrored)).toBe(true);
  });
  it('limitMove lets a valid move through and stops a folding one at the limit', () => {
    const cur = regularMesh(4, 4);
    const ok = cur.map((r) => r.map((p) => [...p] as Pt));
    ok[1][1] = [0.4, 0.4];
    expect(limitMove(cur, ok)).toBe(ok);
    const bad = cur.map((r) => r.map((p) => [...p] as Pt));
    bad[1][1] = [1.4, 1.4];
    const got = limitMove(cur, bad);
    expect(meshFolds(got)).toBe(false);
    expect(got[1][1][0]).toBeGreaterThan(0.34);
    expect(got[1][1][0]).toBeLessThan(1.4);
    // a second try further along the same line stays at the limit (no jump)
    const again = limitMove(got, bad);
    expect(meshFolds(again)).toBe(false);
  });
  it('Smooth: control cells are fine but the drawn surface overshoots and folds, so the move is limited', () => {
    const cur = regularMesh(4, 2);
    const wanted = regularMesh(4, 2).map((row) => row.map((p) => [...p] as Pt));
    for (const row of wanted) { row[1][0] = 0.4; row[2][0] = 0.45; } // two columns squeezed together, the next far away
    expect(meshFolds(wanted, false)).toBe(false); // every control cell is a good quad
    expect(meshFolds(wanted, true)).toBe(true); // the smooth curve loops back
    const got = limitMove(cur, wanted, true);
    expect(got).not.toBe(wanted);
    expect(meshFolds(got, true)).toBe(false);
    expect(limitMove(cur, wanted, false)).toBe(wanted); // Linear draws the straight patches: fine
  });
  it('the fold check cuts as finely as the node draws (a coarser 4 would miss folds the node shows)', () => {
    let seed = 7;
    const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
    let folds = 0;
    let coarserDiffers = 0;
    for (let k = 0; k < 400; k++) {
      const cols = 3 + Math.floor(rnd() * 4);
      const rows = 3 + Math.floor(rnd() * 4);
      const m = regularMesh(cols, rows).map((row) => row.map((p) => [p[0] + (rnd() - 0.5) * 0.5, p[1] + (rnd() - 0.5) * 0.5] as Pt));
      const node = meshFolds(m, true, 8);
      if (node) folds++;
      if (node) expect(meshFolds(m, true)).toBe(true);
      if (meshFolds(m, true, 4) !== node) coarserDiffers++;
    }
    expect(folds).toBeGreaterThan(20);
    console.log('coarser (4) check disagreed with 8 on', coarserDiffers, 'of 400 meshes');
  });
  it('a 12 x 12 fold check is fast enough for a drag', () => {
    const m = regularMesh(12, 12);
    const t0 = performance.now();
    for (let i = 0; i < 13; i++) meshFolds(m, true);
    const ms = performance.now() - t0;
    console.log(`12x12 smooth limitMove cost (13 checks): ${ms.toFixed(1)} ms`);
    expect(ms).toBeLessThan(500);
  });
  it('a mesh that is already folded is never limited', () => {
    const folded = regularMesh(3, 3);
    folded[1][1] = [1.2, 1.2];
    const wanted = regularMesh(3, 3);
    wanted[1][1] = [1.4, 1.4];
    expect(limitMove(folded, wanted)).toBe(wanted);
  });
  it('changing Columns / Rows of an unfolded mesh does not fold it', () => {
    const m = regularMesh(4, 4);
    m[1][1] = [0.45, 0.45];
    m[2][2] = [0.55, 0.7];
    for (const [c, r] of [[3, 3], [6, 6], [7, 4], [12, 12], [2, 2]] as const) {
      expect(meshFolds(resampleMesh(m, c, r))).toBe(false);
    }
  });
});

describe('pushMove (force pull with Proportional Edit)', () => {
  const start = regularMesh(4, 4);
  // point 5 (row 1, col 1) with a small round falloff: its right/left/up/down neighbours follow a little
  const weights = start.flat().map((_, i) => (i === 5 ? 1 : [4, 6, 1, 9].includes(i) ? 0.3 : 0));
  const displaced = (d: Pt, k = 0): ReturnType<typeof regularMesh> =>
    start.map((row, r) => row.map((p, c) => { const i = r * 4 + c; const w0 = weights[i]; const w = w0 + k * (1 - w0); return [p[0] + d[0] * w, p[1] + d[1] * w] as Pt; }));

  for (const smooth of [false, true]) {
    const tag = smooth ? 'smooth' : 'linear';
    it(`a small pull that does not fold is the plain displaced mesh (${tag})`, () => {
      const out = pushMove(start, 5, [0.05, 0.02], weights, smooth);
      expect(out).toEqual(displaced([0.05, 0.02]));
    });
    it(`a pull across a neighbour lands the point exactly and never folds (${tag})`, () => {
      const d: Pt = [0.6, 0.1];
      expect(meshFolds(displaced(d), smooth)).toBe(true); // the old behaviour had to stop here
      const out = pushMove(start, 5, d, weights, smooth);
      expect(meshFolds(out, smooth)).toBe(false);
      expect(near(out[1][1], [start[1][1][0] + d[0], start[1][1][1] + d[1]])).toBe(true);
      expect(out[1][2][0]).toBeGreaterThan(displaced(d)[1][2][0]); // the neighbour was pushed further along
    });
    it(`only the points ahead are pushed: the far side of the picture stays (${tag})`, () => {
      const m = regularMesh(4, 4);
      const w = m.flat().map((_, i) => (i === 5 ? 1 : 0)); // Proportional Edit with a small radius: nobody else follows
      for (const d of [[0.6, 0], [0.6, 0.1], [0.3, 0.35], [-0.5, 0], [0, 0.7]] as Pt[]) {
        const out = pushMove(m, 5, d, w, smooth, { radius: 0.25, aspect: 9 / 16 });
        expect(meshFolds(out, smooth)).toBe(false);
        expect(near(out[1][1], [m[1][1][0] + d[0], m[1][1][1] + d[1]])).toBe(true);
        out.flat().forEach((p, i) => {
          const f = m.flat()[i];
          const ahead = (f[0] - m[1][1][0]) * d[0] + (f[1] - m[1][1][1]) * d[1] * (9 / 16) ** 2;
          if (i !== 5 && ahead <= 0) expect(p).toEqual(f);
        });
      }
    });
    it(`a pull that cannot go on stops instead of jumping (${tag})`, () => {
      const m = regularMesh(4, 4);
      const w = m.flat().map((_, i) => (i === 5 ? 1 : 0));
      let last = m[1][1][0];
      for (let x = 0.1; x < 2; x += 0.1) {
        const out = pushMove(m, 5, [x, 0], w, smooth, { radius: 0.25, aspect: 9 / 16 });
        expect(meshFolds(out, smooth)).toBe(false);
        expect(out[1][1][0]).toBeGreaterThan(last - 0.02);
        last = out[1][1][0];
      }
    });
    it(`dragging back to nothing gives the start mesh (${tag})`, () => {
      expect(pushMove(start, 5, [0, 0], weights, smooth)).toEqual(start);
    });
    it(`a folded start is not limited (${tag})`, () => {
      const folded = regularMesh(4, 4).map((row) => row.map((p) => [...p] as Pt));
      folded[1][1] = [0.9, 0.9];
      const out = pushMove(folded, 5, [0.1, 0.1], weights, smooth);
      expect(out[1][1]).toEqual([1, 1]);
    });
  }
});
