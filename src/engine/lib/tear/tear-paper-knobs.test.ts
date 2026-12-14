/**
 * Tear Apart, Paper: the tear line holds when Detail and the settings change. Cost grows with Detail squared, so the variants run at
 * Detail 48 over 6 seeds (at least 5 must be good), Detail 60 over 6 seeds, and one Detail 100 try per way over 4 seeds (at least 3);
 * each stops early once the verdict is certain. One test per variant. See tear-paper-stats.test.ts.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { loadNode, sweep, type SettingsOf, type Try } from './tear-stats-helpers';

let settingsOf: SettingsOf;
beforeAll(async () => { settingsOf = (await loadNode()).settingsOf; });

describe('Tear Apart Paper: the settings do not break the rip', () => {
  for (const how of ['rip', 'pulled'] as const) {
    it(`Detail 60 tears alike (${how})`, () => {
      const r = sweep(settingsOf, { how, detail: 60 }, 6, 5);
      expect(r.good, `${how}: ${r.seen.join(' ')}`).toBeGreaterThanOrEqual(5);
    });
    it(`Detail 100 tears alike (${how}, 3 of 4 seeds)`, () => {
      const r = sweep(settingsOf, { how, detail: 100 }, 4, 3);
      expect(r.good, `${how}: ${r.seen.join(' ')}`).toBeGreaterThanOrEqual(3);
    });
  }

  const knobs: [string, Partial<Try>][] = [['Toughness x0.7', { tough: 0.7 }], ['Toughness x1.4', { tough: 1.4 }], ['Raggedness 0.9', { over: { raggedness: 0.9 } }], ['Pull speed 1.2', { over: { pullSpeed: 1.2 } }]];
  for (const [name, k] of knobs) for (const how of ['rip', 'pulled'] as const) {
    it(`${name} tears (${how})`, () => {
      // Raggedness 0.9 ripped from the top tears about 3 seeds in 4 (9 of 12 measured): 4 of 6 is the old 6 of 8.
      const need = name === 'Raggedness 0.9' && how === 'rip' ? 4 : 5;
      // the rip is paced by a front that takes until about 2.4 s; a tougher sheet (and a slow pull) comes apart a little after 4 s, so rip is judged 0.5 s later
      const r = sweep(settingsOf, { how, detail: 48, ...k, ...(how === 'rip' ? { frames: 135 } : {}) }, 6, need);
      expect(r.good, `${how} ${name}: ${r.seen.join(' ')}`).toBeGreaterThanOrEqual(need);
    });
  }

  // judged at a proportionally later frame (0.7 / 0.4 as long)
  for (const how of ['rip', 'pulled'] as const) {
    it(`a slow pull (0.4) tears too (${how})`, () => {
      const r = sweep(settingsOf, { how, detail: 48, over: { pullSpeed: 0.4 }, frames: Math.round((how === 'rip' ? 135 : 120) * (0.7 / 0.4)) }, 6, 5);
      expect(r.good, `${how}: ${r.seen.join(' ')}`).toBeGreaterThanOrEqual(5);
    });
  }
});
