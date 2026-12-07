import { describe, expect, it } from 'vitest';
import { boxOf, capsOf, cornersOf, deltaToImage, isDriven, movePatch, pivotPatch, sizePatch, toImage, toScreen, turnCw, turnDegrees, turnPatch, type Dims } from './box2d';

const D: Dims = { w: 1920, h: 1080 };
// the viewer shows the 1920 x 1080 picture at 50 %, panned to (100, 40)
const RECT = { left: 100, top: 40, width: 960, height: 540 };
const near = (a: number, b: number, d = 3) => expect(a).toBeCloseTo(b, d);

describe('screen <-> image', () => {
  it('follows viewer zoom and pan', () => {
    expect(toImage({ x: 100, y: 40 }, RECT, D)).toEqual({ x: 0, y: 0 });
    expect(toImage({ x: 580, y: 310 }, RECT, D)).toEqual({ x: 960, y: 540 });
    expect(toScreen({ x: 960, y: 540 }, RECT, D)).toEqual({ x: 580, y: 310 });
    expect(deltaToImage(48, 27, RECT, D)).toEqual({ x: 96, y: 54 });
  });
});

describe('move', () => {
  it('a drag of 96 screen px at 50 % zoom moves a Transform by 0.1 of the picture width', () => {
    const d = deltaToImage(96, 0, RECT, D);
    expect(movePatch('transform', { translate: [0.1, 0] }, d, D)).toEqual({ translate: [0.2, 0] });
  });
  it('Shape and Text move their Position', () => {
    expect(movePatch('shape', { x: 0.5, y: 0.5 }, { x: 192, y: -108 }, D)).toEqual({ x: 0.6, y: 0.4 });
    expect(movePatch('text', { x: 0.5, y: 0.5 }, { x: -192, y: 0 }, D)).toEqual({ x: 0.4, y: 0.5 });
  });
  it('stays inside the setting range', () => {
    expect(movePatch('shape', { x: 0.5, y: 0.5 }, { x: 99999, y: 0 }, D, { x: { min: -0.5, max: 1.5 } }).x).toBe(1.5);
  });
});

describe('turn', () => {
  it('measures clockwise degrees about the pivot', () => {
    const pv = { x: 100, y: 100 };
    near(turnDegrees(pv, { x: 200, y: 100 }, { x: 100, y: 200 }), 90); // right -> down is clockwise on screen
    near(turnDegrees(pv, { x: 200, y: 100 }, { x: 100, y: 0 }), -90);
    near(turnDegrees(pv, { x: 100, y: 200 }, { x: 100, y: 0 }), 180);
  });
  it('Transform adds, Shape subtracts (it turns the other way), Text cannot turn', () => {
    expect(turnPatch('transform', { rotate: 10 }, 30)).toEqual({ rotate: 40 });
    expect(turnPatch('shape', { rotation: 10 }, 30)).toEqual({ rotation: -20 });
    expect(turnPatch('text', {}, 30)).toEqual({});
    expect(capsOf('text').turn).toEqual([]);
  });
  it('turning does not move the pivot (Transform)', () => {
    const a = boxOf('transform', { translate: [0.1, 0], pivot: [0.2, 0.3], rotate: 0 }, D);
    const b = boxOf('transform', { translate: [0.1, 0], pivot: [0.2, 0.3], rotate: 77 }, D);
    expect(b.pivot).toEqual(a.pivot);
    // and the picture's middle stays the same distance from it
    near(Math.hypot(a.centre.x - a.pivot!.x, a.centre.y - a.pivot!.y), Math.hypot(b.centre.x - b.pivot!.x, b.centre.y - b.pivot!.y));
  });
});

describe('box', () => {
  it('an untouched Transform wraps the whole picture', () => {
    const b = boxOf('transform', {}, D);
    expect(b.centre).toEqual({ x: 960, y: 540 });
    expect([b.hw, b.hh, b.ang]).toEqual([960, 540, 0]);
    expect(b.pivot).toEqual({ x: 960, y: 540 });
  });
  it('Shape width is a share of the shorter side', () => {
    const b = boxOf('shape', { x: 0.5, y: 0.5, width: 0.5, height: 0.25, rotation: 0 }, D);
    expect([b.hw, b.hh]).toEqual([270, 135]);
    expect(b.pivot).toBeNull();
    expect(capsOf('shape').pivot).toEqual([]);
  });
  it('Shape turns anticlockwise for a positive Rotation, and the Transform clockwise', () => {
    near(boxOf('shape', { rotation: 90 }, D).ang, -Math.PI / 2);
    near(boxOf('transform', { rotate: 90 }, D).ang, Math.PI / 2);
  });
  it('Text hangs on its anchor by its alignment', () => {
    const left = boxOf('text', { x: 0.5, y: 0.5, align: 'left' }, D, { x: 400, y: 100 });
    expect(left.centre.x).toBe(960 + 200);
    expect(boxOf('text', { x: 0.5, y: 0.5, align: 'center' }, D, { x: 400, y: 100 }).centre.x).toBe(960);
  });
  it('corners of a turned box', () => {
    const c = cornersOf({ centre: { x: 0, y: 0 }, hw: 10, hh: 5, ang: Math.PI / 2, pivot: null });
    near(c[1].x, 5); // top-right (10,-5) turned a quarter clockwise
    near(c[1].y, 10);
  });
});

