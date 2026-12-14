import { describe, expect, it } from 'vitest';
import { nextWindow, viewWorld, visibleNodes, wireInWindow } from './cull';

const size = { w: 1000, h: 600 };
const nodes = Array.from({ length: 600 }, (_, i) => ({ id: `n${i}`, x: (i % 30) * 300, y: Math.floor(i / 30) * 200 }));
const sizeOf = () => ({ w: 250, h: 150 });
const ids = (v: { id: string }[]) => new Set(v.map((n) => n.id));

describe('graph culling', () => {
  it('does not mount off-screen nodes, and brings them back when panned to', () => {
    const view = { x: 0, y: 0, zoom: 1 };
    const win = nextWindow(null, view, size);
    const here = visibleNodes(nodes, win, sizeOf, new Set());
    expect(here.length).toBeGreaterThan(0);
    expect(here.length).toBeLessThan(nodes.length / 4);
    expect(ids(here).has('n0')).toBe(true);
    expect(ids(here).has('n599')).toBe(false);
    // pan to the far corner (world 8700, 3800)
    const panned = { x: -8700, y: -3800, zoom: 1 };
    const win2 = nextWindow(win, panned, size);
    const there = visibleNodes(nodes, win2, sizeOf, new Set());
    expect(ids(there).has('n599')).toBe(true);
    expect(ids(there).has('n0')).toBe(false);
  });
  it('keeps the same window for a small pan (no re-render) and moves it for a big one', () => {
    const win = nextWindow(null, { x: 0, y: 0, zoom: 1 }, size);
    expect(nextWindow(win, { x: -50, y: -30, zoom: 1 }, size)).toBe(win);
    expect(nextWindow(win, { x: -1500, y: 0, zoom: 1 }, size)).not.toBe(win);
  });
  it('covers the screen after zooming out', () => {
    const win = nextWindow(null, { x: 0, y: 0, zoom: 1 }, size);
    const w2 = nextWindow(win, { x: 0, y: 0, zoom: 0.25 }, size);
    const need = viewWorld({ x: 0, y: 0, zoom: 0.25 }, size, 0);
    expect(w2.x1).toBeGreaterThanOrEqual(need.x1);
    expect(w2.y1).toBeGreaterThanOrEqual(need.y1);
  });
  it('keeps a small selection mounted and draws a wire that crosses the screen', () => {
    const win = nextWindow(null, { x: 0, y: 0, zoom: 1 }, size);
    expect(ids(visibleNodes(nodes, win, sizeOf, new Set(['n599']))).has('n599')).toBe(true);
    expect(wireInWindow(win, { x: -5000, y: 100 }, { x: 5000, y: 100 })).toBe(true);
    expect(wireInWindow(win, { x: 6000, y: 4000 }, { x: 6500, y: 4100 })).toBe(false);
  });
});
