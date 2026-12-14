/** Tear Apart, Paper: the tear line holds when Detail and the settings change (at least 6 of 8 seeds each). See tear-paper-stats.test.ts. */
import { beforeAll, describe, expect, it } from 'vitest';
import { loadNode, sweep, type SettingsOf, type Try } from './tear-stats-helpers';

let settingsOf: SettingsOf;
beforeAll(async () => { settingsOf = (await loadNode()).settingsOf; });

describe('Tear Apart Paper: the settings do not break the rip', () => {
  it('Detail 60 and 100 tear alike (Ripped from the top and Pulled apart)', () => {
    for (const detail of [60, 100]) for (const how of ['rip', 'pulled'] as const) {
      const r = sweep(settingsOf, { how, detail });
      expect(r.good, `${how} detail ${detail}: ${r.seen.join(' ')}`).toBeGreaterThanOrEqual(6);
    }
  }, 60_000);

  it('Toughness x0.7 and x1.4, Raggedness 0.9 and Pull speed 1.2, in both ways', () => {
    const knobs: [string, Partial<Try>][] = [['tough x0.7', { tough: 0.7 }], ['tough x1.4', { tough: 1.4 }], ['raggedness 0.9', { over: { raggedness: 0.9 } }], ['pull speed 1.2', { over: { pullSpeed: 1.2 } }]];
    for (const [name, k] of knobs) for (const how of ['rip', 'pulled'] as const) {
      const r = sweep(settingsOf, { how, detail: 48, ...k });
      expect(r.good, `${how} ${name}: ${r.seen.join(' ')}`).toBeGreaterThanOrEqual(6);
    }
  }, 60_000);

  it('a slow pull (0.4) tears too, judged at a proportionally later frame (0.7 / 0.4 as long)', () => {
    for (const how of ['rip', 'pulled'] as const) {
      const r = sweep(settingsOf, { how, detail: 48, over: { pullSpeed: 0.4 }, frames: Math.round(120 * (0.7 / 0.4)) });
      expect(r.good, `${how}: ${r.seen.join(' ')}`).toBeGreaterThanOrEqual(6);
    }
  }, 60_000);
});
