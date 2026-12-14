/** Tear Apart, Goo: the neck holds when Detail and the settings change, all three ways, one test each. See tear-goo-stats.test.ts. Variants run 6 seeds (at least 5), Detail 100 runs 4 seeds (at least 3); the neck must hold within 5 s (the slower Goo pacing, see GOO_TIME_SCALE, puts the slowest variants past the 4 s of a new project); each stops early once the verdict is certain. */
import { beforeAll, describe, expect, it } from 'vitest';
import { gooSweep, loadNode, type SettingsOf } from './tear-stats-helpers';

let settingsOf: SettingsOf;
let autoDetail: number;
beforeAll(async () => { const m = await loadNode(); settingsOf = m.settingsOf; autoDetail = m.AUTO_DETAIL.goo; });

const ways = ['pulled', 'rip', 'hang'] as const;

describe('Tear Apart Goo: the settings do not break the neck', () => {
  for (const how of ways) {
    it(`Detail 100 splits just the same (${how}, 3 of 4 seeds)`, () => {
      const r = gooSweep(settingsOf, autoDetail, how, { detail: 100, by: 125, seeds: 4, need: 3 });
      expect(r.good, `${how}: ${r.seen.join(' ')}`).toBeGreaterThanOrEqual(3);
    });
  }

  // on a light lump of detail 48
  const knobs: [string, { tough?: number; over?: Record<string, unknown> }][] = [['Toughness x0.7', { tough: 0.7 }], ['Toughness x1.4', { tough: 1.4 }], ['Pull speed 1.2', { over: { pullSpeed: 1.2 } }]];
  for (const [name, k] of knobs) for (const how of ways) {
    it(`${name} splits too (${how})`, () => {
      const r = gooSweep(settingsOf, autoDetail, how, { detail: 48, by: 125, seeds: 6, need: 5, ...k });
      expect(r.good, `${how} ${name}: ${r.seen.join(' ')}`).toBeGreaterThanOrEqual(5);
    });
  }
});
