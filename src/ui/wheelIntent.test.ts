import { describe, expect, it } from 'vitest';
import { createWheelReader, type WheelLike } from './wheelIntent';

const ev = (deltaX: number, deltaY: number, extra: Partial<WheelLike> = {}): WheelLike => ({ deltaX, deltaY, timeStamp: 1000, wheelDeltaX: -deltaX * 3, wheelDeltaY: -deltaY * 3, ...extra });

describe('wheel intent', () => {
  it('a mouse wheel notch zooms, on a Mac and elsewhere', () => {
    for (const apple of [true, false]) {
      expect(createWheelReader(apple)(ev(0, 100, { wheelDeltaY: -120 }))).toEqual({ kind: 'zoom', factor: Math.exp(-0.15) });
      expect(createWheelReader(apple)(ev(0, -4.000244, { wheelDeltaY: 120 })).kind).toBe('zoom');
      expect(createWheelReader(apple)(ev(100, 0, { wheelDeltaX: -120 })).kind).toBe('zoom'); // Shift + wheel
    }
  });
  it('two fingers on a trackpad move the view', () => {
    expect(createWheelReader(true)(ev(0, 3))).toEqual({ kind: 'pan', dx: 0, dy: -3 });
    expect(createWheelReader(false)(ev(5, 3))).toEqual({ kind: 'pan', dx: -5, dy: -3 });
  });
  it('a diagonal slide moves, whatever its legacy numbers say', () => {
    expect(createWheelReader(true)(ev(30, 20, { wheelDeltaX: -120, wheelDeltaY: -120 })).kind).toBe('pan');
  });
  it('a fine-stepping mouse wheel outside a Mac still zooms', () => {
    expect(createWheelReader(false)(ev(0, 12.5)).kind).toBe('zoom');
  });
  it('a gesture stays what it started as', () => {
    const read = createWheelReader(true);
    read(ev(0, 2));
    expect(read(ev(0, 40, { timeStamp: 1016 })).kind).toBe('pan'); // wheelDelta -120, mid swipe
    expect(read(ev(0, 40, { timeStamp: 2000 })).kind).toBe('zoom');
  });
  it('a pinch and Cmd + scroll zoom, a pinch faster', () => {
    const read = createWheelReader(true);
    expect(read(ev(0, -2, { ctrlKey: true, wheelDeltaY: 120 }))).toEqual({ kind: 'zoom', factor: Math.exp(0.02) });
    expect(read(ev(0, 3, { metaKey: true })).kind).toBe('zoom');
  });
  it('the app’s own wheel events (touch pinch) zoom', () => {
    expect(createWheelReader(true)(ev(0, -7, { isTrusted: false })).kind).toBe('zoom');
  });
});
