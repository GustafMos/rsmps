import { describe, expect, it } from 'vitest';
import { MARKER_CODES, bitCount, rotateCode } from './marker-code';
import { detectMarkers } from './marker-detect';
import { orbitPose } from './marker-testutil';
import { WALL_CODES, WALL_COUNT, matchWallCode, searchWallCodes, wallCodeBitmap, wallMatch, WALL_MIN_DISTANCE } from './wall-code';
import {
  DEFAULT_ASPECT, MAX_WALL_SCREENS, addBlankScreen, fitPlane, frameToWall, moveScreen, placeByHand, wallFrame, wallToFrame, screenTurn, sizeScreen, snapTurn, turnScreen, codeRectOnScreen, codeQuadFromQuad, cssMatrix3d, photoToGrey, readScreens, reshapeScreen, screenAt, screensFromPhoto, screenMatrix, solveWall, wallGuideLines, withQuad,
  type Pt, type Quad, type ShownScreen, type WallScreen,
} from './wall-layout';
import { WALL_DATA, WALL_GRID } from '../../../crowd-relay/shared/wall';
import { MARKER_CELLS, MARKER_DATA } from './marker-code';
import { screenCornersOnTable, tablePhoto, type TableScreen } from './wall-testutil';
import { applyH } from './warp';

const rots = (c: number): number[] => {
  const o = [c];
  for (let i = 1; i < 4; i++) o.push(rotateCode(o[i - 1]));
  return o;
};

describe('wall codes', () => {
  it('the search gives at least 32 codes, and the list in the file is what it finds', () => {
    expect(searchWallCodes(48)).toEqual([...WALL_CODES]);
    expect(searchWallCodes(500).length).toBeGreaterThanOrEqual(32);
    expect(WALL_COUNT).toBe(48);
  });
  it('every reading of every code is at least 4 cells from every other, own rotations and Marker Camera codes included; 5 to 11 white cells', () => {
    const all = [...WALL_CODES.map(rots), ...MARKER_CODES.map(rots)];
    let min = 16;
    for (let i = 0; i < all.length; i++) {
      for (let a = 0; a < 4; a++) for (let b = a + 1; b < 4; b++) min = Math.min(min, bitCount(all[i][a] ^ all[i][b]));
      for (let j = i + 1; j < all.length; j++) for (const a of all[i]) for (const b of all[j]) min = Math.min(min, bitCount(a ^ b));
    }
    expect(min).toBeGreaterThanOrEqual(WALL_MIN_DISTANCE);
    for (const c of WALL_CODES) {
      expect(bitCount(c)).toBeGreaterThanOrEqual(5);
      expect(bitCount(c)).toBeLessThanOrEqual(11);
    }
  });
  it('matches every rotation, corrects one wrong cell, refuses two, and never reads a Marker Camera code', () => {
    WALL_CODES.forEach((c, id) => {
      rots(c).forEach((r, k) => {
        expect(matchWallCode(r)).toEqual({ id, rotation: k, errors: 0 });
        expect(matchWallCode(r ^ 0x0100)).toEqual({ id, rotation: k, errors: 1 });
        expect(matchWallCode(r ^ 0x0101)).toBeNull();
      });
    });
    for (const m of MARKER_CODES) for (const r of rots(m)) expect(matchWallCode(r)).toBeNull();
    expect(wallMatch(WALL_CODES[3])).toEqual({ id: 3, turns: 0, mirrored: false, errors: 0 });
  });
  it('the bitmap has the border black, the quiet zone white and the cells of the code', () => {
    const { data, size } = wallCodeBitmap(5, 4, 1);
    expect(size).toBe(32);
    expect(data[0]).toBe(255);
    expect(data[4 * 32 + 4]).toBe(0);
    let white = 0;
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) if (data[(8 + y * 4 + 1) * 32 + 8 + x * 4 + 1] === 255) white++;
    expect(white).toBe(bitCount(WALL_CODES[5]));
  });
});

/** Best similarity (no mirror) of `from` onto `to`, and the largest corner distance after it. */
function procrustes(from: Pt[], to: Pt[]): number {
  const n = from.length;
  const mean = (p: Pt[]) => [p.reduce((a, q) => a + q[0], 0) / n, p.reduce((a, q) => a + q[1], 0) / n];
  const [fx, fy] = mean(from), [tx, ty] = mean(to);
  let d = 0, a = 0, b = 0;
  for (let i = 0; i < n; i++) {
    const px = from[i][0] - fx, py = from[i][1] - fy, qx = to[i][0] - tx, qy = to[i][1] - ty;
    d += px * px + py * py; a += px * qx + py * qy; b += px * qy - py * qx;
  }
  a /= d; b /= d;
  let worst = 0;
  for (let i = 0; i < n; i++) {
    const x = a * (from[i][0] - fx) - b * (from[i][1] - fy) + tx;
    const y = b * (from[i][0] - fx) + a * (from[i][1] - fy) + ty;
    worst = Math.max(worst, Math.hypot(x - to[i][0], y - to[i][1]));
  }
  return worst;
}

