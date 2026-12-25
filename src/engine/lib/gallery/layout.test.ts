import { describe, expect, it } from 'vitest';
import { corners, fit, galleryScene, offset, stillCounts, trailFrame, wallPlan, stagePanel, STAGE, type GalleryInput } from './layout';
import { looseness, solidOf, spotsOf } from './draw';

const base: GalleryInput = { layout: 'river', W: 1440, H: 900, aspects: [1.6, 1, 1.45, 1.78, 1.5, 1.33, 1.78, 1, 1.6], stills: Array(9).fill(2), position: 0, speed: 0, pointerX: 0, pointerY: 0, hover: -1, lift: 0, trail: 0, open: 0, openItem: 0, area: { x: 144, y: 90, w: 1152, h: 720 } };
const scene = (over: Partial<GalleryInput> = {}) => galleryScene({ ...base, ...over });

describe('disc gallery layout', () => {
  it('wraps without a seam: position 0 is position N', () => {
    for (const layout of ['river', 'ring'] as const) {
      const a = scene({ layout });
      const b = scene({ layout, position: 9 });
      expect(b.panels.map((p) => [p.item, Math.round(p.x), Math.round(p.y)])).toEqual(a.panels.map((p) => [p.item, Math.round(p.x), Math.round(p.y)]));
    }
    expect(offset(8, 0, 9)).toBe(-1);
    // the wall: a tile has 3 frames (itself and 2 stills), so turning 3 on is the same
    expect(scene({ layout: 'wall', position: 3 }).panels.map((p) => p.frames)).toEqual(scene({ layout: 'wall' }).panels.map((p) => p.frames));
  });

  it('at rest every panel is the sharp picture; fast it streams as discs', () => {
    const still = scene();
    expect(still.panels.every((p) => looseness(p) === 0 && solidOf(p, 1) === 1)).toBe(true);
    const fast = scene({ speed: 9 });
    expect(fast.panels.every((p) => solidOf(p, 1) < 0.05)).toBe(true);
    expect(fast.panels.every((p) => Math.abs(p.stream[1]) > 50)).toBe(true);
  });

  it('open 1 puts the chosen picture in the large place, still a picture, and the others are gone', () => {
    for (const layout of ['river', 'ring'] as const) {
      const s = scene({ layout, open: 1, openItem: 3 });
      expect(s.panels.map((p) => p.item)).toEqual([3]);
      const p = s.panels[0];
      const want = fit(base.area, base.aspects[3]);
      expect([p.x, p.y, p.w, p.h].map(Math.round)).toEqual([want.x + want.w / 2, want.y + want.h / 2, want.w, want.h].map(Math.round));
      expect(p.ry).toBeCloseTo(0);
      expect(solidOf(p, 1)).toBe(1);
    }
  });

  it('the wall gathers into one picture', () => {
    const half = scene({ layout: 'wall', open: 0.5, openItem: 2 });
    expect(half.panels).toHaveLength(9);
    expect(half.panels.every((p) => p.g === 0.5)).toBe(true);
    expect(half.gather).toEqual(fit(base.area, base.aspects[2]));
    const done = scene({ layout: 'wall', open: 1, openItem: 2 });
    expect(done.panels).toEqual([]);
    expect(done.hero).toMatchObject({ item: 2, alpha: 1 });
  });

  it('wall tiles fill the frame without overlap', () => {
    for (const [n, tall] of [[9, false], [23, false], [23, true], [5, false], [1, false]] as const) {
      const plan = wallPlan(n, tall);
      const seen = new Set<string>();
      for (const t of plan.tiles) {
        for (let y = 0; y < t.h; y++) {
          for (let x = 0; x < t.w; x++) {
            const key = `${t.col + x},${t.row + y}`;
            expect(seen.has(key)).toBe(false);
            seen.add(key);
          }
        }
        expect(t.col + t.w).toBeLessThanOrEqual(plan.cols);
      }
      expect(plan.tiles).toHaveLength(n);
      expect(seen.size / (plan.cols * plan.rows)).toBeGreaterThan(0.8);
    }
  });

  it('the hovered wall tile grows and lies on top', () => {
    const s = scene({ layout: 'wall', hover: 3, lift: 1 });
    expect(s.panels[s.panels.length - 1].item).toBe(3);
  });

  it('a written wall plan wins', () => {
    expect(wallPlan(2, false, '3 1\n0 0 2 1\n2 0 1 1').tiles).toEqual([{ col: 0, row: 0, w: 2, h: 1 }, { col: 2, row: 0, w: 1, h: 1 }]);
  });

  it('gives a clickable spot for every panel, the front one on top', () => {
    const s = scene({ layout: 'ring' });
    const spots = spotsOf(s, 1440, 900);
    expect(spots.length).toBeGreaterThan(4);
    expect(spots[spots.length - 1].item).toBe(0);
    expect(spots.every((q) => q.quad.length === 8)).toBe(true);
    expect(corners({ x: 100, y: 100, w: 20, h: 10, ry: 0 }, 1)).toEqual([90, 95, 110, 95, 110, 105, 90, 105]);
  });

  it('shares stills out and cuts through them like a trailer', () => {
    expect(stillCounts(3, 6, '', 0)).toEqual([2, 2, 2]);
    expect(stillCounts(3, 6, '3 1 2', 0)).toEqual([3, 1, 2]);
    expect([trailFrame(4, 0), trailFrame(4, 0.05), trailFrame(4, 5)]).toEqual([0, 1, 0]);
  });
});

describe('the open stage', () => {
  it('holds the chosen still in the large place, turned as asked', () => {
    const p = stagePanel(3, { x: 100, y: 50, w: 400, h: 200 }, 0.5);
    expect([p.item, p.x, p.y, p.w, p.h, p.order, p.turn]).toEqual([3, 300, 150, 400, 200, STAGE, 0.5]);
  });
});
