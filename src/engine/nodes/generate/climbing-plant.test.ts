import { describe, expect, it } from 'vitest';
import { createGraph } from '../../graph';
import { buildPlant, cutPlant, growPlant, stemAt, Surface, type GrowSettings, type Plant } from '../../lib/climbing-plant';
import { toParsedModel } from '../../lib/mesh-edit';
import { IDENTITY } from '../../lib/model-frame';
import { buildRecipe } from '../../lib/recipe';
import { maskOnSurface, surfaceTriangles } from '../../lib/scatter-surface';
import { closestOnSurface, type SurfaceHit } from '../../lib/triangle-bvh';
import { harness } from '../../testing';
import type { Edge, GraphDoc, ImageValue, ModelPart, ModelValue, SurfaceMaskValue } from '../../types';
import { MASK_DEFAULTS } from '../../lib/surface-mask';

/** The template's wall: a window recess, a sill and a cap that sticks out. */
const WALL = 'body = box 4 2.4 0.36 | at 0 1.2 0\nhole = box 0.86 1.06 0.44 | at 0.55 1.3 -0.18\nsill = box 1.08 0.09 0.18 | at 0.55 0.73 -0.2\ncap = box 4.2 0.14 0.5 | at 0 2.47 0\nbody | cut (hole) | join (sill) | join (cap)';
const SETTINGS: GrowSettings = { plants: 5, reach: 2.6, leaves: 0.7, leafSize: 0.11, wander: 0.5, branching: 0.5, hang: 0.35, seed: 3 };
const LOOK = { leafColor: [0.18, 0.34, 0.05, 1], stemColor: [0.3, 0.22, 0.13, 1], variety: 0.4 };

const wall = async (): Promise<ModelPart> => ({ mesh: toParsedModel((await buildRecipe(WALL)).mesh, { smooth: 0, flat: true }), matrix: IDENTITY, shading: 'smooth', tint: { mode: 'model', color: [1, 1, 1, 1] } });
function leafArea(m: { positions: Float32Array; indices: Uint32Array }): number {
  const P = m.positions, I = m.indices;
  let sum = 0;
  for (let i = 0; i < I.length; i += 3) {
    const [a, b, c] = [I[i] * 3, I[i + 1] * 3, I[i + 2] * 3];
    const u = [P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]], v = [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]];
    sum += 0.5 * Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]);
  }
  return sum;
}
const attached = (p: Plant) => p.shoots.flatMap((q) => q.points).filter((q) => !q.loose);

/** Is the place inside the solid wall? (a ray to far away crosses the closed surface an odd number of times) */
function inside(s: Surface, p: [number, number, number]): boolean {
  const d: [number, number, number] = [0.5773, 0.5801, 0.5747];
  let at = p, crossings = 0;
  for (let i = 0; i < 20; i++) {
    const hit = s.ray(at, d, 100);
    if (!hit) break;
    crossings++;
    at = [hit.p[0] + d[0] * 1e-4, hit.p[1] + d[1] * 1e-4, hit.p[2] + d[2] * 1e-4];
  }
  return crossings % 2 === 1;
}