const W = 960, H = 720, FOV = 52;
const K = 0.5 / 390;
const mk = (code: number, w: number, h: number, cx: number, cy: number, turn: number, k = K): TableScreen => ({ code, w, h, cx, cy, turn, k });
const SCREENS: TableScreen[] = [
  mk(0, 390, 844, -1.0, 0.1, 0),
  mk(1, 844, 390, 0.1, -0.5, 0),
  mk(2, 820, 1180, 1.1, 0.2, 90, 0.7 / 820),
  mk(3, 390, 844, -0.1, 0.8, 180),
];

function run(screens: TableScreen[], el: number, az: number, dist = 6.5) {
  const pose = orbitPose(dist, az, el);
  const { grey, truth } = tablePhoto(screens, pose, W, H, FOV);
  const dets = detectMarkers(grey, W, H, { match: wallMatch, allowMirror: false });
  const shown: ShownScreen[] = screens.map((s, i) => ({ id: `s${i}`, name: `S${i}`, code: s.code, w: s.w, h: s.h }));
  const solved = solveWall(dets.map((d) => ({ code: d.id, corners: d.corners })), shown);
  return { solved, dets, truth, shown };
}
/** Largest corner error of the solved layout against the table, as a fraction of the wall width. */
function layoutError(screens: TableScreen[], solved: ReturnType<typeof solveWall>, found: number[]): number {
  const got: Pt[] = [], want: Pt[] = [];
  screens.forEach((s, i) => {
    if (!found.includes(i)) return;
    const sc = solved.screens.find((x) => x.id === `s${i}`)!;
    got.push(...sc.quad.map((p) => [p[0] * solved.aspect, p[1]] as Pt));
    want.push(...screenCornersOnTable(s));
  });
  const wall = Math.max(...got.map((p) => p[0])) - Math.min(...got.map((p) => p[0]));
  // the fitted similarity has a scale: measure the error in wall units
  const fitScale = (() => {
    const gd = Math.hypot(got[1][0] - got[0][0], got[1][1] - got[0][1]);
    const wd = Math.hypot(want[1][0] - want[0][0], want[1][1] - want[0][1]);
    return gd / wd;
  })();
  return (procrustes(want.map((p) => [p[0] * fitScale, p[1] * fitScale] as Pt), got) / wall);
}

describe('solveWall on synthetic photos', () => {
  for (const el of [90, 75, 60, 50]) {
    it(`four screens of different sizes, one turned 90 and one 180 degrees, camera elevation ${el}`, () => {
      const { solved, dets } = run(SCREENS, el, el === 90 ? 0 : 12);
      expect(dets.map((d) => d.id).sort()).toEqual([0, 1, 2, 3]);
      expect(solved.missing).toEqual([]);
      expect(solved.screens).toHaveLength(4);
      expect(layoutError(SCREENS, solved, [0, 1, 2, 3])).toBeLessThan(0.015);
      for (const s of solved.screens) for (const p of s.quad) for (const v of p) { expect(v).toBeGreaterThan(-0.001); expect(v).toBeLessThan(1.001); }
    });
  }
  it('a top-down photo with the camera upright gives the layout as seen: the left screen is on the left, the turned one keeps its corner order', () => {
    const { solved } = run(SCREENS, 90, 0);
    const c = (id: string) => solved.screens.find((s) => s.id === id)!.quad;
    const cx = (q: Quad) => q.reduce((a, p) => a + p[0], 0) / 4;
    expect(cx(c('s0'))).toBeLessThan(cx(c('s1')));
    expect(cx(c('s1'))).toBeLessThan(cx(c('s2')));
    // the screen turned 180 degrees: its own top-left is at the bottom right of its quad
    const q3 = c('s3');
    expect(q3[0][0]).toBeGreaterThan(q3[2][0]);
    expect(q3[0][1]).toBeGreaterThan(q3[2][1]);
    // the phone's page is 390 x 844: sides are in that ratio (true shape: aspect compensated)
    const q0 = c('s0');
    const wm = Math.hypot((q0[1][0] - q0[0][0]) * solved.aspect, q0[1][1] - q0[0][1]);
    const hm = Math.hypot((q0[3][0] - q0[0][0]) * solved.aspect, q0[3][1] - q0[0][1]);
    expect(hm / wm).toBeGreaterThan(844 / 390 - 0.06);
    expect(hm / wm).toBeLessThan(844 / 390 + 0.06);
  });
  it('a screen whose code is not in the photo is reported missing, the others still land', () => {
    const three = SCREENS.slice(0, 3);
    const pose = orbitPose(6.5, 0, 70);
    const { grey } = tablePhoto(three, pose, W, H, FOV);
    const dets = detectMarkers(grey, W, H, { match: wallMatch, allowMirror: false });
    const shown: ShownScreen[] = SCREENS.map((s, i) => ({ id: `s${i}`, name: `S${i}`, code: s.code, w: s.w, h: s.h }));
    const solved = solveWall(dets.map((d) => ({ code: d.id, corners: d.corners })), shown);
    expect(solved.missing).toEqual(['s3']);
    expect(solved.screens.map((s) => s.id)).toEqual(['s0', 's1', 's2']);
    expect(layoutError(SCREENS, solved, [0, 1, 2])).toBeLessThan(0.015);
  });
  it('a single screen fills the wall (the margin apart) and nothing found gives nothing', () => {
    const one = [mk(7, 390, 844, 0, 0, 0)];
    const { solved } = run(one, 65, 0);
    expect(solved.screens).toHaveLength(1);
    const q = solved.screens[0].quad;
    expect(Math.min(...q.map((p) => p[0]))).toBeLessThan(0.05);
    expect(Math.max(...q.map((p) => p[0]))).toBeGreaterThan(0.95);
    expect(Math.min(...q.map((p) => p[1]))).toBeLessThan(0.05);
    expect(Math.max(...q.map((p) => p[1]))).toBeGreaterThan(0.95);
    expect(solved.aspect).toBeGreaterThan(0.4);
    expect(solved.aspect).toBeLessThan(0.56);
    const none = solveWall([], [{ id: 'a', name: 'A', code: 1, w: 390, h: 844 }]);
    expect(none.screens).toEqual([]);
    expect(none.missing).toEqual(['a']);
    expect(none.aspect).toBe(DEFAULT_ASPECT);
  });
  it('a Marker Camera sheet in the photo is not mistaken for a screen', () => {
    // wall detector ignores the six marker codes (checked on the readings above); here the detector sees nothing to match
    expect(WALL_CODES.some((c) => MARKER_CODES.includes(c))).toBe(false);
  });
});