describe('size', () => {
  it('Transform: dragging the bottom-right corner to twice the distance doubles Scale (proportional)', () => {
    const start = { scale: 1 };
    const box = boxOf('transform', start, D);
    const corner = cornersOf(box)[2];
    const m = { x: 960 + (corner.x - 960) * 2, y: 540 + (corner.y - 540) * 2 };
    expect(sizePatch('transform', start, box, 2, m, true, D)).toEqual({ scale: 2 });
  });
  it('Transform: works when the picture is turned', () => {
    const start = { scale: 1.5, rotate: 40 };
    const box = boxOf('transform', start, D);
    const c = cornersOf(box)[1];
    const m = { x: 960 + (c.x - 960) * 0.5, y: 540 + (c.y - 540) * 0.5 };
    const p = sizePatch('transform', start, box, 1, m, true, D) as { scale: number };
    near(p.scale, 0.75);
  });
  it('Transform: free corner stretches width and height on their own', () => {
    const start = {};
    const box = boxOf('transform', start, D);
    const p = sizePatch('transform', start, box, 2, { x: 960 + 960 * 2, y: 540 + 540 * 0.5 }, false, D) as { stretch: number[] };
    expect(p.stretch).toEqual([2, 0.5]);
  });
  it('Transform: sizes about the pivot, which does not move', () => {
    const start = { pivot: [0, 0], scale: 1 };
    const box = boxOf('transform', start, D);
    expect(box.pivot).toEqual({ x: 0, y: 0 });
    const p = sizePatch('transform', start, box, 2, { x: 1920 * 3, y: 1080 * 3 }, true, D);
    expect(p).toEqual({ scale: 3 });
  });
  it('Shape: free corners set width and height; Shift (keep shape) scales both', () => {
    const start = { kind: 'rectangle', width: 0.5, height: 0.25, rotation: 0 };
    const box = boxOf('shape', start, D);
    const free = sizePatch('shape', start, box, 2, { x: 960 + 540, y: 540 + 270 }, false, D);
    expect(free).toEqual({ width: 1, height: 0.5 });
    const keep = sizePatch('shape', start, box, 2, { x: 960 + 540, y: 540 + 135 * 2 }, true, D) as { width: number; height: number };
    near(keep.width / keep.height, 2);
  });
  it('Shape: turned shapes are measured in their own frame', () => {
    const start = { kind: 'rectangle', width: 0.5, height: 0.5, rotation: 90 };
    const box = boxOf('shape', start, D);
    // 90 deg anticlockwise: the shape's own "right" now points up the screen
    const p = sizePatch('shape', start, box, 1, { x: 960 + 270, y: 540 - 540 }, false, D) as { width: number; height: number };
    near(p.width, 1);
    near(p.height, 0.5);
  });
  it('Text: font size follows the distance from its anchor', () => {
    const start = { x: 0.5, y: 0.5, align: 'center', fontSize: 100, text: 'Hi' };
    const box = boxOf('text', start, D, { x: 200, y: 120 });
    const c = cornersOf(box)[2];
    const m = { x: 960 + (c.x - 960) * 1.5, y: 540 + (c.y - 540) * 1.5 };
    expect(sizePatch('text', start, box, 2, m, true, D)).toEqual({ fontSize: 150 });
  });
});

describe('pivot (Transform)', () => {
  const screenOf = (p: Record<string, unknown>, q: { x: number; y: number }) => {
    // where picture point q ends up, the way the Transform node draws it
    const pv = (p.pivot as number[]) ?? [0.5, 0.5];
    const tr = (p.translate as number[]) ?? [0, 0];
    const sc = (p.scale as number) ?? 1;
    const P = { x: pv[0] * D.w, y: pv[1] * D.h };
    const o = turnCw({ x: (q.x - P.x) * sc, y: (q.y - P.y) * sc }, (((p.rotate as number) ?? 0) * Math.PI) / 180);
    return { x: P.x + tr[0] * D.w + o.x, y: P.y + tr[1] * D.h + o.y };
  };
  it('moves the pivot to the pointer and the picture does not jump', () => {
    const start = { scale: 1.5, rotate: 30, translate: [0.05, -0.02] };
    const mouse = { x: 1500, y: 300 };
    const next = { ...start, ...pivotPatch(start, mouse, D) };
    for (const q of [{ x: 0, y: 0 }, { x: 1920, y: 1080 }, { x: 400, y: 900 }]) {
      const a = screenOf(start, q);
      const b = screenOf(next, q);
      near(a.x, b.x, 0);
      near(a.y, b.y, 0);
    }
    // the pivot is now under the pointer
    const nb = boxOf('transform', next, D);
    near(nb.pivot!.x, 1500, 0);
    near(nb.pivot!.y, 300, 0);
  });
});

describe('wires', () => {
  it('a handle is greyed when any of its settings is driven', () => {
    const driven = new Set(['rotate']);
    expect(isDriven(capsOf('transform').turn, driven)).toBe(true);
    expect(isDriven(capsOf('transform').move, driven)).toBe(false);
    expect(isDriven(capsOf('transform').pivot, new Set(['translate']))).toBe(true);
  });
});
