import { describe, expect, it } from 'vitest';
import { MARGIN, WireRouter, segHitsRect, squarePath, type Pt, type Rect, type Route } from './wireRoute';
import { wirePath } from '../lib/layout';
import { distToPolyline } from '../lib/geometry';

const W = 216;
const R = (x: number, y: number, h = 80): Rect => ({ x, y, w: W, h });
const outOf = (r: Rect, dy = 15): Pt => ({ x: r.x + r.w, y: r.y + dy });
const inOf = (r: Rect, dy = 15): Pt => ({ x: r.x, y: r.y + dy });
const grow = (r: Rect, m: number): Rect => ({ x: r.x - m, y: r.y - m, w: r.w + 2 * m, h: r.h + 2 * m });

function setup(rects: Record<string, Rect>) {
  const router = new WireRouter();
  router.setNodes(new Map(Object.entries(rects)));
  return router;
}

/** Nodes the route passes through: other nodes grown by `clear`, the endpoints' own bodies as they are. */
function violations(route: Route, rects: Record<string, Rect>, from: string, to: string, clear = 5): string[] {
  const bad: string[] = [];
  for (let i = 1; i < route.pts.length; i++) {
    for (const [id, r] of Object.entries(rects)) {
      const g = id === from || id === to ? grow(r, -1) : grow(r, clear);
      if (segHitsRect(route.pts[i - 1], route.pts[i], g)) bad.push(id);
    }
  }
  return bad;
}

