import { describe, expect, it } from 'vitest';
import type { PerfSnapshot } from '../../io/perf';
import { ORBIT_NAME, rollUp, rowName, speedSentence } from './speedText';

describe('speed rows', () => {
  it('rolls every hidden Orbit view camera into one row called Orbit view', () => {
    const rows = rollUp([['fire', 30], ['__wc0', 10], ['__wc1', 12], ['g/n1', 2], ['out', 5]]);
    expect(rows.map((r) => r.id)).toEqual(['fire', '__orbit', 'out', 'g']);
    expect(rows.find((r) => r.id === '__orbit')!.ms).toBe(22);
    const names = rows.map((r) => rowName(r.id, (id) => `Node ${id}`));
    expect(names).toContain(ORBIT_NAME);
    expect(names.join(' ')).not.toContain('__');
  });
  it('leaves a user node alone even when its id looks alike', () => {
    expect(rowName('wc0', (id) => `Node ${id}`)).toBe('Node wc0');
  });
});

describe('speed sentence: slow completion report', () => {
  const snap = (w: Partial<PerfSnapshot['window']>): PerfSnapshot =>
    ({ playing: true, projectFps: 30, window: { frames: 20, shownPerSecond: 9, evalAvg: 8, gpuWaitAvg: 95, readbackAvg: 0, ...w } }) as unknown as PerfSnapshot;
  it('says so in plain words when the wait is long and the work was short', () => {
    expect(speedSentence(snap({}), (id) => id)).toBe('The browser is slow to report when the graphics card is done. Chrome, Edge or the desktop app play this faster.');
  });
  it('stays quiet when the work itself was long or the run is too short', () => {
    expect(speedSentence(snap({ evalAvg: 40 }), (id) => id)).not.toContain('slow to report');
    expect(speedSentence(snap({ frames: 3 }), (id) => id)).not.toContain('slow to report');
    expect(speedSentence(snap({ gpuWaitAvg: 30 }), (id) => id)).not.toContain('slow to report');
  });
});
