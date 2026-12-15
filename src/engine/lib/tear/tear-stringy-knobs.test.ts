/**
 * Tear Apart Stringy: the settings do what their hints say, and the pacing holds when they change. Seeds 1-8, at least 6 of 8 for the
 * variants. See tear-stringy-stats.test.ts for the defaults.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { builtInSheet } from './sheet';
import { FibreSolver } from './solver';
import { loadNode, runStringy, stringyFailures, type SettingsOf, type StringyTrace } from './tear-stats-helpers';

let settingsOf: SettingsOf;
beforeAll(async () => { settingsOf = (await loadNode()).settingsOf; });

const seeds = [1, 2, 3, 4, 5, 6, 7, 8];
const median = (v: number[]) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)];
const run = (o: Omit<Parameters<typeof runStringy>[1], "seed">) => seeds.map((seed) => runStringy(settingsOf, { ...o, seed }));
const defaults: StringyTrace[] = [];
const base = () => (defaults.length ? defaults : (defaults.push(...run({})), defaults));

describe('Tear Apart Stringy: the settings', () => {
  for (const detail of [60, 100]) {
    it(`Detail ${detail} lets go within 0.4 s of the default (at least 6 of 8)`, () => {
      const b = base();
      const ts = run({ detail });
      const ok = ts.filter((t, i) => t.letGo > 0 && Math.abs(t.letGo - b[i].letGo) <= 0.4).length;
      expect(ok, ts.map((t, i) => `#${t.seed}: ${t.letGo.toFixed(2)} vs ${b[i].letGo.toFixed(2)}`).join(' | ')).toBeGreaterThanOrEqual(6);
    }, 90000);
  }

  it('Pull speed 1.2 keeps the stages, the let-go and the cascade, in 0.7/1.2 of the time (at least 6 of 8)', () => {
    const ts = run({ over: { pullSpeed: 1.2 }, scale: 0.7 / 1.2 });
    const f = (t: StringyTrace) => stringyFailures(t).filter((m) => /share|before 0.8|let go|cliff|before the cliff/.test(m));
    expect(ts.filter((t) => f(t).length === 0).length, ts.map((t) => `#${t.seed}: ${f(t).join(', ') || 'ok'}`).join(' | ')).toBeGreaterThanOrEqual(6);
  }, 60000);

  it('Toughness 1.4 lets go later than 0.7 (medians)', () => {
    const lo = run({ tough: 0.7 }), hi = run({ tough: 1.4 });
    const a = median(lo.map((t) => t.letGo)), b = median(hi.map((t) => t.letGo));
    expect(b, `0.7: ${a.toFixed(2)} s, 1.4: ${b.toFixed(2)} s`).toBeGreaterThan(a);
  }, 90000);

  it('Stretchiness 10 gives longer strands than 4 (medians)', () => {
    const lo = run({ over: { stretchiness: 4 } }), hi = run({ over: { stretchiness: 10 } });
    const a = median(lo.map((t) => t.longest)), b = median(hi.map((t) => t.longest));
    expect(b, `4: ${a.toFixed(2)}x, 10: ${b.toFixed(2)}x`).toBeGreaterThan(a);
  }, 90000);

  it('Strands 1 makes more strands than Strands 0 (every seed)', () => {
    const n = (strands: number, seed: number) => {
      const s = settingsOf({ material: 'stringy', how: 'pulled', seed, strands }, 30);
      return new FibreSolver(builtInSheet('stringy', 80, [0, 0, 0], seed), s, null).strandCount;
    };
    const rows = seeds.map((sd) => [n(0, sd), n(1, sd)]);
    expect(rows.every(([a, b]) => b > a), rows.map((r) => r.join('<')).join(' ')).toBe(true);
  }, 60000);
});
