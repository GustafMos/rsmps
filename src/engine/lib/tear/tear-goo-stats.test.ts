/**
 * Tear Apart, Goo: statistics, not one lucky seed. The neck is built into the lump (a weak band that the seed noise cannot beat, firm
 * slime next to each grip, flow that runs away as the slime thins), so every way of tearing must split in two big parts, after a visible
 * stretch, inside a 4 second project, for most seeds. "Split" = two parts of at least 30 percent of the particles each. The settings
 * sweeps are in tear-goo-knobs.test.ts.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { gooSweep, loadNode, type SettingsOf } from './tear-stats-helpers';

let settingsOf: SettingsOf;
let autoDetail: number;
beforeAll(async () => { const m = await loadNode(); settingsOf = m.settingsOf; autoDetail = m.AUTO_DETAIL.goo; });

describe('Tear Apart Goo: a neck by construction', () => {
  for (const how of ['pulled', 'rip', 'hang'] as const) {
    it(`${how}, as a new project shows it: seeds 1-8 split in two big parts by 3.7 s, at least 7 of 8, and none before a second of stretching`, () => {
      const r = gooSweep(settingsOf, autoDetail, how, { need: 7 });
      expect(r.good, r.seen.join(' ')).toBeGreaterThanOrEqual(7);
      expect(r.early, r.seen.join(' ')).toBe(0);
    });
  }

  it('the default seed (1) splits by 3.5 s when Pulled and Ripped', () => {
    for (const how of ['pulled', 'rip'] as const) {
      const r = gooSweep(settingsOf, autoDetail, how, { seeds: 1, by: 105 });
      expect(r.good, `${how} ${r.seen.join(' ')}`).toBe(1);
    }
  });
});
