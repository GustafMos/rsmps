import { describe, expect, it } from 'vitest';
import { parseTimecode, realRate } from './timecode';

describe('timecode', () => {
  it('knows the real rates', () => {
    expect(realRate(29.97)).toBe(30000 / 1001);
    expect(realRate(23.976)).toBe(24000 / 1001);
    expect(realRate(25)).toBe(25);
  });
  it('counts plain frames', () => {
    expect(parseTimecode('00:01:02:12', 24)).toBe(62.5);
    expect(parseTimecode('01:00:00:00', 29.97)).toBeCloseTo(3603.6, 6);
  });
  it('drops frames at 29.97', () => {
    expect(parseTimecode('01:00:00;00', 29.97)).toBeCloseTo(3600 - 0.0036, 4);
    // 00:00:59;29 is followed by 00:01:00;02
    const f = 1001 / 30000;
    expect(parseTimecode('00:01:00;02', 29.97)! - parseTimecode('00:00:59;29', 29.97)!).toBeCloseTo(f, 9);
    expect(parseTimecode('00:10:00;00', 29.97)! - parseTimecode('00:09:59;29', 29.97)!).toBeCloseTo(f, 9);
    expect(parseTimecode('00:01:00.02', 29.97)).toBe(parseTimecode('00:01:00:02', 29.97, true));
    expect(parseTimecode('00:01:00;04', 59.94)).toBeCloseTo((3600 * 1001) / 60000, 9);
  });
  it('ignores drop frame at other rates and refuses rubbish', () => {
    expect(parseTimecode('00:01:00;00', 25)).toBe(60);
    expect(parseTimecode('soon', 25)).toBeNull();
  });
});