describe('climbing plant growth', () => {
  it('keeps every stem point just on the surface and none inside', { timeout: 120_000 }, async () => {
    const s = new Surface(surfaceTriangles([await wall()]));
    const hit: SurfaceHit = { tri: 0, x: 0, y: 0, z: 0, u: 0, v: 0, d: 0 };
    let checked = 0;
    for (const seed of [1, 2, 3, 4]) {
      const plant = growPlant(s, { ...SETTINGS, seed });
      const points = attached(plant);
      expect(points.length).toBeGreaterThan(500);
      let far = 0, sunk = 0;
      for (const q of points) {
        const at = stemAt(q, SETTINGS.leafSize * 0.12);
        closestOnSurface(s.bvh, at[0], at[1], at[2], Infinity, hit);
        if (Math.sqrt(hit.d) > SETTINGS.leafSize * 0.3) far++;
        if (inside(s, at)) sunk++;
        checked++;
      }
      expect(sunk, `seed ${seed} inside`).toBe(0);
      expect(far, `seed ${seed} floating`).toBe(0);
      // and it climbs
      expect(Math.max(...points.map((q) => q.base[1]))).toBeGreaterThan(1.6);
    }
    expect(checked).toBeGreaterThan(3000);
  });

  it('is the same plant for the same seed and another for another', { timeout: 120_000 }, async () => {
    const s = new Surface(surfaceTriangles([await wall()]));
    const run = (seed: number) => Array.from(buildPlant(growPlant(s, { ...SETTINGS, seed }), s, { ...SETTINGS, seed }, LOOK, 250_000, null).leaves.positions);
    expect(run(7)).toEqual(run(7));
    expect(run(7)).not.toEqual(run(8));
  });

  it('cuts by Growth: nothing at 0, ever more up to the whole plant, same triangles', { timeout: 120_000 }, async () => {
    const s = new Surface(surfaceTriangles([await wall()]));
    const built = buildPlant(growPlant(s, SETTINGS), s, SETTINGS, LOOK, 250_000, null);
    const area = (growth: number) => {
      const m = cutPlant(built, growth).leaves;
      const P = m.positions, I = m.indices;
      let sum = 0;
      for (let i = 0; i < I.length; i += 3) {
        const [a, b, c] = [I[i] * 3, I[i + 1] * 3, I[i + 2] * 3];
        const u = [P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]], v = [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]];
        sum += 0.5 * Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]);
      }
      expect(m.triangleCount).toBe(built.leaves.triangleCount);
      return sum;
    };
    const steps = [0, 0.1, 0.25, 0.4, 0.5, 0.75, 0.9, 1].map(area);
    expect(steps[0]).toBeLessThan(1e-9);
    for (let i = 1; i < steps.length; i++) expect(steps[i]).toBeGreaterThan(steps[i - 1]);
    expect(cutPlant(built, 1).leaves).toBe(built.leaves);
  });

  it('keeps to the white of a mask', { timeout: 120_000 }, async () => {
    const part = await wall();
    const s = new Surface(surfaceTriangles([part]));
    const mask: SurfaceMaskValue = { kind: 'surfaceMask', terms: [{ ...MASK_DEFAULTS, where: 'low', width: 0.8, strength: 0.8, breakup: 0 }] };
    const white = maskOnSurface([part], [part], mask, []);
    const plant = growPlant(s, SETTINGS, white);
    const free = growPlant(s, SETTINGS);
    const top = (p: Plant) => Math.max(...attached(p).map((q) => q.base[1]));
    expect(attached(plant).length).toBeGreaterThan(100);
    // almost every point lies in the white (a shoot goes a step or two over before it stops)
    const hit: SurfaceHit = { tri: 0, x: 0, y: 0, z: 0, u: 0, v: 0, d: 0 };
    const inWhite = attached(plant).filter((q) => closestOnSurface(s.bvh, q.base[0], q.base[1], q.base[2], 1, hit) && white(hit.tri, hit.u, hit.v, 1 - hit.u - hit.v) > 0.5).length;
    expect(inWhite / attached(plant).length).toBeGreaterThan(0.85);
    expect(top(plant)).toBeLessThan(1.2);
    expect(top(free)).toBeGreaterThan(1.8);
  });

  it('grows about as much at every step of Growth', { timeout: 120_000 }, async () => {
    const s = new Surface(surfaceTriangles([await wall()]));
    const built = buildPlant(growPlant(s, SETTINGS), s, SETTINGS, LOOK, 250_000, null);
    const area = (growth: number) => leafArea(cutPlant(built, growth).leaves);
    const all = area(1);
    for (const g of [0.25, 0.5, 0.75]) expect(Math.abs(area(g) / all - g), `at ${g}`).toBeLessThan(0.15);
  });

  it('winds its faces as the app does, so the sun lights the outer side of a leaf', { timeout: 120_000 }, async () => {
    const s = new Surface(surfaceTriangles([await wall()]));
    const built = buildPlant(growPlant(s, SETTINGS), s, SETTINGS, LOOK, 250_000, null);
    for (const m of [built.leaves, built.stems]) {
      const P = m.positions, I = m.indices, N = m.normals;
      let right = 0;
      for (let i = 0; i < I.length; i += 3) {
        const [a, b, c] = [I[i] * 3, I[i + 1] * 3, I[i + 2] * 3];
        const u = [P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]], v = [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]];
        // a front face's cross product points away from its normal (lib/mesh-edit.ts)
        if ((u[1] * v[2] - u[2] * v[1]) * N[a] + (u[2] * v[0] - u[0] * v[2]) * N[a + 1] + (u[0] * v[1] - u[1] * v[0]) * N[a + 2] < 0) right++;
      }
      expect(right / (I.length / 3)).toBeGreaterThan(0.95);
    }
  });

  it('stays on a sphere, a torus and overlapping boxes, never inside', { timeout: 180_000 }, async () => {
    const boxes = [[0, 0.5, 0, 1.6, 1, 1], [0.6, 1, 0.1, 1, 1.4, 0.8], [-0.5, 1.3, 0, 0.8, 0.6, 1.3]];
    const shapes: [string, string, (p: number[]) => boolean][] = [
      ['sphere', 'sphere 2 | at 0 1 0', (p) => Math.hypot(p[0], p[1] - 1, p[2]) < 0.97],
      ['torus', 'torus 2 0.6 | at 0 1 0', () => false],
      ['boxes', boxes.map((b, i) => `b${i} = box ${b[3]} ${b[4]} ${b[5]} | at ${b[0]} ${b[1]} ${b[2]}`).join('\n') + '\nb0 | join (b1) | join (b2)',
        (p) => boxes.some((b) => [0, 1, 2].every((k) => Math.abs(p[k] - b[k]) < b[k + 3] / 2 - 0.005))],
    ];
    for (const [name, recipe, within] of shapes) {
      const part: ModelPart = { ...(await wall()), mesh: toParsedModel((await buildRecipe(recipe)).mesh, { smooth: 0, flat: true }) };
      const s = new Surface(surfaceTriangles([part]));
      const plant = growPlant(s, { ...SETTINGS, leafSize: 0.08, reach: 2 });
      const points = attached(plant);
      expect(points.length, name).toBeGreaterThan(150);
      const at = points.map((q) => stemAt(q, 0.08 * 0.12));
      expect(at.filter((p) => within(p) || s.buried(p)).length, `${name} inside`).toBe(0);
      const hit: SurfaceHit = { tri: 0, x: 0, y: 0, z: 0, u: 0, v: 0, d: 0 };
      const floating = at.filter((p) => closestOnSurface(s.bvh, p[0], p[1], p[2], Infinity, hit) && Math.sqrt(hit.d) > 0.08 * 0.4).length;
      expect(floating / at.length, `${name} floating`).toBeLessThan(0.01);
    }
  });

  it('grows up to a thing to keep off and not through it', { timeout: 120_000 }, async () => {
    const s = new Surface(surfaceTriangles([await wall()]));
    // a pane that stands clear of the front of the wall
    const pane: ModelPart = { ...(await wall()), mesh: toParsedModel((await buildRecipe('box 1.6 1.6 0.01 | at -1 1 -0.24')).mesh, { smooth: 0, flat: true }) };
    const off = new Surface(surfaceTriangles([pane]));
    const inPane = (P: ArrayLike<number>, i: number) => Math.abs(P[i] + 1) < 0.55 && Math.abs(P[i + 1] - 1) < 0.55 && P[i + 2] < -0.245;
    const beyond = (keep?: Surface) => {
      const leaves = buildPlant(growPlant(s, SETTINGS, undefined, keep), s, SETTINGS, LOOK, 250_000, null, keep).leaves.positions;
      let n = 0;
      for (let i = 0; i < leaves.length; i += 3) if (inPane(leaves, i)) n++;
      return n;
    };
    expect(beyond()).toBeGreaterThan(50);
    // only what starts beyond it (out of reach of the wall) could still be there
    expect(beyond(off)).toBeLessThan(5);
  });

  it('keeps to the white of a painted mask', { timeout: 120_000 }, async () => {
    const part = await wall();
    const s = new Surface(surfaceTriangles([part]));
    // white on the left half of the picture only; laid on from the front
    const data = new Uint8Array(64 * 64 * 4);
    for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) data.set([x < 32 ? 255 : 0, x < 32 ? 255 : 0, x < 32 ? 255 : 0, 255], (y * 64 + x) * 4);
    const mask: SurfaceMaskValue = { kind: 'surfaceMask', terms: [{ ...MASK_DEFAULTS, where: 'picture', strength: 1, breakup: 0, softness: 0, picture: {} as ImageValue }] };
    const white = maskOnSurface([part], [part], mask, [{ data, width: 64, height: 64 }]);
    const points = attached(growPlant(s, SETTINGS, white));
    expect(points.length).toBeGreaterThan(200);
    expect(points.filter((q) => q.base[0] < 0.25).length / points.length).toBeGreaterThan(0.85);
  });

  it('leaves leaves out to stay under the triangle limit', { timeout: 120_000 }, async () => {
    const s = new Surface(surfaceTriangles([await wall()]));
    const built = buildPlant(growPlant(s, SETTINGS), s, SETTINGS, LOOK, 30_000, null);
    expect(built.stems.triangleCount + built.leaves.triangleCount).toBeLessThanOrEqual(Math.max(30_000, built.stems.triangleCount));
    expect(built.leftOut).toBeGreaterThan(0);
  });
});