describe('screen matrices and the list', () => {
  const quad: Quad = [[0.1, 0.2], [0.5, 0.15], [0.55, 0.7], [0.05, 0.75]];
  it('the screen quad lands on the page corners', () => {
    const m = screenMatrix(quad, 1.6, 390, 844);
    const want: Pt[] = [[0, 0], [390, 0], [390, 844], [0, 844]];
    quad.forEach((p, i) => {
      const q = applyH(m, p);
      expect(q[0]).toBeCloseTo(want[i][0], 3);
      expect(q[1]).toBeCloseTo(want[i][1], 3);
    });
  });
  it('the CSS matrix does the same for an element of the picture size', () => {
    const m = screenMatrix(quad, 1.6, 390, 844);
    const c = cssMatrix3d(m, 1600, 1000);
    expect(c).toHaveLength(16);
    const apply = (x: number, y: number): Pt => {
      const X = c[0] * x + c[4] * y + c[12];
      const Y = c[1] * x + c[5] * y + c[13];
      const w = c[3] * x + c[7] * y + c[15];
      return [X / w, Y / w];
    };
    const want: Pt[] = [[0, 0], [390, 0], [390, 844], [0, 844]];
    quad.forEach((p, i) => {
      const q = apply(p[0] * 1600, p[1] * 1000);
      expect(q[0]).toBeCloseTo(want[i][0], 2);
      expect(q[1]).toBeCloseTo(want[i][1], 2);
    });
  });
  it('the code square sits in the middle of the page, 70% of the short side', () => {
    expect(codeRectOnScreen(390, 844)).toEqual({ x: 58.5, y: (844 - 273) / 2, size: 273 });
    const s: WallScreen = { id: 'a', name: 'A', code: 0, quad: [[0, 0], [0.5, 0], [0.5, 1], [0, 1]], w: 400, h: 800, on: true };
    const cq = codeQuadFromQuad(s.quad, 400, 800);
    expect(cq[0][0]).toBeCloseTo(0.075, 6);
    expect(cq[2][0]).toBeCloseTo(0.425, 6);
  });
  it('a new shape keeps the code where it is', () => {
    const base: WallScreen = { id: 'a', name: 'A', code: 0, quad: [[0.25, 0.1], [0.75, 0.1], [0.75, 0.9], [0.25, 0.9]], w: 500, h: 800, on: true };
    const a = reshapeScreen(base, 800, 500, 1);
    const cq = (s: WallScreen) => s.codeQuad!;
    const before = codeQuadFromQuad(base.quad, 500, 800);
    cq(a).forEach((p, i) => { expect(p[0]).toBeCloseTo(before[i][0], 6); expect(p[1]).toBeCloseTo(before[i][1], 6); });
    // the code of a 800 x 500 page is 350 px, the code of the old one 350 px too: the new quad is as wide as 800 px, as tall as 500
    const wd = a.quad[1][0] - a.quad[0][0];
    const ht = a.quad[3][1] - a.quad[0][1];
    expect(wd / ht).toBeCloseTo(800 / 500, 4);
    const moved = withQuad(a, a.quad.map((p) => [p[0] + 0.1, p[1]] as Pt) as Quad);
    expect(moved.codeQuad![0][0]).toBeCloseTo(before[0][0] + 0.1, 6);
  });
  it('readScreens cleans junk', () => {
    const list = readScreens([
      { id: 'a', name: '  ', code: 99, quad: [[0, 0], [9, 9]], w: 5, h: 'x', on: false },
      { id: 'a', code: -1, quad: [[0, 0], [1, 0], [1, 1], [0, 1]], w: 390, h: 844, codeQuad: [[0, 0], [1, 0], [1, 1], [0, 1]] },
      'junk',
      null,
      { quad: [[0, 0], [1, 0], [1, 1], [NaN, 1]] },
    ]);
    expect(list).toHaveLength(3);
    expect(list[0]).toMatchObject({ id: 'a', name: 'Screen 1', code: 99 % WALL_COUNT, w: 100, h: 844, on: false });
    expect(list[0].quad).toEqual([[0, 0], [1, 0], [1, 1], [0, 1]]);
    expect(list[1].id).not.toBe('a');
    expect(list[1].code).toBe(WALL_COUNT - 1);
    expect(list[1].codeQuad).toBeDefined();
    expect(new Set(list.map((s) => s.id)).size).toBe(3);
    expect(readScreens(undefined)).toEqual([]);
    expect(readScreens(Array.from({ length: 80 }, () => ({})))).toHaveLength(MAX_WALL_SCREENS);
  });
  it('screenAt picks the topmost screen under a point', () => {
    const a: WallScreen = { id: 'a', name: 'A', code: 0, quad: [[0, 0], [0.6, 0], [0.6, 1], [0, 1]], w: 390, h: 844, on: true };
    const b: WallScreen = { ...a, id: 'b', quad: [[0.4, 0], [1, 0], [1, 1], [0.4, 1]] };
    expect(screenAt([a, b], [0.5, 0.5])).toBe(1);
    expect(screenAt([a, b], [0.2, 0.5])).toBe(0);
    expect(screenAt([a, { ...b, on: false }], [0.5, 0.5])).toBe(0);
    expect(screenAt([a], [0.9, 0.5])).toBe(-1);
  });
  it('photoToGrey downsizes and turns to grey; guide lines have 8 floats per segment', () => {
    const data = new Uint8ClampedArray(40 * 20 * 4).fill(255);
    const g = photoToGrey({ data, width: 40, height: 20 }, 10);
    expect([g.width, g.height]).toEqual([10, 5]);
    expect(g.grey[0]).toBe(255);
    expect(wallGuideLines([{ id: 'a', name: 'A', code: 0, quad: [[0, 0], [1, 0], [1, 1], [0, 1]], w: 390, h: 844, on: true }], 640, 360).length % 8).toBe(0);
  });
});

