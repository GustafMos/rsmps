import { describe, expect, it } from 'vitest';
import { primitiveMesh } from './primitive-mesh';
import { surfaceTriangles } from './scatter-surface';
import { decalMesh, scatterCards } from './surface-picture';
import type { ModelPart } from '../types';

const I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const sphere = () => {
  const mesh = primitiveMesh('sphere');
  if (!mesh) throw new Error('no sphere');
  const part: ModelPart = { mesh, matrix: I };
  return surfaceTriangles([part]);
};
const radius = (m: { positions: Float32Array }, i: number) => Math.hypot(m.positions[i * 3], m.positions[i * 3 + 1], m.positions[i * 3 + 2]);

describe('surface-picture', () => {
  it('a sticker lies just above the surface with UVs inside 0..1', () => {
    const s = sphere();
    const r = decalMesh(s, { around: 0, height: 0.5, size: 0.4, turn: 0, aspect: 1 }, null);
    expect(r.mesh).not.toBeNull();
    const m = r.mesh!;
    expect(m.triangleCount).toBeGreaterThan(3);
    const R = Math.max(...Array.from({ length: s.count * 3 }, (_, i) => Math.hypot(s.pos[i * 3], s.pos[i * 3 + 1], s.pos[i * 3 + 2])));
    for (let i = 0; i < m.vertexCount; i++) {
      expect(radius(m, i)).toBeGreaterThan(R * 0.85);
      expect(radius(m, i)).toBeLessThan(R * 1.05);
      expect(m.uvs[i * 2]).toBeGreaterThanOrEqual(0);
      expect(m.uvs[i * 2]).toBeLessThanOrEqual(1);
      expect(m.uvs[i * 2 + 1]).toBeGreaterThanOrEqual(0);
      expect(m.uvs[i * 2 + 1]).toBeLessThanOrEqual(1);
    }
    // it sits on the front (-z) side, near the aimed spot
    expect(r.normal![2]).toBeLessThan(-0.9);
    expect(m.hasUVs).toBe(true);
  });
  it('around moves the sticker around the model', () => {
    const s = sphere();
    const a = decalMesh(s, { around: 0.25, height: 0.5, size: 0.3, turn: 0, aspect: 1 }, null);
    expect(Math.abs(a.normal![0])).toBeGreaterThan(0.9);
  });
  it('scatter makes the asked count of cards, deterministic by seed', () => {
    const s = sphere();
    const P = { count: 40, size: 1, sizeVariety: 0.3, onlyOnTop: 0, seed: 3, aspect: 1 };
    const a = scatterCards(s, P, null)!;
    const b = scatterCards(s, P, null)!;
    const c = scatterCards(s, { ...P, seed: 4 }, null)!;
    expect(a.triangleCount).toBe(80);
    expect(Array.from(a.positions)).toEqual(Array.from(b.positions));
    expect(Array.from(a.positions)).not.toEqual(Array.from(c.positions));
  });
});
