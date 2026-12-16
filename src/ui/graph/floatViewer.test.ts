import { describe, expect, it } from 'vitest';
import { DEFAULT_FLOAT_VIEWER, floatViewerFromDrag, floatViewerSize, largestFreeRect, sanitizeFloatViewer } from './floatViewer';

describe('floating viewer card', () => {
  it('repairs a stored pref', () => {
    expect(sanitizeFloatViewer(undefined)).toEqual(DEFAULT_FLOAT_VIEWER);
    expect(sanitizeFloatViewer({ w: 'x', h: 5 })).toEqual(DEFAULT_FLOAT_VIEWER);
    expect(sanitizeFloatViewer({ w: 0.3, h: 0.7 })).toEqual({ w: 0.3, h: 0.7 });
  });
  it('sizes the card between 240x200 and the column', () => {
    expect(floatViewerSize({ w: 0.1, h: 0.1 }, { w: 1000, h: 800 })).toEqual({ w: 240, h: 200 });
    expect(floatViewerSize({ w: 0.5, h: 0.5 }, { w: 1000, h: 800 })).toEqual({ w: 500, h: 400 });
    expect(floatViewerSize({ w: 1, h: 1 }, { w: 1000, h: 800 })).toEqual({ w: 1000, h: 800 });
    expect(floatViewerSize({ w: 0.1, h: 0.1 }, { w: 200, h: 150 })).toEqual({ w: 200, h: 150 });
  });
  it('turns a corner drag into fractions inside the limits', () => {
    expect(floatViewerFromDrag(500, 400, { w: 1000, h: 800 })).toEqual({ w: 0.5, h: 0.5 });
    expect(floatViewerFromDrag(10, 10, { w: 1000, h: 800 })).toEqual({ w: 0.24, h: 0.25 });
    expect(floatViewerFromDrag(5000, 5000, { w: 1000, h: 800 })).toEqual({ w: 1, h: 1 });
  });
  it('picks the larger free strip beside or below the card', () => {
    const g = { w: 1000, h: 800 };
    expect(largestFreeRect(g, null)).toEqual({ x: 0, y: 0, w: 1000, h: 800 });
    // wide, short card: more room below
    expect(largestFreeRect(g, { x: 0, y: 0, w: 900, h: 300 })).toEqual({ x: 0, y: 300, w: 1000, h: 500 });
    // narrow, tall card: more room to the right
    expect(largestFreeRect(g, { x: 0, y: 0, w: 300, h: 700 })).toEqual({ x: 300, y: 0, w: 700, h: 800 });
    // a card covering everything: fall back to the whole graph
    expect(largestFreeRect(g, { x: 0, y: 0, w: 1000, h: 800 })).toEqual({ x: 0, y: 0, w: 1000, h: 800 });
  });
});
