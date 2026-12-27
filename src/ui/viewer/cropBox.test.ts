import { describe, expect, it } from 'vitest';
import crop from '../../engine/nodes/transform/crop.node';
import type { Dims } from './box2d';
import { CROP_STEP, cropCaps, cropHandleAt, cropMovePatch, cropPatch, cropRectOf, cropSizeOf, isFullCrop, resetPatch } from './cropBox';

const D: Dims = { w: 1920, h: 1080 };

describe('crop frame maths', () => {
  it('uses the same step as the node settings', () => {
    expect((crop.params.position as { step?: number }).step).toBe(CROP_STEP);
    expect((crop.params.size as { step?: number }).step).toBe(CROP_STEP);
  });
  it('reads the rectangle the way the node does', () => {
    expect(cropRectOf({ mode: 'rect', position: [0.25, 0.1], size: [0.5, 0.5] }, D)).toEqual({ x0: 480, y0: 108, x1: 1440, y1: 648 });
    expect(cropRectOf({ mode: 'margins', left: 100, right: 20, top: 0, bottom: 80 }, D)).toEqual({ x0: 100, y0: 0, x1: 1900, y1: 1000 });
    expect(cropSizeOf({ mode: 'rect', position: [0, 0], size: [1, 1] }, D)).toEqual({ w: 1920, h: 1080 });
    // never smaller than one pixel
    expect(cropSizeOf({ mode: 'margins', left: 5000, right: 5000, top: 0, bottom: 0 }, D)).toEqual({ w: 1, h: 1080 });
  });
  it('knows when nothing is cut, and resets', () => {
    expect(isFullCrop({ mode: 'rect', position: [0, 0], size: [1, 1] }, D)).toBe(true);
    expect(isFullCrop({ mode: 'rect', position: [0.1, 0], size: [0.9, 1] }, D)).toBe(false);
    expect(isFullCrop({ mode: 'margins', left: 0, right: 0, top: 0, bottom: 0 }, D)).toBe(true);
    expect(resetPatch({ mode: 'rect' })).toEqual({ position: [0, 0], size: [1, 1] });
    expect(resetPatch({ mode: 'margins' })).toEqual({ left: 0, right: 0, top: 0, bottom: 0 });
  });

  describe('Rectangle mode', () => {
    const start = { mode: 'rect', position: [0.25, 0.25], size: [0.5, 0.5] };
    it('the bottom-right corner changes only Size', () => {
      expect(cropPatch(start, 'br', { x: 1536, y: 864 }, D)).toEqual({ size: [0.55, 0.55] });
    });
    it('the top-left corner changes Position and Size, and the opposite corner stays put', () => {
      const p = cropPatch(start, 'tl', { x: 192, y: 108 }, D) as { position: number[]; size: number[] };
      expect(p.position).toEqual([0.1, 0.1]);
      expect(p.position[0] + p.size[0]).toBeCloseTo(0.75, 4);
      expect(p.position[1] + p.size[1]).toBeCloseTo(0.75, 4);
    });
    it('a side changes only its direction', () => {
      expect(cropPatch(start, 'r', { x: 1920, y: 5 }, D)).toEqual({ size: [0.75, 0.5] });
      expect(cropPatch(start, 'b', { x: 5, y: 1080 }, D)).toEqual({ size: [0.5, 0.75] });
      expect(cropPatch(start, 'l', { x: 0, y: 500 }, D)).toEqual({ position: [0, 0.25], size: [0.75, 0.5] });
      expect(cropPatch(start, 't', { x: 500, y: 0 }, D)).toEqual({ position: [0.25, 0], size: [0.5, 0.75] });
    });
    it('snaps to the step and stays inside 0..1', () => {
      expect(cropPatch(start, 'r', { x: 99999, y: 0 }, D)).toEqual({ size: [0.75, 0.5] });
      expect(cropPatch(start, 'l', { x: -500, y: 0 }, D)).toEqual({ position: [0, 0.25], size: [0.75, 0.5] });
      const p = cropPatch(start, 'r', { x: 1000.7, y: 0 }, D) as { size: number[] };
      expect(Math.abs(Math.round(p.size[0] / CROP_STEP) * CROP_STEP - p.size[0])).toBeLessThan(1e-9);
    });
    it('never gets smaller than one input pixel, and the edges do not cross', () => {
      const p = cropPatch(start, 'r', { x: -300, y: 0 }, D) as { size: number[] };
      expect(p.size[0]).toBeCloseTo(1 / 1920, 4);
      expect(p.size[0] * 1920).toBeGreaterThanOrEqual(0.9);
      const q = cropPatch(start, 'l', { x: 1900, y: 0 }, D) as { position: number[]; size: number[] };
      expect(q.position[0] + q.size[0]).toBeCloseTo(0.75, 3);
      expect(q.size[0]).toBeGreaterThan(0);
    });
    it('move changes only Position and keeps the size, inside the picture', () => {
      expect(cropMovePatch(start, { x: 192, y: -54 }, D)).toEqual({ position: [0.35, 0.2] });
      expect(cropMovePatch(start, { x: 99999, y: 99999 }, D)).toEqual({ position: [0.5, 0.5] });
      expect(cropMovePatch(start, { x: -99999, y: -99999 }, D)).toEqual({ position: [0, 0] });
    });
  });

  describe('Trim edges mode', () => {
    const start = { mode: 'margins', left: 100, right: 200, top: 50, bottom: 60 };
    it('writes whole pixels, only the edges that moved', () => {
      expect(cropPatch(start, 'l', { x: 300.4, y: 0 }, D)).toEqual({ left: 300 });
      expect(cropPatch(start, 'br', { x: 1700.2, y: 1000 }, D)).toEqual({ right: 220, bottom: 80 });
      expect(cropPatch(start, 'tl', { x: 0, y: 0 }, D)).toEqual({ left: 0, top: 0 });
    });
    it('never crosses', () => {
      expect(cropPatch(start, 'l', { x: 5000, y: 0 }, D)).toEqual({ left: 1719 });
      expect(cropPatch(start, 'b', { x: 0, y: -50 }, D)).toEqual({ bottom: 1029 });
      expect(cropPatch(start, 'r', { x: -50, y: 0 }, D)).toEqual({ right: 1819 });
    });
    it('honours the setting range', () => {
      expect(cropPatch(start, 'l', { x: 1000, y: 0 }, D, { left: { min: 0, max: 400 } })).toEqual({ left: 400 });
    });
    it('move slides all four trims together', () => {
      expect(cropMovePatch(start, { x: 40, y: -20 }, D)).toEqual({ left: 140, right: 160, top: 30, bottom: 80 });
      expect(cropMovePatch(start, { x: 5000, y: 5000 }, D)).toEqual({ left: 300, right: 0, top: 110, bottom: 0 });
    });
  });

  it('names the settings each handle writes, per mode', () => {
    expect(cropCaps({ mode: 'rect' }, 'br')).toEqual(['size']);
    expect(cropCaps({ mode: 'rect' }, 'tl')).toEqual(['position', 'size']);
    expect(cropCaps({ mode: 'rect' }, 'move')).toEqual(['position']);
    expect(cropCaps({ mode: 'margins' }, 'tr')).toEqual(['right', 'top']);
    expect(cropCaps({ mode: 'margins' }, 'move')).toHaveLength(4);
  });
  it('puts handles on the frame', () => {
    const r = { x0: 100, y0: 200, x1: 500, y1: 400 };
    expect(cropHandleAt(r, 'tl')).toEqual({ x: 100, y: 200 });
    expect(cropHandleAt(r, 'r')).toEqual({ x: 500, y: 300 });
    expect(cropHandleAt(r, 'b')).toEqual({ x: 300, y: 400 });
  });
});

