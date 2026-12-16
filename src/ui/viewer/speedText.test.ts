import { describe, expect, it } from 'vitest';
import { ORBIT_NAME, rollUp, rowName } from './speedText';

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
