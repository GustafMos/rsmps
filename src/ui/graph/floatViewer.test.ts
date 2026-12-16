import { describe, expect, it } from 'vitest';
import { DEFAULT_FLOAT_VIEWER, defaultFloatViewer, fitView, storedFloatViewer, floatViewerFromDrag, floatViewerSize, largestFreeRect, sanitizeFloatViewer } from './floatViewer';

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
  it('the default card is 48% x 50%, and across the top in a narrow column', () => {
    expect(DEFAULT_FLOAT_VIEWER).toEqual({ w: 0.48, h: 0.5 });
    expect(defaultFloatViewer(1200)).toEqual({ w: 0.48, h: 0.5 });
    expect(defaultFloatViewer(500)).toEqual({ w: 1, h: 0.42 });
    expect(storedFloatViewer(undefined)).toBeUndefined();
    expect(storedFloatViewer({ w: 0.55, h: 0.56 })).toBeUndefined();
    expect(storedFloatViewer({ w: 0.3, h: 0.7 })).toEqual({ w: 0.3, h: 0.7 });
  });
  it('fit view: never below 50% because of the card; the chain start sits at the free corner instead', () => {
    const whole = { x: 0, y: 0, w: 1000, h: 800 };
    const free = { x: 500, y: 0, w: 500, h: 800 };
    // small graph: fits beside the card, centred, above 50%
    const small = fitView({ x: 0, y: 0, w: 600, h: 300 }, free, whole);
    expect(small.zoom).toBeCloseTo(0.63, 1);
    // wide graph: 50%, chain start at the strip's corner
    const wide = fitView({ x: 100, y: 50, w: 2300, h: 300 }, free, whole);
    expect(wide.zoom).toBe(0.5);
    // big graph: stays at 50% with its top-left at the strip's top-left plus padding
    const big = fitView({ x: 100, y: 50, w: 1600, h: 1000 }, free, whole);
    expect(big.zoom).toBe(0.5);
    expect(big.x).toBe(500 + 56 - 100 * 0.5);
    expect(big.y).toBe(56 - 50 * 0.5);
    // no card: the plain fit may go down to 15%
    expect(fitView({ x: 0, y: 0, w: 20000, h: 100 }, whole, whole).zoom).toBe(0.15);
  });
});
