/**
 * Tear Apart, Paper: statistics, not one lucky seed. The tear line is built into the sheet (see builtInTearLine), so a rip must come out
 * right for most seeds, not only for the starting ones. A try is "good" when the two largest pieces are at least 85 percent of the
 * sheet and the smaller of them is big enough (30 percent for Ripped from the top, 15 for Pulled apart). The settings sweeps are in
 * tear-paper-knobs.test.ts (a separate file so the two run side by side).
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { sheetFromPoints } from './sheet';
import { PaperSolver } from './solver';
import { makePoints } from '../points';
import { loadNode, pieces, sweep, type SettingsOf } from './tear-stats-helpers';

let settingsOf: SettingsOf;
beforeAll(async () => { settingsOf = (await loadNode()).settingsOf; });

describe('Tear Apart Paper: the tear line makes a reliable rip', () => {
  it('Ripped from the top, as a new project shows it: seeds 1-8 give two big pieces in 4 seconds, at least 7 of 8', () => {
    const r = sweep(settingsOf, { how: 'rip' }, 8, 7);
    expect(r.good, r.seen.join(' ')).toBeGreaterThanOrEqual(7);
  });

  it('Pulled apart, as a new project shows it: seeds 1-8 give two big pieces in 4 seconds, at least 7 of 8', () => {
    const r = sweep(settingsOf, { how: 'pulled' }, 8, 7);
    expect(r.good, r.seen.join(' ')).toBeGreaterThanOrEqual(7);
  });
});

/** A wired model: a picture-like disc, or a bumpy flat ground (turned to face the camera by sheetFromPoints). */
function model(kind: 'disc' | 'ground') {
  const P: number[] = [], tris: number[] = [];
  if (kind === 'ground') {
    for (let r = 0; r < 20; r++) for (let c = 0; c < 20; c++) P.push(c * 0.2, 0.1 * Math.sin(c + r), r * 0.2);
    for (let r = 0; r < 19; r++) for (let c = 0; c < 19; c++) { const a = r * 20 + c; tris.push(a, a + 20, a + 1, a + 1, a + 20, a + 21); }
  } else {
    const N = 24;
    const idx = new Map<number, number>();
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
      const x = (c / (N - 1)) * 2 - 1, y = (r / (N - 1)) * 2 - 1;
      if (x * x + y * y <= 1) { idx.set(r * N + c, P.length / 3); P.push(x * 2, y * 1.5, 0); }
    }
    for (let r = 0; r < N - 1; r++) for (let c = 0; c < N - 1; c++) {
      const a = idx.get(r * N + c), b = idx.get(r * N + c + 1), d = idx.get((r + 1) * N + c), e = idx.get((r + 1) * N + c + 1);
      if (a !== undefined && b !== undefined && d !== undefined && e !== undefined) tris.push(a, d, b, b, d, e);
    }
  }
  return makePoints(new Float32Array(P), {}, { tris: Uint32Array.from(tris) });
}

describe('Tear Apart Paper: wired models tear along the line laid out in their own flat frame', () => {
  it('a round picture-like model, Ripped from the top and Pulled apart: two largest pieces >= 85%, no piece held by a hand under 20%, at least 7 of 8 seeds', () => {
    for (const how of ['rip', 'pulled'] as const) {
      let good = 0;
      const seen: string[] = [];
      for (let seed = 1; seed <= 8; seed++) {
        if (good >= 7 || good + (8 - seed + 1) < 7) break;
        const s = settingsOf({ material: 'paper', how, seed }, 30);
        const sv = new PaperSolver(sheetFromPoints(model('disc'), 64, [1, 1, 1, 1], 'paper', seed), s, null);
        sv.advance(120 * s.substeps);
        const { sizes, held } = pieces(sv);
        seen.push(`${sizes.slice(0, 3).map(Math.round).join('/')}(hands ${held.map(Math.round).join(',')})`);
        if (sizes[0] + (sizes[1] ?? 0) >= 85 && held.every((h) => h >= 20)) good++;
      }
      expect(good, `${how}: ${seen.join(' ')}`).toBeGreaterThanOrEqual(7);
    }
  });

  it('a bumpy ground model (few big triangles, turned to face the camera), Pulled apart: two big pieces on at least 7 of 8 seeds', () => {
    let good = 0;
    const seen: string[] = [];
    for (let seed = 1; seed <= 8; seed++) {
      if (good >= 7 || good + (8 - seed + 1) < 7) break;
      const s = settingsOf({ material: 'paper', how: 'pulled', seed }, 30);
      const sheet = sheetFromPoints(model('ground'), 64, [1, 1, 1, 1], 'paper', seed);
      expect(sheet.frame).toBeTruthy();
      const sv = new PaperSolver(sheet, s, null);
      sv.advance(120 * s.substeps);
      const { sizes, held } = pieces(sv);
      seen.push(sizes.slice(0, 3).map(Math.round).join('/'));
      if (sizes[0] + (sizes[1] ?? 0) >= 85 && held.every((h) => h >= 20)) good++;
    }
    expect(good, seen.join(' ')).toBeGreaterThanOrEqual(7);
  });
});