const graph = (nodes: [string, string, Record<string, unknown>][], edges: string[] = []): GraphDoc => {
  const base = createGraph('t');
  return {
    ...base,
    project: { ...base.project, width: 640, height: 480 },
    nodes: nodes.map(([id, type, params], i) => ({ id, type, x: i * 100, y: 0, params })),
    edges: edges.map((e, i): Edge => {
      const [a, b] = e.split('>'), [an, ap] = a.split('.'), [bn, bp] = b.split('.');
      return { id: `e${i}`, from: { node: an, port: ap }, to: { node: bn, port: bp } };
    }),
  };
};

describe('climbing-plant node', () => {
  it('shows a plant on the example block with nothing wired; Growth 0 gives no model', { timeout: 180_000 }, async () => {
    const t = await harness();
    const g = graph([['c', 'climbing-plant', {}]]);
    const model = (await t.evalGraph(g, 'c', { port: 'model' })) as ModelValue;
    expect(model.parts.map((p) => p.name)).toEqual(['Stems', 'Leaves']);
    expect(model.parts[1].mesh.triangleCount).toBeGreaterThan(1000);
    const px = await t.pixels((await t.evalGraph(g, 'c', { port: 'image' })) as ImageValue);
    let green = 0;
    for (let i = 0; i < px.data.length; i += 4) if (px.data[i + 3] > 250 && px.data[i + 1] > px.data[i] + 8 && px.data[i + 1] > px.data[i + 2] + 8) green++;
    expect(green).toBeGreaterThan(3000);
    const none = (await t.evalGraph(graph([['c', 'climbing-plant', { growth: 0 }]]), 'c', { port: 'model' })) as ModelValue;
    expect(none.parts).toHaveLength(0);
  });

  it('turns with the model it climbs on without growing again', { timeout: 180_000 }, async () => {
    const t = await harness();
    const run = async (rotY: number) =>
      (await t.evalGraph(graph([['o', 'object-3d', { shape: 'cube', rotX: 0, rotY, rotZ: 0 }], ['c', 'climbing-plant', {}]], ['o.model>c.surface']), 'c', { port: 'model' })) as ModelValue;
    const a = await run(0), b = await run(90);
    expect(b.parts[1].mesh.positions).toBe(a.parts[1].mesh.positions);
    expect(b.parts[1].matrix).not.toEqual(a.parts[1].matrix);
  });
});

describe('climbing-plant own leaf', () => {
  it('puts your own model in place of the leaf', { timeout: 180_000 }, async () => {
    const t = await harness();
    const g = graph([['o', 'object-3d', { shape: 'cube', rotX: 0, rotY: 0, rotZ: 0, stretchY: 0.1 }], ['c', 'climbing-plant', { maxTriangles: 60_000 }]], ['o.model>c.leaf']);
    const model = (await t.evalGraph(g, 'c', { port: 'model' })) as ModelValue;
    const leaves = model.parts[1].mesh;
    expect(leaves.triangleCount).toBeGreaterThan(1000);
    expect(leaves.positions.every(Number.isFinite)).toBe(true);
    expect(model.parts[0].mesh.triangleCount + leaves.triangleCount).toBeLessThanOrEqual(60_000);
  });
});