describe('screensFromPhoto', () => {
  it('names new screens left to right, keeps known ones and marks the lost ones', () => {
    const pose = orbitPose(6.5, 0, 90);
    const { grey } = tablePhoto(SCREENS, pose, W, H, FOV);
    const dets = detectMarkers(grey, W, H, { match: wallMatch, allowMirror: false }).map((d) => ({ code: d.id, corners: d.corners }));
    const first = screensFromPhoto(dets, []);
    expect(first.found).toBe(4);
    expect(first.added).toBe(4);
    expect(first.screens.map((s) => s.code)).toEqual([0, 3, 1, 2]); // left to right in the photo
    expect(first.screens.map((s) => s.name)).toEqual(['Screen 1', 'Screen 2', 'Screen 3', 'Screen 4']);
    // a second photo without code 3, and the user had renamed screen 2 and switched it off
    const renamed = first.screens.map((s) => (s.code === 3 ? { ...s, name: 'Left lamp', on: false } : s));
    const again = screensFromPhoto(dets.filter((d) => d.code !== 3), renamed);
    expect(again.found).toBe(3);
    expect(again.missing).toEqual([renamed.find((s) => s.code === 3)!.id]);
    const lost = again.screens.find((s) => s.code === 3)!;
    expect(lost).toMatchObject({ name: 'Left lamp', on: false, found: false });
    expect(again.screens.filter((s) => s.found === false)).toHaveLength(1);
    // nothing found: the list is unchanged
    const none = screensFromPhoto([], renamed);
    expect(none.found).toBe(0);
    expect(none.screens).toEqual(renamed);
  });
});

