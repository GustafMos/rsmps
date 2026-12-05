import { describe, expect, it } from 'vitest';
import { buildPath } from './path';
import { buildTube, transportFrames, tubeMesh } from './path-tube';
import type { Vec3 } from '../types';

const ring = buildPath(Array.from({ length: 48 }, (_, i) => [2 * Math.cos((i / 48) * 2 * Math.PI), 0, 2 * Math.sin((i / 48) * 2 * Math.PI)] as Vec3), true, 'sharp');
const rail = buildPath([[0, 0, 0], [0, 0, 4]], false, 'sharp');
const base = { profile: 'round' as const, radius: 0.2, sides: 8, taper: 1, grow: 1 };

describe('path-tube', () => {
  it('a round tube keeps its radius from the path everywhere', () => {
    const m = buildTube(rail, base);
    // the first ring is 8 vertices on a circle of 0.2 round (0,0,0): every side vertex is 0.2 from the axis
    for (let i = 0; i < 8; i++) expect(Math.hypot(m.positions[i * 3], m.positions[i * 3 + 1])).toBeCloseTo(0.2, 4);
    expect(m.bounds.min[2]).toBeCloseTo(0, 3);
    expect(m.bounds.max[2]).toBeCloseTo(4, 3);
    expect(m.triangleCount).toBeGreaterThan(100);
    for (let i = 0; i < m.normals.length; i += 3) expect(Math.hypot(m.normals[i], m.normals[i + 1], m.normals[i + 2])).toBeCloseTo(1, 3);
  });

  it('a closed path joins into a ring with no end caps, and a loop is seamless (rings share their vertices)', () => {
    const m = buildTube(ring, base);
    const open = buildTube({ ...ring, closed: false }, base);
    expect(open.triangleCount).toBeGreaterThan(m.triangleCount - 1); // the open one has caps and one more segment
    // every index is used by the tube (no gap): the highest index is the last vertex
    expect(Math.max(...m.indices)).toBe(m.vertexCount - 1);
    // bounds: the ring of radius 2 thickened by 0.2
    expect(m.bounds.max[0]).toBeCloseTo(2.2, 1);
    expect(m.bounds.min[1]).toBeCloseTo(-0.2, 1);
    // frames meet at the seam: the last frame is a small turn away from the first
    const pts = ring.pts;
    const f = transportFrames(pts, true);
    const n = pts.length;
    const d = f.N[0].reduce((s, v, k) => s + v * f.N[n - 1][k], 0);
    expect(d).toBeGreaterThan(0.95);
  });

  it('grow builds only the first part of the path, taper narrows the end, a flat ribbon is wide and thin', () => {
    const half = buildTube(rail, { ...base, grow: 0.5 });
    expect(half.bounds.max[2]).toBeCloseTo(2, 2);
    expect(buildTube(rail, { ...base, grow: 0 }).triangleCount).toBe(0);
    const thin = buildTube(rail, { ...base, taper: 0.25 });
    const lastRing = thin.positions.length / 3;
    // the far end (z = 4) is a quarter as thick as the start
    let far = 0;
    for (let i = 0; i < lastRing; i++) if (Math.abs(thin.positions[i * 3 + 2] - 4) < 1e-3) far = Math.max(far, Math.hypot(thin.positions[i * 3], thin.positions[i * 3 + 1]));
    expect(far).toBeCloseTo(0.05, 2);
    const ribbon = buildTube(rail, { ...base, profile: 'ribbon' });
    expect(ribbon.bounds.max[0] - ribbon.bounds.min[0]).toBeCloseTo(0.2 * 4, 3); // 4x the radius wide, horizontal
    expect(ribbon.bounds.max[1] - ribbon.bounds.min[1]).toBeLessThan(0.1);
    const square = buildTube(rail, { ...base, profile: 'square' });
    expect(square.bounds.max[0] - square.bounds.min[0]).toBeCloseTo(0.4, 3);
  });

  it('is cached: the same path and settings give the same mesh object; a path with no length gives an empty mesh', () => {
    expect(tubeMesh(rail, base)).toBe(tubeMesh(rail, base));
    expect(tubeMesh(rail, base)).not.toBe(tubeMesh(rail, { ...base, radius: 0.3 }));
    expect(buildTube({ kind: 'path', pts: [], closed: false, length: 0 }, base).triangleCount).toBe(0);
  });
});
