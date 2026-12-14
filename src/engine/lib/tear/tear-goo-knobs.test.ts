/** Tear Apart, Goo: the neck holds when Detail and the settings change (at least 6 of 8 seeds each, all three ways). See tear-goo-stats.test.ts. */
import { beforeAll, describe, expect, it } from 'vitest';
import { gooSweep, loadNode, type SettingsOf } from './tear-stats-helpers';

let settingsOf: SettingsOf;
let autoDetail: number;
beforeAll(async () => { const m = await loadNode(); settingsOf = m.settingsOf; autoDetail = m.AUTO_DETAIL.goo; });

describe('Tear Apart Goo: the settings do not break the neck', () => {
  it('Detail 100 splits just the same', () => {
    for (const how of ['pulled', 'rip', 'hang'] as const) {
      const r = gooSweep(settingsOf, autoDetail, how, { detail: 100 });
      expect(r.good, `${how}: ${r.seen.join(' ')}`).toBeGreaterThanOrEqual(6);
    }
  }, 60_000);

  it('Detail 40 (a light lump), Toughness x0.7 and x1.4 and Pull speed 1.2 split too', () => {
    const knobs: [string, { detail?: number; tough?: number; over?: Record<string, unknown> }][] = [['detail 40', { detail: 40 }], ['tough x0.7', { tough: 0.7 }], ['tough x1.4', { tough: 1.4 }], ['pull speed 1.2', { over: { pullSpeed: 1.2 } }]];
    for (const [name, k] of knobs) for (const how of ['pulled', 'rip', 'hang'] as const) {
      const r = gooSweep(settingsOf, autoDetail, how, { detail: 48, by: 125, ...k });
      expect(r.good, `${how} ${name}: ${r.seen.join(' ')}`).toBeGreaterThanOrEqual(6);
    }
  }, 60_000);
});