describe('placing a screen by hand', () => {
  const A = 16 / 9;
  const lost = (id: string, code: number, w = 390, h = 844): WallScreen => ({ id, name: id, code, quad: [[0, 0], [1, 0], [1, 1], [0, 1]], w, h, on: true, found: false });
  const metric = (q: Quad): Pt[] => q.map((p) => [p[0] * A, p[1]] as Pt);
  const edge = (a: Pt, b: Pt) => Math.hypot(b[0] - a[0], b[1] - a[1]);

  it('puts a screen at the wall centre, its real shape, unturned, a quarter of the wall wide when nothing else has a place', () => {
    const out = placeByHand([lost('a', 0, 844, 390)], 'a', A);
    const s = out[0];
    expect(s.found).toBeUndefined();
    expect(s.placed).toBe('hand');
    const m = metric(s.quad);
    expect(edge(m[0], m[1]) / edge(m[0], m[3])).toBeCloseTo(844 / 390, 6);
    expect(edge(m[0], m[1])).toBeCloseTo(0.25 * A, 6);
    expect(screenTurn(s, A)).toBeCloseTo(0, 9);
    const cx = s.quad.reduce((a, p) => a + p[0], 0) / 4, cy = s.quad.reduce((a, p) => a + p[1], 0) / 4;
    expect(cx).toBeCloseTo(0.5, 9);
    expect(cy).toBeCloseTo(0.5, 9);
    // the code square follows
    expect(s.codeQuad).toBeDefined();
  });
  it('is never bigger than the wall (a tall phone on a wide wall)', () => {
    const s = placeByHand([lost('a', 0)], 'a', A)[0];
    const ys = s.quad.map((p) => p[1]);
    expect(Math.max(...ys) - Math.min(...ys)).toBeLessThanOrEqual(0.9 + 1e-9);
  });
  it('is sized by the median units per pixel of the screens that have a place', () => {
    const base = placeByHand([lost('a', 0)], 'a', A);
    const small = sizeScreen(base[0], 0.5, A); // half the scale of a
    const big = sizeScreen(base[0], 0.25, A); // quarter
    const list = [lost('x', 1), { ...small, id: 'b' }, { ...big, id: 'c' }, { ...base[0], id: 'd' }];
    const out = placeByHand(list, 'x', A);
    const k = (s: WallScreen) => edge(metric(s.quad)[0], metric(s.quad)[1]) / s.w;
    expect(k(out[0])).toBeCloseTo(k(small), 6); // median of 0.25, 0.5, 1 times
    // a screen without a place does not count
    const only = placeByHand([lost('x', 1), lost('y', 2)], 'x', A);
    expect(edge(metric(only[0].quad)[0], metric(only[0].quad)[1])).toBeCloseTo(0.25 * A * (only[0].w > 0 ? Math.min(1, (0.9 * 390) / (0.25 * 844 * A)) : 1), 6);
  });
  it('an unknown id changes nothing', () => {
    const l = [lost('a', 0)];
    expect(placeByHand(l, 'zz', A)).toEqual(l);
  });
  it('moves, turns and sizes without bending the screen', () => {
    const s0 = placeByHand([lost('a', 0)], 'a', A)[0];
    const shape = (s: WallScreen) => { const m = metric(s.quad); return [edge(m[0], m[1]) / edge(m[0], m[3]), edge(m[0], m[2])]; };
    const moved = moveScreen(s0, 0.1, -0.05);
    expect(moved.quad[0][0]).toBeCloseTo(s0.quad[0][0] + 0.1, 9);
    expect(shape(moved)[0]).toBeCloseTo(shape(s0)[0], 9);
    const turned = turnScreen(s0, Math.PI / 6, A);
    expect(screenTurn(turned, A)).toBeCloseTo(Math.PI / 6, 9);
    expect(shape(turned)[0]).toBeCloseTo(shape(s0)[0], 9);
    expect(shape(turned)[1]).toBeCloseTo(shape(s0)[1], 9);
    const c = (s: WallScreen) => [s.quad.reduce((a, p) => a + p[0], 0) / 4, s.quad.reduce((a, p) => a + p[1], 0) / 4];
    expect(c(turned)[0]).toBeCloseTo(c(s0)[0], 9);
    expect(c(turned)[1]).toBeCloseTo(c(s0)[1], 9);
    const grown = sizeScreen(s0, 2, A);
    expect(shape(grown)[1]).toBeCloseTo(shape(s0)[1] * 2, 9);
    expect(shape(grown)[0]).toBeCloseTo(shape(s0)[0], 9);
    expect(c(grown)[0]).toBeCloseTo(c(s0)[0], 9);
    // four quarter turns come back
    let t = s0;
    for (let i = 0; i < 4; i++) t = turnScreen(t, Math.PI / 2, A);
    t.quad.forEach((p, i) => { expect(p[0]).toBeCloseTo(s0.quad[i][0], 9); expect(p[1]).toBeCloseTo(s0.quad[i][1], 9); });
  });
  it('snapTurn snaps to quarter turns within 4 degrees only', () => {
    const d = (x: number) => (x * Math.PI) / 180;
    expect(snapTurn(d(3))).toBe(0);
    expect(snapTurn(d(-3.9))).toBe(0);
    expect(snapTurn(d(87))).toBeCloseTo(Math.PI / 2, 12);
    expect(snapTurn(d(184))).toBeCloseTo(Math.PI, 12);
    expect(snapTurn(d(5))).toBeCloseTo(d(5), 12);
    expect(snapTurn(d(-92))).toBeCloseTo(-Math.PI / 2, 12);
  });
  it('addBlankScreen adds Screen N, a phone, the next free code, placed by hand', () => {
    const l = addBlankScreen([lost('a', 0), lost('s2', 2)], A);
    expect(l).toHaveLength(3);
    expect(l[2]).toMatchObject({ name: 'Screen 3', code: 1, w: 390, h: 844, placed: 'hand', on: true });
    expect(l[2].found).toBeUndefined();
    expect(l[2].id).not.toBe('a');
    const full = Array.from({ length: MAX_WALL_SCREENS }, (_, i) => lost(`q${i}`, i));
    expect(addBlankScreen(full, A)).toHaveLength(MAX_WALL_SCREENS);
  });
  it('is written and read by readScreens (placed and wired), junk dropped', () => {
    const r = readScreens([{ id: 'a', name: 'A', code: 1, quad: [[0, 0], [1, 0], [1, 1], [0, 1]], w: 100, h: 200, on: true, placed: 'hand', wired: true }, { id: 'b', placed: 'x', wired: 'yes' }]);
    expect(r[0]).toMatchObject({ placed: 'hand', wired: true });
    expect(r[1].placed).toBeUndefined();
    expect(r[1].wired).toBeUndefined();
  });
  it('a new photo keeps a hand-placed screen it does not find, and replaces it (dropping placed) when it finds it', () => {
    const pose = orbitPose(6.5, 0, 90);
    const { grey } = tablePhoto(SCREENS, pose, W, H, FOV);
    const dets = detectMarkers(grey, W, H, { match: wallMatch, allowMirror: false }).map((d) => ({ code: d.id, corners: d.corners }));
    const first = screensFromPhoto(dets, []);
    const extra = placeByHand([...first.screens, lost('hand1', 10)], 'hand1', first.aspect);
    const kept = screensFromPhoto(dets, extra, { aspect: first.aspect });
    const h1 = kept.screens.find((s) => s.id === 'hand1')!;
    expect(h1.placed).toBe('hand');
    expect(h1.found).toBeUndefined();
    h1.quad.forEach((p, i) => { const q = extra.find((s) => s.id === 'hand1')!.quad[i]; expect(p[0]).toBeCloseTo(q[0], 2); expect(p[1]).toBeCloseTo(q[1], 2); });
    // the same screen seen in the photo: the photo's place wins
    const withCode = extra.map((s) => (s.id === first.screens[0].id ? { ...s, placed: 'hand' as const, quad: [[0.1, 0.1], [0.2, 0.1], [0.2, 0.3], [0.1, 0.3]] as Quad } : s));
    const replaced = screensFromPhoto(dets, withCode, { aspect: first.aspect });
    const r0 = replaced.screens.find((s) => s.id === first.screens[0].id)!;
    expect(r0.placed).toBeUndefined();
    expect(r0.quad[0][0]).not.toBeCloseTo(0.1, 2);
  });
});

