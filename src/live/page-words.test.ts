import { describe, expect, it } from 'vitest';
import { stepped, titleBox, titleFade } from './page-ui';
import { itemBox } from './spots';
import { pulled } from './input';

describe('the big title on a picture', () => {
  const win = { width: 1440, height: 900 };
  it('sits on the top of the middle thing, about as wide as it', () => {
    const b = titleBox({ left: 340, top: 260, width: 760 }, win, 60);
    expect(b.bottom).toBe(260);
    expect(b.width).toBe(836);
    expect(titleBox({ left: 600, top: 300, width: 200 }, win, 60).width).toBe(778);
    expect(b.left + b.width / 2).toBeCloseTo(720, 0);
    expect(b.maxHeight).toBe(192);
  });
  it('stays in the window and under the menu', () => {
    const b = titleBox({ left: 1300, top: 20, width: 300 }, win, 60);
    expect(b.left + b.width).toBeLessThanOrEqual(1440 - 28);
    expect(b.bottom).toBeGreaterThan(60);
    expect(b.maxHeight).toBeGreaterThanOrEqual(48);
    expect(titleBox(null, { width: 390, height: 844 }, 50).width).toBe(367);
  });
  it('fades while the picture moves fast, not while it rests', () => {
    expect(titleFade(0)).toBe(1);
    expect(titleFade(-9)).toBeCloseTo(0.2, 6);
  });
});

describe('words on a picture', () => {
  it('finds the topmost spot of an item in the window, of a picture that covers it', () => {
    const spots = [{ item: 2, label: 'Two', quad: [0.25, 0.5, 0.75, 0.5, 0.75, 1, 0.25, 1] }];
    expect(itemBox(spots, 2, { left: 0, top: 0, width: 200, height: 100 }, 400, 200)).toEqual({ left: 50, top: 50, width: 100, height: 50, label: 'Two' });
    expect(itemBox(spots, 0, { left: 0, top: 0, width: 200, height: 100 }, 400, 200)).toBeNull();
  });
  it('moves the arrows of the disc menu round the list', () => {
    expect(stepped(0, 'ArrowUp', 5)).toBe(4);
    expect(stepped(4, 'ArrowDown', 5)).toBe(0);
    expect(stepped(1, 'ArrowRight', 5)).toBe(2);
  });
  it('lets a pulled picture go a little past its soft end, never past the hard one', () => {
    expect(pulled(0, 0.5)).toBe(0.5);
    expect(pulled(0.85, 0.1)).toBeCloseTo(0.88, 6);
    expect(pulled(0.99, 5)).toBe(1);
    expect(pulled(0.9, -0.5)).toBeCloseTo(0.4, 6);
  });
});
