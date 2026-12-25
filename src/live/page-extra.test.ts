import { describe, expect, it } from 'vitest';
import { farFrom, lineStill, mailto, nearest, sectionPosition, signAt, swipeStep } from './page-extra';

describe('reading line over the pictures', () => {
  it('names the picture the line stands on, none above the list', () => {
    expect(lineStill(500, 600, 300, 3)).toBe(-1);
    expect(lineStill(600, 600, 300, 3)).toBe(0);
    expect(lineStill(750, 600, 300, 3)).toBe(1);
    expect(lineStill(5000, 600, 300, 3)).toBe(2);
  });
  it('takes only a clear sideways swipe', () => {
    expect(swipeStep(-60, 10)).toBe(1);
    expect(swipeStep(60, 10)).toBe(-1);
    expect(swipeStep(60, 80)).toBe(0);
    expect(swipeStep(20, 0)).toBe(0);
  });
});

describe('the caption that names what is ahead', () => {
  const win = { width: 1000, height: 800 };
  const boxes = (sizes: number[]) => (i: number) => (sizes[i] ? { left: 100, top: 100, width: sizes[i], height: 100 } : null);
  it('takes the largest in sight and holds it until another is clearly larger', () => {
    expect(nearest(3, boxes([0, 0, 0]), win, -1)).toBe(-1);
    expect(nearest(3, boxes([50, 200, 0]), win, -1)).toBe(1);
    expect(nearest(3, boxes([210, 200, 0]), win, 1)).toBe(1);
    expect(nearest(3, boxes([300, 200, 0]), win, 1)).toBe(0);
    expect(nearest(2, (i) => (i ? null : { left: 2000, top: 0, width: 10, height: 10 }), win, -1)).toBe(-1);
  });
});

describe('the road sign, the way round and the mail', () => {
  it('grows like a thing 7.6% of a section ahead, rises and is gone', () => {
    expect(signAt(0)).toEqual({ scale: 1, up: 0, opacity: 1, gone: false });
    expect(signAt(0.038)).toMatchObject({ scale: 2, up: 0.2, gone: false });
    expect(signAt(-0.2)).toMatchObject({ opacity: 0, gone: true });
  });
  it('goes the short way round to a section', () => {
    expect(sectionPosition(0.5, 10, 0, 0.5)).toBe(0.5);
    expect(sectionPosition(0.5, 10, 9, 0.5)).toBe(-0.5);
    expect(sectionPosition(21.5, 10, 3, 0.5)).toBe(23.5);
  });
  it('calls only a jump of more than a section far', () => {
    expect(farFrom(0.5, 10, 1)).toBe(false);
    expect(farFrom(0.5, 10, 9)).toBe(false);
    expect(farFrom(0.5, 10, 5)).toBe(true);
  });
  it('writes a mail address with its words encoded', () => {
    expect(mailto('a@b.c', 'Jo', 'Hi & bye')).toBe('mailto:a@b.c?subject=From%20Jo&body=Hi%20%26%20bye%0A%0AJo');
    expect(mailto('a@b.c', '', '')).toBe('mailto:a@b.c?subject=Hello&body=');
    // a tapped answer is the subject; a first field that asks something else than the name is not the sender
    expect(mailto('a@b.c', 'in May', 'Hi', 'A film', 'When?')).toBe('mailto:a@b.c?subject=A%20film&body=Hi%0A%0AWhen%3F%20in%20May');
    expect(mailto('a@b.c', 'in May', '', '', 'When?')).toContain('subject=Hello&');
  });
});