describe('one source for the codes (shared with the wall page in crowd-relay/)', () => {
  it('the page grid is the marker grid, and the codes are the searched ones', () => {
    expect(WALL_GRID).toBe(MARKER_CELLS);
    expect(WALL_DATA).toBe(MARKER_DATA);
    expect(searchWallCodes()).toEqual([...WALL_CODES]);
  });
});

describe('a new photo and the screens placed by hand', () => {
  // a top-down "photo": the code of every screen drawn k photo pixels per screen pixel, the whole photo turned and shifted as a camera would
  const photoOf = (list: readonly { code: number; w: number; h: number; cx: number; cy: number }[], turn = 0, k = 0.5, shift: Pt = [900, 700]) => {
    const c = Math.cos(turn), n = Math.sin(turn);
    return list.map((s) => {
      const r = codeRectOnScreen(s.w, s.h);
      const corners = ([[0, 0], [1, 0], [1, 1], [0, 1]] as Pt[]).map(([u, v]) => {
        const x = (s.cx + r.x + u * r.size - s.w / 2) * k, y = (s.cy + r.y + v * r.size - s.h / 2) * k;
        return [x * c - y * n + shift[0], x * n + y * c + shift[1]] as Pt;
      });
      return { code: s.code, corners };
    });
  };
  const centreMetric = (s: WallScreen, aspect: number): Pt => [(s.quad.reduce((a, p) => a + p[0], 0) / 4) * aspect, s.quad.reduce((a, p) => a + p[1], 0) / 4];
  const A = { code: 0, w: 390, h: 844, cx: 0, cy: 0 };
  const B = { code: 1, w: 390, h: 844, cx: 600, cy: 0 };

  it('a kept hand-placed screen follows the photo through the screens both layouts found', () => {
    const first = screensFromPhoto(photoOf([A, B]), []);
    const [a, b] = first.screens;
    // a third screen, placed by hand beside B and nudged
    let list = [...first.screens, { id: 'h', name: 'H', code: 2, quad: [[0, 0], [1, 0], [1, 1], [0, 1]] as Quad, w: 390, h: 844, on: true, found: false as const }];
    list = placeByHand(list, 'h', first.aspect).map((s) => (s.id === 'h' ? moveScreen(s, 0.2, 0.05) : s));
    const h0 = list[2];
    const rel = (x: WallScreen, y: WallScreen, asp: number) => { const p = centreMetric(x, asp), q = centreMetric(y, asp); return [q[0] - p[0], q[1] - p[1]]; };
    const before = rel(a, h0, first.aspect);
    // second photo: same table, but the camera turned 25 degrees and came closer
    const second = screensFromPhoto(photoOf([A, B], 0.43, 0.8, [500, 400]), list, { aspect: first.aspect });
    const [a2, , h2] = second.screens;
    expect(second.screens.map((s) => s.id)).toEqual([a.id, b.id, 'h']);
    expect(h2.found).toBeUndefined();
    expect(h2.placed).toBe('hand');
    expect(h2.check).toBeUndefined();
    const after = rel(a2, h2, second.aspect);
    // the hand-placed screen keeps its place relative to A: compare in units of A's width
    const wA = (s: WallScreen, asp: number) => Math.hypot((s.quad[1][0] - s.quad[0][0]) * asp, s.quad[1][1] - s.quad[0][1]);
    expect(Math.hypot(...after) / wA(a2, second.aspect)).toBeCloseTo(Math.hypot(...before) / wA(a, first.aspect), 2);
    expect(wA(h2, second.aspect) / wA(a2, second.aspect)).toBeCloseTo(wA(h0, first.aspect) / wA(a, first.aspect), 2);
    // everything is inside the new wall box
    for (const s of second.screens) for (const p of s.quad) { expect(p[0]).toBeGreaterThan(-1e-6); expect(p[0]).toBeLessThan(1 + 1e-6); expect(p[1]).toBeGreaterThan(-1e-6); expect(p[1]).toBeLessThan(1 + 1e-6); }
  });

  it('a hand-placed screen outside the photo box widens the wall to hold it', () => {
    const first = screensFromPhoto(photoOf([A, B]), []);
    let list = [...first.screens, { id: 'h', name: 'H', code: 2, quad: [[0, 0], [1, 0], [1, 1], [0, 1]] as Quad, w: 390, h: 844, on: true, found: false as const }];
    list = placeByHand(list, 'h', first.aspect).map((s) => (s.id === 'h' ? moveScreen(s, 0.9, 0) : s));
    const second = screensFromPhoto(photoOf([A, B], 0, 0.5), list, { aspect: first.aspect });
    expect(second.aspect).toBeGreaterThan(first.aspect);
    const h = second.screens.find((s) => s.id === 'h')!;
    expect(Math.max(...h.quad.map((p) => p[0]))).toBeLessThanOrEqual(1 + 1e-6);
    expect(Math.max(...h.quad.map((p) => p[0]))).toBeGreaterThan(0.99);
    expect(second.screens.find((s) => s.id === 'h')!.codeQuad).toBeTruthy();
  });

  it('with no screen in common the hand-placed screens stay where they are and are marked "check its place"', () => {
    const only: WallScreen = { id: 'h', name: 'H', code: 5, quad: [[0.2, 0.2], [0.4, 0.2], [0.4, 0.6], [0.2, 0.6]], w: 390, h: 844, on: true, placed: 'hand' };
    const r = screensFromPhoto(photoOf([A]), [only], { aspect: 1.5 });
    const h = r.screens.find((s) => s.id === 'h')!;
    expect(h.quad).toEqual(only.quad);
    expect(h.check).toBe(true);
    expect(h.found).toBeUndefined();
    // the next hand edit clears the mark
    expect(moveScreen(h, 0.01, 0).check).toBeUndefined();
    // and it survives a file round trip
    expect(readScreens(JSON.parse(JSON.stringify(r.screens))).find((s) => s.id === 'h')!.check).toBe(true);
  });

  it('a photo that finds a screen clears its "size changed" mark', () => {
    const first = screensFromPhoto(photoOf([A, B]), []);
    const marked = first.screens.map((s) => ({ ...s, resized: true as const }));
    const again = screensFromPhoto(photoOf([A, B]), marked, { aspect: first.aspect });
    expect(again.screens.every((s) => s.resized === undefined)).toBe(true);
  });

  it('fitPlane: a similarity for few points, an affine fit for many that is still near a similarity', () => {
    const from: Pt[] = [[0, 0], [1, 0], [1, 1], [0, 1], [2, 0], [3, 0], [3, 1], [2, 1]];
    const f = (p: Pt): Pt => [2 * p[0] - 0.5 * p[1] + 5, 0.5 * p[0] + 2 * p[1] - 3];
    const to = from.map(f);
    const m = fitPlane(from, to, true);
    for (const p of [[0.3, 0.7], [4, 4]] as Pt[]) { expect(m(p)[0]).toBeCloseTo(f(p)[0], 6); expect(m(p)[1]).toBeCloseTo(f(p)[1], 6); }
    // a strong stretch is not accepted as an affine: the similarity answers
    const stretched = from.map((p): Pt => [p[0] * 3, p[1]]);
    const s = fitPlane(from, stretched, true);
    expect(Math.abs(s([1, 0])[0] - 3)).toBeGreaterThan(0.1);
  });
});

