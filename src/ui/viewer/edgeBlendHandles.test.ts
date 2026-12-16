import { describe, expect, it } from 'vitest';
import { hitLine, linePos, nudgedPct, pctAt, type BlendSide } from './edgeBlendHandles';

const zero: Record<BlendSide, number> = { left: 0, right: 0, top: 0, bottom: 0 };

describe('edge blend handles', () => {
  it('a line sits on the edge at 0 and at the far end at 100', () => {
    expect(linePos('left', 0)).toBe(0);
    expect(linePos('right', 0)).toBe(1);
    expect(linePos('left', 100)).toBe(1);
    expect(linePos('right', 100)).toBe(0);
    expect(linePos('top', 25)).toBe(0.25);
    expect(linePos('bottom', 25)).toBe(0.75);
    expect(linePos('left', 250)).toBe(1);
  });
  it('position and percent are each other\'s inverse, snapped to 0.5 and clamped', () => {
    for (const s of ['left', 'right', 'top', 'bottom'] as const) {
      for (const pct of [0, 0.5, 15, 49.5, 100]) expect(pctAt(s, linePos(s, pct))).toBe(pct);
      expect(pctAt(s, -3)).toBe(s === 'left' || s === 'top' ? 0 : 100);
      expect(pctAt(s, 4)).toBe(s === 'left' || s === 'top' ? 100 : 0);
    }
    expect(pctAt('left', 0.1234)).toBe(12.5);
  });
  it('arrow keys move the line the way they point, by 0.5, and stay in range', () => {
    expect(nudgedPct('right', 15, 'ArrowLeft')).toBe(15.5);
    expect(nudgedPct('right', 15, 'ArrowRight')).toBe(14.5);
    expect(nudgedPct('left', 15, 'ArrowRight')).toBe(15.5);
    expect(nudgedPct('top', 0, 'ArrowUp')).toBe(0);
    expect(nudgedPct('bottom', 100, 'ArrowUp')).toBe(100);
    expect(nudgedPct('left', 10, 'ArrowRight', true)).toBe(15);
    expect(nudgedPct('left', 10, 'ArrowUp')).toBeNull();
    expect(nudgedPct('top', 10, 'a')).toBeNull();
  });
  it('hit test finds the nearest line within the tolerance and ignores far points', () => {
    const p = { ...zero, right: 20 };
    expect(hitLine([0.8, 0.5], 400, 200, p, 20)).toBe('right');
    expect(hitLine([0.8 + 10 / 400, 0.5], 400, 200, p, 20)).toBe('right');
    expect(hitLine([0.5, 0.5], 400, 200, p, 20)).toBeNull();
    // at 0 the left line sits on the edge and can be grabbed there
    expect(hitLine([0.01, 0.5], 400, 200, zero, 20)).toBe('left');
    // a point on the picture's edge corner prefers the closer line
    expect(hitLine([0.001, 0.2], 400, 200, zero, 20)).toBe('left');
    // far above the picture: none
    expect(hitLine([0, -1], 400, 200, zero, 20)).toBeNull();
  });
});