describe('wire routing', () => {
  it('is the old curve when nothing is in the way', () => {
    const rects = { a: R(0, 0), b: R(400, 120), c: R(400, 600) };
    const router = setup(rects);
    const a = outOf(rects.a);
    const b = inOf(rects.b);
    const r = router.route('e1', a, b, 'a', 'b');
    expect(r.kind).toBe('plain');
    expect(r.d).toBe(wirePath(a, b));
  });

  it('goes around a node sitting on the line', () => {
    const rects = { a: R(0, 0), b: R(800, 0), x: R(380, -10, 100) };
    const r = setup(rects).route('e1', outOf(rects.a), inOf(rects.b), 'a', 'b');
    expect(r.kind).toBe('routed');
    expect(violations(r, rects, 'a', 'b')).toEqual([]);
    expect(r.d).not.toContain('NaN');
  });

  it('loops a backward wire around both of its nodes', () => {
    const rects = { a: R(400, 0), b: R(0, 20) };
    const r = setup(rects).route('e1', outOf(rects.a), inOf(rects.b), 'a', 'b');
    expect(r.kind).toBe('routed');
    expect(violations(r, rects, 'a', 'b')).toEqual([]);
  });

  it('handles a stacked column with a wire passing it', () => {
    const rects: Record<string, Rect> = { src: R(-500, 200), dst: R(500, 200) };
    for (let i = 0; i < 5; i++) rects[`c${i}`] = R(0, i * 110);
    const r = setup(rects).route('e1', outOf(rects.src, 20), inOf(rects.dst, 20), 'src', 'dst');
    expect(r.kind).toBe('routed');
    expect(violations(r, rects, 'src', 'dst')).toEqual([]);
  });

  it('handles a stack: output above an input in the same column', () => {
    const rects = { a: R(0, 0), b: R(0, 200) };
    const r = setup(rects).route('e1', outOf(rects.a), inOf(rects.b), 'a', 'b');
    expect(r.kind).toBe('routed');
    expect(violations(r, rects, 'a', 'b')).toEqual([]);
  });

  it('survives sockets that nearly touch', () => {
    const rects = { a: R(0, 0), b: R(230, 5) };
    const r = setup(rects).route('e1', outOf(rects.a), inOf(rects.b), 'a', 'b');
    expect(r.d).not.toContain('NaN');
    expect(r.pts.every((p) => isFinite(p.x) && isFinite(p.y))).toBe(true);
  });

  it('hit testing uses the routed path', () => {
    const rects = { a: R(0, 0), b: R(800, 0), x: R(380, -10, 100) };
    const a = outOf(rects.a);
    const b = inOf(rects.b);
    const r = setup(rects).route('e1', a, b, 'a', 'b');
    // the middle of the old curve (under the node) is no longer on the wire; a point of the new path is
    const plainMid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    expect(distToPolyline(plainMid, r.pts)).toBeGreaterThan(20);
    const onPath = r.pts[Math.floor(r.pts.length / 2)];
    expect(distToPolyline(onPath, r.pts)).toBeLessThan(0.01);
  });

  it('keeps its side while an obstacle moves slowly (no flicker)', () => {
    const base = { a: R(0, 0), b: R(900, 0) };
    const a = outOf(base.a, 30);
    const b = inOf(base.b, 30);
    const sweep = (from: number, to: number) => {
      const router = new WireRouter();
      const sides: number[] = [];
      const step = from < to ? 1 : -1;
      for (let y = from; y !== to + step; y += step) {
        router.setNodes(new Map(Object.entries({ ...base, x: R(400, y, 60) })));
        const r = router.route('e1', a, b, 'a', 'b');
        sides.push(r.pts[Math.floor(r.pts.length / 2)].y < 30 ? -1 : 1);
      }
      let flips = 0;
      for (let i = 1; i < sides.length; i++) if (sides[i] !== sides[i - 1]) flips++;
      return flips;
    };
    expect(sweep(-60, 60)).toBeLessThanOrEqual(2);
    expect(sweep(60, -60)).toBeLessThanOrEqual(2);
  });

  it('only re-routes wires near a moved node', () => {
    const rects = { a: R(0, 0), b: R(800, 0), c: R(0, 1500), d: R(800, 1500) };
    const router = setup(rects);
    router.route('ab', outOf(rects.a), inOf(rects.b), 'a', 'b');
    router.route('cd', outOf(rects.c), inOf(rects.d), 'c', 'd');
    router.clearDirty();
    router.setRect('a', R(0, 20));
    expect(router.touched('cd')).toBe(false);
    expect(router.touched('ab')).toBe(true);
  });

  for (const [label, gap, maxRate] of [
    ['roomy (40 px between nodes)', 40, 0.02],
    ['crowded (10 px between nodes)', 10, 0.08],
  ] as const) {
  it(`random layouts, ${label}: no NaN, nothing crossed, rare fallbacks, bounded length`, () => {
    let seed = 12345;
    const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
    let total = 0;
    let routed = 0;
    let fallback = 0;
    const problems: string[] = [];
    const overlaps = (a: Rect, b: Rect) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
    for (let layout = 0; layout < 300; layout++) {
      const rects: Record<string, Rect> = {};
      const n = 6 + Math.floor(rnd() * 24);
      let tries = 0;
      while (Object.keys(rects).length < n && tries++ < 500) {
        const r = R(Math.round(rnd() * 2400), Math.round(rnd() * 1400), 50 + Math.round(rnd() * 200));
        if (Object.values(rects).some((o) => overlaps(grow(o, gap), r))) continue;
        rects[`n${Object.keys(rects).length}`] = r;
      }
      const ids = Object.keys(rects);
      const router = setup(rects);
      for (let k = 0; k < ids.length; k++) {
        const from = ids[Math.floor(rnd() * ids.length)];
        const to = ids[Math.floor(rnd() * ids.length)];
        if (from === to) continue;
        const a = outOf(rects[from], 15 + rnd() * 40);
        const b = inOf(rects[to], 15 + rnd() * 40);
        const r = router.route(`e${layout}_${k}`, a, b, from, to);
        total++;
        if (!r.d || r.d.includes('NaN') || r.pts.some((p) => !isFinite(p.x) || !isFinite(p.y))) problems.push(`NaN in layout ${layout}`);
        if (r.kind === 'fallback') {
          fallback++;
          expect(r.d).toBe(wirePath(a, b));
          continue;
        }
        if (r.kind === 'routed') {
          routed++;
          const bad = violations(r, rects, from, to, 0);
          if (bad.length) problems.push(`layout ${layout} ${from}->${to} crosses ${bad.join(',')}`);
          let len = 0;
          for (let i = 1; i < r.pts.length; i++) len += Math.hypot(r.pts[i].x - r.pts[i - 1].x, r.pts[i].y - r.pts[i - 1].y);
          if (len > 3 * Math.hypot(b.x - a.x, b.y - a.y) + 700 + 60) problems.push(`layout ${layout} too long ${Math.round(len)}`);
        } else {
          const bad = violations(r, rects, from, to, MARGIN - 1);
          if (bad.length) problems.push(`layout ${layout} plain crosses ${bad.join(',')}`);
        }
      }
    }
    console.log(`random layouts ${label}: ${total} wires, ${routed} routed, ${fallback} fallback (${((100 * fallback) / total).toFixed(2)}%)`);
    expect(problems.slice(0, 5)).toEqual([]);
    expect(fallback / total).toBeLessThan(maxRate);
  });
  }

  const bench = (label: string, layout: 'dense' | 'typical') => {
    let seed = 99;
    const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
    const rects: Record<string, Rect> = {};
    const COLS = 15;
    for (let i = 0; i < 150; i++) rects[`n${i}`] = R((i % COLS) * 330, Math.floor(i / COLS) * (layout === 'dense' ? 260 : 330) + Math.round(rnd() * 40), 90 + Math.round(rnd() * (layout === 'dense' ? 120 : 60)));
    const ids = Object.keys(rects);
    const edges = Array.from({ length: 250 }, (_, i) => {
      const fi = Math.floor(rnd() * 150);
      let ti: number;
      if (layout === 'dense') ti = Math.max(0, Math.min(149, fi + Math.floor(rnd() * 40 - 10)));
      else ti = Math.max(0, Math.min(149, fi + 1 + Math.floor(rnd() * 2) + COLS * (Math.floor(rnd() * 3) - 1)));
      if (ti === fi) ti = (fi + 1) % 150;
      return { id: `e${i}`, from: ids[fi], to: ids[ti], ay: 15 + rnd() * 30, by: 15 + rnd() * 30 };
    });
    const router = new WireRouter();
    router.setNodes(new Map(Object.entries(rects)));
    const run = (only?: (id: string, moved: boolean) => boolean) => {
      let n = 0;
      for (const e of edges) {
        const moved = e.from === 'n52' || e.to === 'n52';
        if (only && !only(e.id, moved)) continue;
        n++;
        router.route(e.id, outOf(rects[e.from], e.ay), inOf(rects[e.to], e.by), e.from, e.to);
      }
      return n;
    };
    const t0 = performance.now();
    run();
    const cold = performance.now() - t0;
    const times: number[] = [];
    let touched = 0;
    for (let f = 0; f < 60; f++) {
      const t = performance.now();
      router.clearDirty();
      rects.n52 = R((52 % COLS) * 330 + f * 6, Math.floor(52 / COLS) * 300 + f * 4, 120);
      router.setRect('n52', rects.n52);
      touched += run((id, moved) => moved || router.touched(id));
      times.push(performance.now() - t);
    }
    const avg = times.reduce((p, q) => p + q, 0) / times.length;
    console.log(`benchmark ${label}: cold route of 250 wires ${cold.toFixed(1)} ms; drag frame avg ${avg.toFixed(2)} ms, worst ${Math.max(...times).toFixed(2)} ms, ${(touched / 60).toFixed(1)} wires re-routed per frame`);
    return avg;
  };

  it('benchmark: 150 nodes, 250 wires, one dragged node (typical layout)', () => {
    expect(bench('typical', 'typical')).toBeLessThan(8);
  });
  it('benchmark: the same in a crowded layout with long wires', () => {
    expect(bench('crowded', 'dense')).toBeLessThan(60);
  });
});