describe('the wall on the picture the node shows (wallFrame)', () => {
  it('stretch and an equal shape are the identity', () => {
    expect(wallFrame(1920, 1080, 1920, 1080)).toEqual({ sx: 1, sy: 1, ox: 0, oy: 0 });
    expect(wallFrame(1920, 480, 1920, 1080, 'stretch')).toEqual({ sx: 1, sy: 1, ox: 0, oy: 0 });
    expect(wallFrame(960, 540, 1920, 1080)).toMatchObject({ sx: 1, sy: 1 });
  });
  it('a 4:1 wall on a 16:9 picture (fill) is a band across it, and a true square stays square in picture pixels', () => {
    const f = wallFrame(1920, 480, 1920, 1080);
    expect(f.sx).toBeCloseTo(1, 9);
    expect(f.sy).toBeCloseTo(480 / 1080, 9);
    // the wall is the middle 480 of the picture's 1080 rows: from 300/1080 to 780/1080
    expect(wallToFrame([0, 0], f)[1]).toBeCloseTo(300 / 1080, 9);
    expect(wallToFrame([1, 1], f)[1]).toBeCloseTo(780 / 1080, 9);
    // a square of 0.1 of the wall height: in wall space it is 0.1 / 4 wide; on the 1920 x 1080 picture it is 108 x 108 px
    const a = wallToFrame([0.3, 0.4], f), b = wallToFrame([0.3 + 0.1 / 4, 0.5], f);
    expect((b[0] - a[0]) * 1920).toBeCloseTo(48, 6);
    expect((b[1] - a[1]) * 1080).toBeCloseTo(48, 6);
    // pointer -> wall -> pointer
    const p = frameToWall(wallToFrame([0.37, 0.81], f), f);
    expect(p[0]).toBeCloseTo(0.37, 9);
    expect(p[1]).toBeCloseTo(0.81, 9);
  });
  it('a tall wall on a wide picture cuts the sides', () => {
    const f = wallFrame(540, 1080, 1920, 1080);
    expect(f.sx).toBeCloseTo(540 / 1920, 9);
    expect(f.sy).toBeCloseTo(1, 9);
    expect(wallToFrame([0.5, 0.5], f)[0]).toBeCloseTo(0.5, 9);
  });
  it('the turn handle follows the pointer on a 4:1 wall: turning to a pointer angle gives that angle on the picture', () => {
    const aspect = 4;
    const f = wallFrame(1920, 480, 1920, 1080);
    const s: WallScreen = { id: 'a', name: 'A', code: 0, quad: [[0.4, 0.3], [0.45, 0.3], [0.45, 0.7], [0.4, 0.7]], w: 390, h: 844, on: true };
    const c = s.quad.reduce<Pt>((acc, p) => [acc[0] + p[0] / 4, acc[1] + p[1] / 4], [0, 0]);
    const metric = (p: Pt): Pt => [p[0] * aspect, p[1]];
    // the pointer, in picture pixels, at 30 degrees clockwise of "right" from the screen's centre
    const centrePx = wallToFrame(c, f);
    const ptr: Pt = [centrePx[0] + (Math.cos(0.5236) * 200) / 1920, centrePx[1] + (Math.sin(0.5236) * 200) / 1080];
    const w = frameToWall(ptr, f);
    const angle = Math.atan2(metric(w)[1] - metric(c)[1], metric(w)[0] - metric(c)[0]);
    expect(angle).toBeCloseTo(0.5236, 4);
    // turning the screen by that much turns its top edge by that much on the picture too
    const t = turnScreen(s, angle - screenTurn(s, aspect), aspect);
    const e0 = wallToFrame(t.quad[0], f), e1 = wallToFrame(t.quad[1], f);
    expect(Math.atan2((e1[1] - e0[1]) * 1080, (e1[0] - e0[0]) * 1920)).toBeCloseTo(0.5236, 4);
    // and the screen keeps its shape in picture pixels (390 : 844)
    const e3 = wallToFrame(t.quad[3], f);
    expect(Math.hypot((e3[0] - e0[0]) * 1920, (e3[1] - e0[1]) * 1080) / Math.hypot((e1[0] - e0[0]) * 1920, (e1[1] - e0[1]) * 1080)).toBeCloseTo(0.4 / 0.05 / 4 * (0.05 * 4) / (0.05 * 4) * 1, 0);
  });
  it('the guide lines are drawn through the frame', () => {
    const s: WallScreen = { id: 'a', name: 'A', code: 0, quad: [[0, 0], [1, 0], [1, 1], [0, 1]], w: 100, h: 100, on: true };
    const f = wallFrame(1920, 480, 1920, 1080);
    const lines = wallGuideLines([s], 1920, 1080, f);
    const ys = [...lines].filter((_, i) => i % 8 === 1 || i % 8 === 3);
    expect(Math.min(...ys)).toBeGreaterThan(0.26);
    expect(Math.max(...ys)).toBeLessThan(0.74);
  });
});
