import { describe, expect, it } from 'vitest';
import { clearTreeCaches, DEFAULT_BARK_COLOR, DEFAULT_LEAF_COLOR, getTreeGeometry, kindColors, getTreeMeshes, growTree, NO_TWEAKS, TREE_KINDS, TreeRng, treeMeshes, windClock, windPositions, type TreeKind, type TreeShape } from './tree-gen';

const shape = (kind: TreeKind = 'oak', seed = 1, extra: Partial<TreeShape> = {}): TreeShape => ({ kind, seed, tweaks: NO_TWEAKS, detail: 'normal', cards: false, ...extra });
const look = { barkColor: [0.4, 0.3, 0.2, 1], leafColor: [0.3, 0.6, 0.2, 1], leafPicture: false, variation: 0.3, variant: 0, height: 6 };
const same = (a: ArrayLike<number>, b: ArrayLike<number>) => a.length === b.length && Array.from(a).every((v, i) => v === b[i]);

describe('tree generator', () => {
  it('the random numbers repeat for a seed and differ between seeds', () => {
    const a = new TreeRng(5), b = new TreeRng(5), c = new TreeRng(6);
    const xs = [a.random(), a.random(), a.random()];
    expect([b.random(), b.random(), b.random()]).toEqual(xs);
    expect(c.random()).not.toBe(xs[0]);
    expect(xs.every((v) => v >= 0 && v < 1)).toBe(true);
  });

  it('is deterministic for a seed, and different seeds grow different trees', () => {
    const a = growTree(shape('oak', 3)), b = growTree(shape('oak', 3)), c = growTree(shape('oak', 4));
    expect(same(a.bark.positions, b.bark.positions)).toBe(true);
    expect(same(a.leaves!.positions, b.leaves!.positions)).toBe(true);
    expect(same(a.bark.positions, c.bark.positions)).toBe(false);
  });

  it('every kind grows finite meshes; the default oak stays under 30000 triangles; the base stands at the origin', () => {
    for (const kind of TREE_KINDS) {
      const g = growTree(shape(kind));
      expect(g.bark.positions.every(Number.isFinite), kind).toBe(true);
      expect(g.leaves ? g.leaves.positions.every(Number.isFinite) : true, kind).toBe(true);
      expect(g.triangles, kind).toBeLessThan(30000);
      expect(g.triangles, kind).toBeGreaterThan(100);
      // the first ring is the trunk's foot: around the origin, at y = 0
      expect(g.bark.positions[1]).toBeCloseTo(0, 5);
      const r = Math.hypot(g.bark.positions[0], g.bark.positions[2]);
      expect(r).toBeLessThan(3);
    }
    const oak = treeMeshes(growTree(shape('oak')), look);
    expect(oak.bark.bounds.min[1]).toBeGreaterThan(-0.2);
    expect(oak.bark.bounds.max[1]).toBeGreaterThan(2);
  });

  it('Bare has no leaves and the other kinds do; Leaves amount 0 removes them', () => {
    expect(growTree(shape('bare')).leaves).toBeNull();
    expect(growTree(shape('pine')).leaves).not.toBeNull();
    expect(growTree(shape('oak', 1, { tweaks: { ...NO_TWEAKS, leafAmount: 0 } })).leaves).toBeNull();
    const more = growTree(shape('oak', 1, { tweaks: { ...NO_TWEAKS, leafAmount: 0.5 } }));
    expect(more.leaves!.indices.length).toBeLessThan(growTree(shape('oak')).leaves!.indices.length);
  });

  it('Height scales the tree to metres; the mesh has outward normals and consistent sizes', () => {
    const g = growTree(shape('oak'));
    const m = treeMeshes(g, { ...look, height: 10 });
    expect(m.bark.bounds.max[1] > m.leaves!.bounds.max[1] ? m.bark.bounds.max[1] : m.leaves!.bounds.max[1]).toBeCloseTo(10, 3);
    for (const part of [m.bark, m.leaves!]) {
      expect(part.vertexCount * 3).toBe(part.positions.length);
      expect(part.normals.length).toBe(part.positions.length);
      expect(part.uvs.length).toBe((part.vertexCount) * 2);
      expect(part.colors.length).toBe(part.vertexCount * 4);
      expect(Math.max(...Array.from(part.indices))).toBeLessThan(part.vertexCount);
      expect(part.groups[0].count).toBe(part.indices.length);
    }
    // triangles wind counter-clockwise seen from outside: the face normal agrees with the stored normal
    let agree = 0, total = 0;
    const p = m.bark.positions, n = m.bark.normals, ix = m.bark.indices;
    for (let t = 0; t < ix.length; t += 3 * 7) {
      const [a, b, c] = [ix[t], ix[t + 1], ix[t + 2]];
      const e1 = [0, 1, 2].map((k) => p[b * 3 + k] - p[a * 3 + k]), e2 = [0, 1, 2].map((k) => p[c * 3 + k] - p[a * 3 + k]);
      const f = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
      // engine space is left-handed on screen: a counter-clockwise (on screen) triangle has a face normal pointing against the stored outward normal
      const d = f[0] * n[a * 3] + f[1] * n[a * 3 + 1] + f[2] * n[a * 3 + 2];
      if (Math.abs(d) > 1e-9) {
        total++;
        if (d < 0) agree++;
      }
    }
    expect(agree / total).toBeGreaterThan(0.95);
  });

  it('Detail changes the triangle count', () => {
    const lo = growTree(shape('oak', 1, { detail: 'low' })).triangles;
    const mid = growTree(shape('oak')).triangles;
    const hi = growTree(shape('oak', 1, { detail: 'high' })).triangles;
    expect(lo).toBeLessThan(mid);
    expect(mid).toBeLessThan(hi);
  });

  it('Pine leaves are needle fans, not the leaf polygons Oak uses', () => {
    const pine = growTree(shape('pine')).leaves!, oak = growTree(shape('oak')).leaves!;
    expect(pine.indices.length / 3 % 5).toBe(0); // 5 single-triangle needles per card
    expect(oak.positions.length / 3 % 6).toBe(0); // 6-vertex leaf polygons
    expect(pine.positions.length / pine.indices.length).not.toBeCloseTo(oak.positions.length / oak.indices.length, 2);
  });

  it('a colour left at the default becomes the kind\'s own; a colour the user changed is kept; Oak keeps the defaults', () => {
    const d = kindColors('pine', DEFAULT_LEAF_COLOR, DEFAULT_BARK_COLOR);
    expect(same(d.leaf, DEFAULT_LEAF_COLOR)).toBe(false);
    expect(same(d.bark, DEFAULT_BARK_COLOR)).toBe(false);
    expect(d.leaf[2]).toBeGreaterThan(d.leaf[0]); // blue-green
    const mine = kindColors('pine', [1, 0, 0, 1], [0, 0, 1, 1]);
    expect(same(mine.leaf, [1, 0, 0, 1])).toBe(true);
    expect(same(mine.bark, [0, 0, 1, 1])).toBe(true);
    const oak = kindColors('oak', DEFAULT_LEAF_COLOR, DEFAULT_BARK_COLOR);
    expect(same(oak.leaf, DEFAULT_LEAF_COLOR) && same(oak.bark, DEFAULT_BARK_COLOR)).toBe(true);
    expect(same(kindColors('birch', DEFAULT_LEAF_COLOR, DEFAULT_BARK_COLOR).bark, DEFAULT_BARK_COLOR)).toBe(false);
  });

  it('leaf pictures use rectangular cards with the picture mapped over each', () => {
    const g = growTree(shape('oak', 1, { cards: true }));
    expect(g.leaves!.positions.length / 3 % 4).toBe(0);
    expect(g.leaves!.uvs.slice(0, 8)).toEqual(new Float32Array([0, 0, 0, 1, 1, 1, 1, 0]));
  });

  it('leaf colour: variant 0 keeps the chosen colour family, other variants shift with the variation; no variation = same colours', () => {
    const g = growTree(shape('oak'));
    const avg = (c: Uint8Array) => [0, 1, 2].map((k) => { let s = 0; for (let i = 0; i < c.length; i += 4) s += c[i + k]; return s / (c.length / 4); });
    const v0 = treeMeshes(g, { ...look, variant: 0 }).leaves!.colors;
    const v3 = treeMeshes(g, { ...look, variant: 3, variation: 0.9 }).leaves!.colors;
    const flat3 = treeMeshes(g, { ...look, variant: 3, variation: 0 }).leaves!.colors;
    expect(same(avg(v0).map(Math.round), avg(v3).map(Math.round))).toBe(false);
    expect(Math.abs(avg(v0)[1] - avg(flat3)[1])).toBeLessThan(4);
  });

  it('wind moves positions but not counts; no wind returns the still positions; it loops', () => {
    const g = growTree(shape('oak'));
    const m = treeMeshes(g, look);
    const clock = (seconds: number) => windClock({ seconds, phase: (seconds % 4) / 4, loop: false, duration: 4 });
    expect(windPositions(m.bark.positions, 'bark', g, m.scale, 6, 0, clock(1))).toBe(m.bark.positions);
    const w1 = windPositions(m.bark.positions, 'bark', g, m.scale, 6, 6, clock(1));
    const w2 = windPositions(m.bark.positions, 'bark', g, m.scale, 6, 6, clock(2));
    expect(w1.length).toBe(m.bark.positions.length);
    expect(same(w1, m.bark.positions)).toBe(false);
    expect(same(w1, w2)).toBe(false);
    expect(w1.every(Number.isFinite)).toBe(true);
    // the foot stays put, the top moves most
    expect(w1[0]).toBeCloseTo(m.bark.positions[0], 4);
    const lw = windPositions(m.leaves!.positions, 'leaves', g, m.scale, 6, 6, clock(1));
    expect(lw.length).toBe(m.leaves!.positions.length);
    expect(same(lw, m.leaves!.positions)).toBe(false);
    // loop mode: the end of the loop is the start
    const looped = (ph: number) => windClock({ seconds: ph * 4, phase: ph, loop: true, duration: 4 });
    const a = windPositions(m.bark.positions, 'bark', g, m.scale, 6, 6, looped(0));
    const b = windPositions(m.bark.positions, 'bark', g, m.scale, 6, 6, looped(1));
    expect(Array.from(a).every((v, i) => Math.abs(v - b[i]) < 1e-3)).toBe(true);
  });

  it('caches by shape: the same shape is not grown twice, a new colour does not regrow', () => {
    clearTreeCaches();
    const g1 = getTreeGeometry(shape('oak', 2));
    expect(getTreeGeometry(shape('oak', 2))).toBe(g1);
    const m1 = getTreeMeshes(shape('oak', 2), look);
    const m2 = getTreeMeshes(shape('oak', 2), { ...look, leafColor: [1, 0, 0, 1] });
    expect(m2.bark.indices).toBe(m1.bark.indices); // the grown geometry is shared
    expect(m2.leaves!.colors).not.toBe(m1.leaves!.colors);
    expect(getTreeMeshes(shape('oak', 2), look)).toBe(m1);
  });
});
