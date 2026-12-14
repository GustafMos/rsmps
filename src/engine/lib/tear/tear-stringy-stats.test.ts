/**
 * Tear Apart Stringy: statistics, not one lucky seed. Seeds 1-8 on the built-in slab; the pacing table of the design (snapped share at 0.8 /
 * 1.6 / 2.8 / 3.7 s, the let-go, the cascade) and what the picture must show (a long stretch, a recoil, strands that are not a comb) must
 * hold for at least 7 of 8 seeds. Nothing here is pinned to a seed; the numbers come from the design (see fibre.ts). The settings sweeps are
 * in tear-stringy-knobs.test.ts.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { sheetFromPoints } from './sheet';
import { FibreSolver } from './solver';
import { makePoints } from '../points';
import { loadNode, pieces, runStringy, stringyFailures, type SettingsOf, type StringyTrace } from './tear-stats-helpers';

let settingsOf: SettingsOf;
beforeAll(async () => { settingsOf = (await loadNode()).settingsOf; });

const traces: Record<string, StringyTrace[]> = {};
const get = (how: 'pulled' | 'rip' | 'hang') => (traces[how] ??= [1, 2, 3, 4, 5, 6, 7, 8].map((seed) => runStringy(settingsOf, { how, seed })));
const count = (ts: StringyTrace[], ok: (t: StringyTrace) => boolean) => ts.filter(ok).length;
const why = (ts: StringyTrace[], bad: (t: StringyTrace) => string[]) => ts.map((t) => `#${t.seed}: ${bad(t).join(', ') || 'ok'}`).join(' | ');

describe('Tear Apart Stringy: the pacing at the defaults (Pulled apart)', () => {
  it('stages: 15-45% snapped at 1.6 s, 50-88% at 2.8 s, all by 3.7 s, nothing before 0.8 s (at least 7 of 8 seeds)', () => {
    const ts = get('pulled');
    const f = (t: StringyTrace) => stringyFailures(t).filter((m) => /share|before 0.8/.test(m));
    expect(count(ts, (t) => f(t).length === 0), why(ts, f)).toBeGreaterThanOrEqual(7);
  }, 60000);

  it('the last strand lets go between 2.9 s and 3.6 s (at least 7 of 8)', () => {
    const ts = get('pulled');
    const f = (t: StringyTrace) => stringyFailures(t).filter((m) => /let go/.test(m));
    expect(count(ts, (t) => f(t).length === 0), why(ts, f)).toBeGreaterThanOrEqual(7);
  });

  it('cascade: a final let-go of 15-50% of the snaps in the last 0.3 s, and the fifth of the snaps before it takes at least 0.4 s (at least 7 of 8)', () => {
    const ts = get('pulled');
    const f = (t: StringyTrace) => stringyFailures(t).filter((m) => /cliff|before the cliff/.test(m));
    expect(count(ts, (t) => f(t).length === 0), why(ts, f)).toBeGreaterThanOrEqual(7);
  });

  it('long stretch: the longest strand just before the let-go is at least 4 times its first taut length (at least 7 of 8)', () => {
    const ts = get('pulled');
    expect(count(ts, (t) => t.longest >= 4), ts.map((t) => t.longest.toFixed(1)).join(' ')).toBeGreaterThanOrEqual(7);
  });

  it('recoil: within 0.3 s of the let-go each torn edge moves back toward its hand by at least 2% of the width, and the stubs are at most half their length (at least 7 of 8)', () => {
    const ts = get('pulled');
    const f = (t: StringyTrace) => (t.recoilLeft >= 0.02 && t.recoilRight >= 0.02 && t.stubMax <= 0.5 ? 'ok' : `recoil ${t.recoilLeft.toFixed(3)}/${t.recoilRight.toFixed(3)} stub ${t.stubMax.toFixed(2)}`);
    expect(count(ts, (t) => f(t) === 'ok'), ts.map(f).join(' | ')).toBeGreaterThanOrEqual(7);
  });

  it('strands stay near the pull: none more than 35 degrees off it at 1.5 s, none more than 15 degrees at 2.5 s (at least 7 of 8)', () => {
    const ts = get('pulled');
    const f = (t: StringyTrace) => (t.maxLean15 <= 35 && t.maxLean25 <= 15 ? 'ok' : `lean ${t.maxLean15.toFixed(0)}/${t.maxLean25.toFixed(0)}`);
    expect(count(ts, (t) => f(t) === 'ok'), ts.map(f).join(' | ')).toBeGreaterThanOrEqual(7);
  });

  it('not a comb (at 2.0 s): uneven spacing along the line, directions spread by at least 8 degrees, the thickest strand at least 3 times the median (at least 7 of 8)', () => {
    const ts = get('pulled');
    const f = (t: StringyTrace) => (t.spacing >= 0.6 && t.angle >= 8 && t.widthRatio >= 3 ? 'ok' : `spacing ${t.spacing.toFixed(2)} angle ${t.angle.toFixed(1)} width ${t.widthRatio.toFixed(1)}`);
    expect(count(ts, (t) => f(t) === 'ok'), ts.map(f).join(' | ')).toBeGreaterThanOrEqual(7);
  });

  it('two big pieces at the end (the two largest at least 85%, the second at least 15%) on at least 7 of 8 seeds', () => {
    const ts = get('pulled');
    const f = (t: StringyTrace) => (t.pieces[0] + (t.pieces[1] ?? 0) >= 85 && (t.pieces[1] ?? 0) >= 15 ? 'ok' : t.pieces.slice(0, 3).map(Math.round).join('/'));
    expect(count(ts, (t) => f(t) === 'ok'), ts.map(f).join(' ')).toBeGreaterThanOrEqual(7);
  });
});

describe('Tear Apart Stringy: the other ways of tearing', () => {
  for (const how of ['rip', 'hang'] as const) {
    it(`${how}: the stages and the let-go hold too (at least 6 of 8 seeds), and it ends in two big pieces`, () => {
      const ts = get(how);
      const f = (t: StringyTrace) => stringyFailures(t).filter((m) => /share|before 0.8|let go/.test(m));
      expect(count(ts, (t) => f(t).length === 0), `${how} ${why(ts, f)}`).toBeGreaterThanOrEqual(6);
      const g = (t: StringyTrace) => t.pieces[0] + (t.pieces[1] ?? 0) >= 85 && (t.pieces[1] ?? 0) >= (how === 'rip' ? 30 : 10);
      expect(count(ts, g), `${how} ${ts.map((t) => t.pieces.slice(0, 3).map(Math.round).join('/')).join(' ')}`).toBeGreaterThanOrEqual(6);
    }, 60000);
  }
});

/** A wired picture-like disc (as in tear-paper-stats.test.ts). */
function disc() {
  const P: number[] = [], tris: number[] = [];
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
  return makePoints(new Float32Array(P), {}, { tris: Uint32Array.from(tris) });
}

