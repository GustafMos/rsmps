import { describe, expect, it } from 'vitest';
import { primitiveMesh } from './primitive-mesh';
import { applyStroke, prepareMesh, rayHit, Sculptor, sculptModel, spaceOf, strokeCopies, StrokeRun, validStrokes, worldBox, type Brush, type Stroke, type V3 } from './sculpt';

const sphere = prepareMesh(primitiveMesh('sphere')!, 1);
const IDENT = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const sp = spaceOf(worldBox([{ bounds: sphere.bounds, matrix: IDENT }]));

/** Radius of the sphere (a point on its +z side) */
const top = (): number[] => {
  let best = 0;
  for (let i = 0; i < sphere.positions.length; i += 3) if (sphere.positions[i + 2] > sphere.positions[best + 2]) best = i;
  return [sphere.positions[best], sphere.positions[best + 1], sphere.positions[best + 2]];
};
const stroke = (b: Brush, p: number[], o: Partial<Stroke> = {}): Stroke => ({ b, r: 0.3, s: 0.8, m: 'off', f: 'soft', i: 0, p, v: [0, 0, -1], ...o });
const radial = (sc: Sculptor, v: number) => Math.hypot(sc.pos[v * 3], sc.pos[v * 3 + 1], sc.pos[v * 3 + 2]);
/** welded point nearest to a spot */
const nearest = (sc: Sculptor, p: number[]) => {
  let b = 0, bd = Infinity;
  for (let i = 0; i < sc.count; i++) { const d = Math.hypot(sc.pos[i * 3] - p[0], sc.pos[i * 3 + 1] - p[1], sc.pos[i * 3 + 2] - p[2]); if (d < bd) { bd = d; b = i; } }
  return b;
};

describe('sculpt brushes', () => {
  const p = top();
  const run = (b: Brush, o: Partial<Stroke> = {}, pts = [...p, ...p, ...p]) => {
    const sc = new Sculptor(sphere);
    const v = nearest(sc, p);
    const before = radial(sc, v);
    applyStroke(sc, stroke(b, pts, o), sp, null);
    return { sc, v, before, after: radial(sc, v) };
  };
  it('draw raises, dig lowers, inverted draw lowers', () => {
    expect(run('draw').after).toBeGreaterThan(run('draw').before + 1e-3);
    expect(run('dig').after).toBeLessThan(run('dig').before - 1e-3);
    expect(run('draw', { i: 1 }).after).toBeLessThan(run('draw').before - 1e-3);
  });
  it('inflate and clay raise', () => {
    expect(run('inflate').after).toBeGreaterThan(run('inflate').before + 1e-3);
    expect(run('clay').after).toBeGreaterThan(run('clay').before + 1e-3);
  });
  it('strength 0 changes nothing, for every brush', () => {
    for (const b of ['draw', 'clay', 'inflate', 'grab', 'smooth', 'flatten', 'pinch', 'dig'] as Brush[]) {
      const sc = new Sculptor(sphere);
      const before = sc.pos.slice();
      applyStroke(sc, stroke(b, [...p, p[0] + 0.05, p[1], p[2]], { s: 0 }), sp, null);
      expect(Array.from(sc.pos)).toEqual(Array.from(before));
    }
  });
  it('grab pulls points with the pointer', () => {
    const sc = new Sculptor(sphere);
    const v = nearest(sc, p);
    const x0 = sc.pos[v * 3];
    applyStroke(sc, stroke('grab', [...p, p[0] + 0.2, p[1], p[2]]), sp, null);
    expect(sc.pos[v * 3] - x0).toBeCloseTo(0.2, 3);
  });
  it('smooth reduces a bump', () => {
    const sc = new Sculptor(sphere);
    const v = nearest(sc, p);
    applyStroke(sc, stroke('draw', [...p, ...p, ...p, ...p], { s: 1 }), sp, null);
    const bumped = radial(sc, v);
    applyStroke(sc, stroke('smooth', [...p, ...p, ...p], { s: 1 }), sp, null);
    expect(radial(sc, v)).toBeLessThan(bumped);
  });
  it('flatten pulls a raised point toward the plane', () => {
    const sc = new Sculptor(sphere);
    const v = nearest(sc, p);
    applyStroke(sc, stroke('draw', [...p, ...p, ...p, ...p], { s: 1 }), sp, null);
    const bumped = radial(sc, v);
    applyStroke(sc, stroke('flatten', [...p, ...p], { s: 1 }), sp, null);
    expect(radial(sc, v)).toBeLessThan(bumped);
  });
  it('pinch moves points toward the stroke line', () => {
    const sc = new Sculptor(sphere);
    // a stroke along y at the top: points off to the side (x) move toward x = p0
    const side = nearest(sc, [p[0] + 0.15, p[1], p[2] - 0.02]);
    const dx0 = Math.abs(sc.pos[side * 3] - p[0]);
    applyStroke(sc, stroke('pinch', [p[0], p[1] - 0.1, p[2], p[0], p[1], p[2], p[0], p[1] + 0.1, p[2]], { s: 1 }), sp, null);
    expect(Math.abs(sc.pos[side * 3] - p[0])).toBeLessThan(dx0);
  });
  it('mirror makes a symmetric result', () => {
    const q = [p[0] + 0.3, p[1], p[2] - 0.1];
    const sc = new Sculptor(sphere);
    applyStroke(sc, stroke('draw', [...q, ...q], { m: 'x', r: 0.08 }), sp, null);
    // the same as drawing the stroke and its mirror image by hand (the mirror plane is the middle of the shape)
    const hand = new Sculptor(sphere);
    const cx = sp.center[0];
    applyStroke(hand, stroke('draw', [...q, ...q], { r: 0.08 }), sp, null);
    applyStroke(hand, stroke('draw', [2 * cx - q[0], q[1], q[2], 2 * cx - q[0], q[1], q[2]], { r: 0.08 }), sp, null);
    let worst = 0;
    for (let i = 0; i < sc.pos.length; i++) worst = Math.max(worst, Math.abs(sc.pos[i] - hand.pos[i]));
    expect(worst).toBeLessThan(2e-3);
    // the far side moved too
    const v = nearest(sc, [2 * cx - q[0], q[1], q[2]]);
    expect(radial(sc, v)).toBeGreaterThan(radial(new Sculptor(sphere), v) + 1e-3);
  });
});

