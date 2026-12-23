import { describe, expect, it } from 'vitest';
import { DoubleTap, edgePanVelocity, evaluationOrder, isTap, nearestIndex, phoneFrame } from './pure';

const R = { left: 0, top: 100, right: 400, bottom: 500 };

describe('edgePanVelocity', () => {
  it('is still in the middle', () => {
    expect(edgePanVelocity(200, 300, R)).toEqual({ dx: 0, dy: 0 });
  });
  it('pans the content toward the finger near an edge, faster the closer it is', () => {
    expect(edgePanVelocity(0, 300, R).dx).toBe(14); // at the left edge the content moves right
    expect(edgePanVelocity(22, 300, R).dx).toBe(7);
    expect(edgePanVelocity(400, 300, R).dx).toBe(-14);
    expect(edgePanVelocity(200, 100, R).dy).toBe(14);
    expect(edgePanVelocity(200, 500, R).dy).toBe(-14);
  });
  it('does not run away when the finger is far outside the panel', () => {
    expect(edgePanVelocity(-300, 300, R)).toEqual({ dx: 0, dy: 0 });
  });
  it('handles a corner on both axes', () => {
    expect(edgePanVelocity(0, 500, R)).toEqual({ dx: 14, dy: -14 });
  });
});

describe('DoubleTap', () => {
  it('needs two quick taps on the same thing', () => {
    const d = new DoubleTap();
    expect(d.tap(0, 10, 10, 'n1')).toBe(false);
    expect(d.tap(200, 14, 12, 'n1')).toBe(true);
    expect(d.tap(300, 14, 12, 'n1')).toBe(false); // memory cleared after a double
  });
  it('is not a double tap when slow, far apart or on another node', () => {
    const d = new DoubleTap();
    d.tap(0, 0, 0, 'a');
    expect(d.tap(600, 0, 0, 'a')).toBe(false);
    d.tap(1000, 0, 0, 'a');
    expect(d.tap(1100, 80, 0, 'a')).toBe(false);
    d.tap(2000, 0, 0, 'a');
    expect(d.tap(2100, 0, 0, 'b')).toBe(false);
  });
});

describe('isTap', () => {
  it('is short and still', () => {
    expect(isTap(120, 2)).toBe(true);
    expect(isTap(900, 2)).toBe(false);
    expect(isTap(100, 30)).toBe(false);
  });
});

describe('phoneFrame', () => {
  const panel = { width: 368, height: 210 };
  it('centres a small graph and caps the zoom at 1.2', () => {
    const v = phoneFrame({ x: 0, y: 0, w: 100, h: 50 }, panel, 0.8, null);
    expect(v.zoom).toBe(1.2);
    expect(v.x).toBeCloseTo((368 - 120) / 2);
    expect(v.y).toBeCloseTo((210 - 60) / 2);
  });
  it('starts a wide graph at the left pad at min zoom', () => {
    const b = { x: 0, y: 0, w: 1000, h: 100 };
    const v = phoneFrame(b, panel, 0.8, { x: 50, y: 50 });
    expect(v.zoom).toBe(0.8);
    expect(v.x).toBe(16 - 0 * 0.8);
  });
  it('ends a wide graph at the right pad when the focus is on the last node', () => {
    const b = { x: 0, y: 0, w: 1000, h: 100 };
    const v = phoneFrame(b, panel, 0.8, { x: 950, y: 50 });
    expect(v.zoom).toBe(0.8);
    expect(v.x + 1000 * v.zoom).toBeCloseTo(368 - 16);
  });
  it('shows two nodes whole at 0.6 only when wholeFrom is 0.5', () => {
    const b = { x: 0, y: 0, w: 500, h: 100 };
    const readable = phoneFrame(b, panel, 0.8, null);
    expect(readable.zoom).toBe(0.8);
    const whole = phoneFrame(b, panel, 0.8, null, { wholeFrom: 0.5 });
    expect(whole.zoom).toBeCloseTo((368 - 32) / 500);
    expect(whole.x).toBeCloseTo((368 - 500 * whole.zoom) / 2);
  });
});

describe('evaluationOrder', () => {
  const n = (id: string, x: number, y = 0) => ({ id, x, y });
  it('puts every node after the ones that feed it', () => {
    const nodes = [n('out', 600), n('fx', 300), n('src', 0), n('side', 100, 200)];
    const edges = [{ from: { node: 'src' }, to: { node: 'fx' } }, { from: { node: 'fx' }, to: { node: 'out' } }];
    expect(evaluationOrder(nodes, edges).map((x) => x.id)).toEqual(['src', 'side', 'fx', 'out']);
  });
  it('lists nodes in a cycle rather than dropping them', () => {
    const nodes = [n('a', 0), n('b', 100)];
    const edges = [{ from: { node: 'a' }, to: { node: 'b' } }, { from: { node: 'b' }, to: { node: 'a' } }];
    expect(evaluationOrder(nodes, edges).map((x) => x.id).sort()).toEqual(['a', 'b']);
  });
});

describe('nearestIndex', () => {
  it('picks the dot whose centre is closest to the finger', () => {
    expect(nearestIndex(10, 30, [{ x: 10, y: 0 }, { x: 10, y: 24 }, { x: 10, y: 48 }])).toBe(1);
  });
  it('is -1 with nothing to pick', () => {
    expect(nearestIndex(0, 0, [])).toBe(-1);
  });
  it('gives a tie to the first', () => {
    expect(nearestIndex(0, 0, [{ x: -5, y: 0 }, { x: 5, y: 0 }])).toBe(0);
  });
});