describe('crop with a fixed shape', () => {
  const d = { w: 1920, h: 1080 };
  const p = { mode: 'rect', shape: '9:16', position: [0, 0], size: [1, 1] };
  const apply = (patch: object) => ({ ...p, ...patch });

  it('takes the middle slice by default, with even sides', () => {
    expect(cropRectOf(p, d)).toEqual({ x0: 656, y0: 0, x1: 1264, y1: 1080 });
    expect(cropSizeOf(p, { w: 1280, h: 720 })).toEqual({ w: 406, h: 720 });
  });
  it('slides sideways and stops at the edge, keeping its size', () => {
    expect(cropRectOf(apply(cropMovePatch(p, { x: -200, y: 50 }, d)), d)).toEqual({ x0: 456, y0: 0, x1: 1064, y1: 1080 });
    expect(cropRectOf(apply(cropMovePatch(p, { x: 5000, y: 0 }, d)), d)).toEqual({ x0: 1312, y0: 0, x1: 1920, y1: 1080 });
  });
  it('keeps the shape when sized from a corner', () => {
    const r = cropRectOf(apply(cropPatch(p, 'br', { x: 950, y: 500 }, d)), d);
    expect(r.x0).toBe(656);
    expect((r.x1 - r.x0) / (r.y1 - r.y0)).toBeCloseTo(9 / 16, 2);
  });
  it('does not drift over repeated moves', () => {
    let cur: typeof p = apply(cropPatch(p, 'br', { x: 1057, y: 713 }, d));
    const size = cropSizeOf(cur, d);
    for (let i = 0; i < 20; i++) cur = { ...cur, ...cropMovePatch(cur, { x: i % 2 ? 7 : -3, y: 1 }, d) };
    expect(cropSizeOf(cur, d)).toEqual(size);
  });
});