describe('straight (right-angle) wires', () => {
  const squareRouter = (rects: Record<string, Rect>) => {
    const router = setup(rects);
    router.setStyle('square');
    return router;
  };
  const segs = (r: Route) => r.pts.slice(1).map((p, i) => ({ dx: p.x - r.pts[i].x, dy: p.y - r.pts[i].y }));
  const orthogonal = (r: Route) => segs(r).every((s) => s.dx === 0 || s.dy === 0);
  const leavesRightEntersRight = (r: Route, a: Pt, b: Pt) => {
    const s = segs(r);
    expect(r.pts[0]).toEqual(a);
    expect(r.pts[r.pts.length - 1]).toEqual(b);
    expect(s[0].dy).toBe(0);
    expect(s[0].dx).toBeGreaterThan(0);
    expect(s[s.length - 1].dy).toBe(0);
    expect(s[s.length - 1].dx).toBeGreaterThan(0);
  };

  it('is three lines with the turn halfway when nothing is in the way', () => {
    const rects = { a: R(0, 0), b: R(400, 120), c: R(400, 600) };
    const a = outOf(rects.a);
    const b = inOf(rects.b);
    const r = squareRouter(rects).route('e1', a, b, 'a', 'b');
    expect(r.kind).toBe('plain');
    expect(r.pts).toHaveLength(4);
    expect(orthogonal(r)).toBe(true);
    leavesRightEntersRight(r, a, b);
    expect(r.d).not.toContain('C');
    expect(r.d).not.toContain('Q');
  });

  it('is one straight line when both sockets are level', () => {
    const rects = { a: R(0, 0), b: R(400, 0) };
    const r = squareRouter(rects).route('e1', outOf(rects.a), inOf(rects.b), 'a', 'b');
    expect(r.pts).toHaveLength(2);
  });

  it('goes around a node in the way, with right angles only', () => {
    const rects = { a: R(0, 0), b: R(600, 0), x: R(300, -10, 100) };
    const a = outOf(rects.a);
    const b = inOf(rects.b);
    const r = squareRouter(rects).route('e1', a, b, 'a', 'b');
    expect(r.kind).toBe('routed');
    expect(orthogonal(r)).toBe(true);
    expect(violations(r, rects, 'a', 'b')).toEqual([]);
    leavesRightEntersRight(r, a, b);
    expect(r.pts.length).toBeLessThanOrEqual(8);
  });

  it('follows a node that moves out of the way and back in', () => {
    const rects = { a: R(0, 0), b: R(600, 0), x: R(300, 300) };
    const router = squareRouter(rects);
    const a = outOf(rects.a);
    const b = inOf(rects.b);
    expect(router.route('e1', a, b, 'a', 'b').kind).toBe('plain');
    router.setRect('x', R(300, -10, 100));
    expect(router.touched('e1')).toBe(true);
    const r = router.route('e1', a, b, 'a', 'b');
    expect(r.kind).toBe('routed');
    expect(violations(r, { ...rects, x: R(300, -10, 100) }, 'a', 'b')).toEqual([]);
  });

  it('handles a backward wire', () => {
    const rects = { a: R(400, 0), b: R(0, 20) };
    const a = outOf(rects.a);
    const b = inOf(rects.b);
    const r = squareRouter(rects).route('e1', a, b, 'a', 'b');
    expect(orthogonal(r)).toBe(true);
    expect(violations(r, rects, 'a', 'b')).toEqual([]);
    leavesRightEntersRight(r, a, b);
  });

  it('draws again when the style changes', () => {
    const rects = { a: R(0, 0), b: R(400, 120) };
    const router = setup(rects);
    const a = outOf(rects.a);
    const b = inOf(rects.b);
    expect(router.route('e1', a, b, 'a', 'b').d).toBe(wirePath(a, b));
    router.setStyle('square');
    expect(router.route('e1', a, b, 'a', 'b').d).not.toBe(wirePath(a, b));
  });

  it('squarePath is only lines', () => {
    expect(squarePath({ x: 0, y: 0 }, { x: 300, y: 100 })).toBe('M0 0L150 0L150 100L300 100');
  });
});
