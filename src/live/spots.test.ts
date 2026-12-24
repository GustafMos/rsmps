import { describe, expect, it } from 'vitest';
import { coverPoint, hitSpot, inQuad, isTap } from './spots';

const box = (item: number, x: number, y: number, w: number, h: number) => ({ item, quad: [x, y, x + w, y, x + w, y + h, x, y + h] });

describe('clickable things in the picture', () => {
  it('hits a turned quad and misses beside it', () => {
    const diamond = [0.5, 0.2, 0.8, 0.5, 0.5, 0.8, 0.2, 0.5];
    expect(inQuad(diamond, 0.5, 0.5)).toBe(true);
    expect(inQuad(diamond, 0.25, 0.25)).toBe(false);
  });
  it('the later spot lies on top', () => {
    const spots = [box(0, 0, 0, 0.6, 0.6), box(1, 0.4, 0.4, 0.6, 0.6)];
    expect(hitSpot(spots, 0.5, 0.5)).toBe(1);
    expect(hitSpot(spots, 0.1, 0.1)).toBe(0);
    expect(hitSpot(spots, 0.9, 0.1)).toBe(-1);
    expect(hitSpot(undefined, 0.5, 0.5)).toBe(-1);
  });
  it('maps a window point through cover', () => {
    const at = coverPoint(0, 50, { left: 0, top: 0, width: 100, height: 100 }, 200, 100);
    expect(at.x).toBeCloseTo(0.25);
    expect(at.y).toBeCloseTo(0.5);
  });
  it('tells a tap from a drag and a hold', () => {
    expect(isTap(2, 100)).toBe(true);
    expect(isTap(30, 100)).toBe(false);
    expect(isTap(2, 800)).toBe(false);
  });
});