describe('Tear Apart Stringy: a wired model', () => {
  it('a round picture-like model ends in two big pieces, none held by a hand under 20%, on at least 5 of 6 seeds', () => {
    let good = 0;
    const seen: string[] = [];
    for (let seed = 1; seed <= 6; seed++) {
      const s = settingsOf({ material: 'stringy', how: 'pulled', seed }, 30);
      const sv = new FibreSolver(sheetFromPoints(disc(), 64, [1, 1, 1, 1], 'stringy', seed), s, null);
      sv.advance(114 * s.substeps);
      const { sizes, held } = pieces(sv);
      seen.push(`${sizes.slice(0, 3).map(Math.round).join('/')}(hands ${held.map(Math.round).join(',')}) ${sv.strandCount} strands`);
      if (sizes[0] + (sizes[1] ?? 0) >= 85 && held.every((h) => h >= 20)) good++;
    }
    expect(good, seen.join(' ')).toBeGreaterThanOrEqual(5);
  }, 60000);

  it('the same frame is the same state by play, by a jump back to a kept frame and by a jump straight there', async () => {
    const { TearRun } = await import('./run');
    const { builtInSheet } = await import('./sheet');
    const s = settingsOf({ material: 'stringy', how: 'pulled', seed: 3, detail: 40 }, 30);
    const sheet = () => builtInSheet('stringy', 40, [0, 0, 0], 3);
    const play = new TearRun(sheet(), s, null);
    for (let f = 1; f <= 80; f++) play.ensure(f);
    const a = Array.from((play.solver as FibreSolver).x.slice(0, (play.solver as FibreSolver).n * 3));
    play.ensure(35);
    play.ensure(80);
    const b = Array.from((play.solver as FibreSolver).x.slice(0, (play.solver as FibreSolver).n * 3));
    const jump = new TearRun(sheet(), s, null);
    jump.ensure(80);
    const c = Array.from((jump.solver as FibreSolver).x.slice(0, (jump.solver as FibreSolver).n * 3));
    expect(b).toEqual(a);
    expect(c).toEqual(a);
    expect((jump.solver as FibreSolver).strandsLeft).toBe((play.solver as FibreSolver).strandsLeft);
  }, 60000);
});