describe('sculpt replay', () => {
  const strokes = [stroke('draw', [...top(), ...top()]), stroke('smooth', [...top()])];
  it('is deterministic and does not touch the input', () => {
    const copy = sphere.positions.slice();
    const a = sculptModel(sphere, strokes, sp, null, 0);
    const b = sculptModel(sphere, strokes, sp, null, 0);
    expect(Array.from(a.pos)).toEqual(Array.from(b.pos));
    expect(Array.from(sphere.positions)).toEqual(Array.from(copy));
    expect(a.toModel().positions).not.toBe(sphere.positions);
  });
  it('extending a stroke dab by dab equals replaying it', () => {
    const pts = [...top(), top()[0] + 0.1, top()[1], top()[2], top()[0] + 0.2, top()[1], top()[2]];
    for (const b of ['draw', 'pinch', 'grab', 'smooth'] as Brush[]) {
      const st = stroke(b, pts, { m: 'x' });
      const full = new Sculptor(sphere);
      applyStroke(full, st, sp, null);
      // the viewer writes the stroke while it grows: the first two points, then all three
      const live = new Sculptor(sphere);
      const first = { ...st, p: pts.slice(0, 6) };
      const run = new StrokeRun(live, first, strokeCopies(first, sp, null));
      run.dab(0); run.dab(1);
      run.extend(strokeCopies(st, sp, null));
      run.dab(2);
      let worst = 0;
      for (let i = 0; i < full.pos.length; i++) worst = Math.max(worst, Math.abs(full.pos[i] - live.pos[i]));
      expect(worst).toBeLessThan(1e-6);
      expect(full.count).toBeGreaterThan(0);
    }
  });
  it('rays hit the surface and models stay valid', () => {
    const m = sculptModel(sphere, strokes, sp, null, 0).toModel('k');
    const hit = rayHit(m.positions, m.indices, [0, 0, -5] as V3, [0, 0, 1] as V3);
    expect(hit).not.toBeNull();
    expect(m.normals.length).toBe(m.positions.length);
    expect(m.liveKey).toBe('k');
  });
  it('reads damaged strokes safely', () => {
    expect(validStrokes([{ b: 'nope', p: [0, 0, 0] }, { b: 'draw', p: [0, 0] }, { b: 'draw', p: [1, 2, 3] }])).toHaveLength(1);
    expect(validStrokes(null)).toEqual([]);
  });
});
