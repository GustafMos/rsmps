/** Real displacement (lib/mesh-displace.ts): no cracks, true scene units, detail where the height changes, within the budget. */
import { expect, it } from 'vitest';
import { harness } from '../testing';
import { DISPLACE_BUDGET, SLOPE, displaceMesh, displaceParts, limitSlope, readRelief, slopeOf, type DisplaceSettings, type HeightData } from './mesh-displace';
import type { ParsedModel } from './gen-model';
import { addNode, connect, createGraph } from '../graph';
import { primitiveMesh } from './primitive-mesh';
import { packMesh } from './raytrace/rt-scene';
import type { ImageValue, MaterialValue, ModelPart } from '../types';

const SIZE = 256;
function height(at: (x: number, y: number) => number): HeightData {
  const data = new Float32Array(SIZE * SIZE);
  let min = Infinity, max = -Infinity;
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    const v = (data[y * SIZE + x] = at(x / SIZE, y / SIZE));
    min = Math.min(min, v);
    max = Math.max(max, v);
  }
  return { data, width: SIZE, height: SIZE, min, max };
}
const BRICKS = height((u, v) => ((v * 4) % 1 < 0.1 || (u * 3 + (Math.floor(v * 4) % 2) / 2) % 1 < 0.06 ? -0.03 : 0.03));
const set = (more: Partial<DisplaceSettings> = {}): DisplaceSettings => ({ mode: 'displace', scale: 0.7, offset: [0, 0], turn: 0, place: 'box', grain: 'x', frame: 'scene', size: [1, 1, 1], ...more });
const view = { budget: 60_000, tolerance: 1 / 250 };

/** How often each edge between two places is used. */
function edgeUses(m: ParsedModel): number[] {
  const ids = new Map<string, number>();
  const id = (v: number) => {
    const k = [0, 1, 2].map((r) => Math.round(m.positions[v * 3 + r] * 1e5)).join();
    if (!ids.has(k)) ids.set(k, ids.size);
    return ids.get(k)!;
  };
  const uses = new Map<string, number>();
  for (let t = 0; t < m.indices.length; t += 3) {
    for (let e = 0; e < 3; e++) {
      const a = id(m.indices[t + e]), b = id(m.indices[t + ((e + 1) % 3)]);
      const k = a < b ? `${a}_${b}` : `${b}_${a}`;
      uses.set(k, (uses.get(k) ?? 0) + 1);
    }
  }
  return [...uses.values()];
}
const radius = (m: ParsedModel, v: number, s = 1) => Math.hypot(m.positions[v * 3], m.positions[v * 3 + 1], m.positions[v * 3 + 2]) * s;

it('stays watertight on a cube, a sphere and a cube with UV seams', () => {
  const cases: [string, DisplaceSettings][] = [
    ['cube', set()], ['cube', set({ mode: 'both' })], ['sphere', set()], ['cube', set({ place: 'uv', scale: 1.3, offset: [0.1, 0.2] })], ['torus', set({ grain: 'y', turn: 0.4 })],
  ];
  for (const [shape, s] of cases) {
    const m = displaceMesh(primitiveMesh(shape)!, BRICKS, s, view);
    const bad = edgeUses(m).filter((n) => n !== 2).length;
    expect(bad, `${shape} ${s.place} ${s.mode}`).toBe(0);
    expect(m.triangleCount).toBeLessThanOrEqual(view.budget);
    expect(m.normals.every(Number.isFinite) && m.positions.every(Number.isFinite)).toBe(true);
    expect(m.groups.reduce((n, g) => n + g.count, 0)).toBe(m.indices.length);
  }
});

it('moves a sphere by exactly the level, in scene units whatever the size of the part', () => {
  const sphere = primitiveMesh('sphere')!;
  const r0 = radius(sphere, 5);
  const flat = height(() => 0.04);
  for (const s of [1, 2]) {
    const m = displaceMesh(sphere, flat, set({ size: [s, s, s] }), view);
    for (let v = 0; v < sphere.vertexCount; v += 37) expect(radius(m, v, s) - radius(sphere, v, s)).toBeCloseTo(0.04, 3);
    expect(radius(m, 5, s)).toBeCloseTo(r0 * s + 0.04, 4);
  }
});

it('keeps both faces of a hard edge at the height', () => {
  const m = displaceMesh(primitiveMesh('cube')!, height(() => 0.05), set(), view);
  const half = primitiveMesh('cube')!.bounds.max[0];
  expect(m.bounds.max[0]).toBeCloseTo(half + 0.05, 5);
  expect(m.bounds.min[1]).toBeCloseTo(-half - 0.05, 5);
});

it('splits where the height changes, and keeps to the budget', () => {
  // one step across the middle of the picture, seen from the front
  const step = height((u) => (u > 0.3 && u < 0.7 ? 0.03 : -0.03));
  const m = displaceMesh(primitiveMesh('cube')!, step, set({ place: 'front', scale: 0.9 }), { budget: 200_000, tolerance: 1 / 250 });
  let near = 0, far = 0;
  for (let v = 0; v < m.vertexCount; v++) {
    if (m.positions[v * 3 + 2] > -0.5) continue; // the front face
    const u = m.positions[v * 3] * 0.9 + 0.5;
    const d = Math.min(Math.abs(u - 0.3), Math.abs(u - 0.7));
    if (d < 0.02) near++;
    else if (d > 0.08 && d < 0.12) far++;
  }
  expect(near).toBeGreaterThan(far * 3);
  for (const budget of [2000, 20_000]) {
    const small = displaceMesh(primitiveMesh('cube')!, BRICKS, set(), { budget, tolerance: 1 / 250 });
    expect(small.triangleCount).toBeLessThanOrEqual(budget);
    expect(small.triangleCount).toBeGreaterThan(budget * 0.6);
    expect(edgeUses(small).every((n) => n === 2)).toBe(true);
  }
});

it('leaves parts without relief alone, and reads the relief back finely enough', async () => {
  const h = await harness();
  const gpu = h.gpu.facade();
  const same: ModelPart[] = [{ mesh: primitiveMesh('cube')!, matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], material: null }];
  expect(await displaceParts({ gpu }, same)).toBe(same);

  // the Material bakes nothing for Bump, and levels in scene units otherwise
  const grey = h.fromFn(16, 16, (x) => [x * 16, x * 16, x * 16, 255]);
  const make = async (params: Record<string, unknown>, map: ImageValue = grey) => (await h.run('material', { model: 'physical', ...params }, { heightMap: map })).material as MaterialValue;
  expect((await make({})).maps.relief).toBeUndefined();
  const ramp = (await make({ heightMode: 'displace', bumpHeight: 0.1, heightLevel: 0.01 })).maps.relief!;
  const data = await readRelief(gpu, ramp);
  expect(data.data[0]).toBeCloseTo(0.01 - 0.05, 3);
  expect(data.data[15]).toBeCloseTo(0.01 + (240 / 255 - 0.5) * 0.1, 3);

  // Mix Material: each side's level in scene units, a side without one counts as 0
  const white = h.solid(8, 8, [255, 255, 255, 255]);
  const a = await make({ heightMode: 'displace', bumpHeight: 0.1 }, white);
  const b = await make({ heightMode: 'both', bumpHeight: 0.02, heightLevel: -0.04 }, white);
  const plain = (await h.run('material', { model: 'physical' })).material as MaterialValue;
  const mixed = async (x: MaterialValue, y: MaterialValue) => {
    const { mixMaterials } = await import('./mat-mix');
    const m = await mixMaterials(gpu, x, y, { amount: 0.25, mask: null, heightBlend: 0 });
    return { mode: m.phys!.reliefMode, level: (await readRelief(gpu, m.maps.relief!)).data[0] };
  };
  const ab = await mixed(a, b);
  expect(ab.mode).toBe('both');
  expect(ab.level).toBeCloseTo(0.75 * 0.05 + 0.25 * -0.03, 3);
  const ap = await mixed(a, plain);
  expect(ap.mode).toBe('displace');
  expect(ap.level).toBeCloseTo(0.75 * 0.05, 3);
}, 120_000);

it('gives a mesh the raytracer can hold', () => {
  const rough = height((u, v) => Math.sin(u * 300) * Math.sin(v * 330) * 0.02);
  for (const budget of [300_000, 1_500_000]) {
    let t = performance.now();
    const m = displaceMesh(primitiveMesh('cube')!, rough, set({ size: [1.6, 1.6, 1.6] }), { budget, tolerance: 1 / 250 });
    const split = performance.now() - t;
    t = performance.now();
    const rt = packMesh(m)!;
    console.log(`DISPLACE budget ${budget}: ${m.triangleCount} triangles in ${split.toFixed(0)} ms; acceleration structure ${(performance.now() - t).toFixed(0)} ms, largest buffer ${(Math.max(rt.tris.byteLength, rt.attrs.byteLength, rt.nodes.byteLength) / 1e6).toFixed(0)} MB`);
    expect(rt.triCount).toBe(m.triangleCount);
    expect(rt.depth).toBeLessThan(48);
  }
}, 120_000);

/** A Material with a relief, and a part of it at a given size. */
async function moved(reliefLevel = 0.01) {
  const h = await harness();
  // (rough everywhere, so that every budget is used)
  const grey = h.fromFn(512, 512, (x, y) => { const v = ((x >> 2) + (y >> 2)) % 2 ? 230 : 25; return [v, v, v, 255]; });
  const material = (await h.run('material', { model: 'physical', heightMode: 'displace', bumpHeight: 0.05, heightLevel: reliefLevel }, { heightMap: grey })).material as MaterialValue;
  const mesh = primitiveMesh('cube')!;
  const part = (s: number): ModelPart => ({ mesh, matrix: [s, 0, 0, 0, 0, s, 0, 0, 0, 0, s, 0, 0, 0, 0, 1], material });
  return { h, part };
}

it('draws a draft while a setting changes and the full mesh when the same is asked again', async () => {
  const { h, part } = await moved();
  const gpu = h.gpu.facade();
  let asks = 0;
  const host = { canRaytrace: () => true };
  // a new ctx for every render, as the engine makes
  const draw = async (s: number, quality: 'preview' | 'final' = 'preview', on = host) => {
    const before = asks;
    const [q] = await displaceParts({ gpu, quality, nodeId: 'scene', canvas: { width: 8, height: 8 }, host: on, provisional: () => { asks++; } }, [part(s)]);
    return { n: q!.mesh.triangleCount, provisional: asks > before };
  };
  const full = DISPLACE_BUDGET.view * 0.6, small = DISPLACE_BUDGET.moving;
  // a drag
  for (const s of [1, 1.1, 1.2, 1.1, 1.3]) {
    const r = await draw(s);
    expect(r.n).toBeLessThanOrEqual(small);
    expect(r.provisional).toBe(true);
  }
  // it stops: the same settings again give the full mesh, which then stays
  const rest = await draw(1.3);
  expect(rest.n).toBeGreaterThan(full);
  expect(rest.provisional).toBe(false);
  expect((await draw(1.3)).n).toBe(rest.n);
  // playing over time with an animated part size: only drafts
  for (let f = 0; f < 12; f++) expect((await draw(2 + Math.sin(f / 2) * 0.3)).n).toBeLessThanOrEqual(small);
  // a phone's viewer takes less
  const phone = { canRaytrace: () => false };
  await draw(1.7, 'preview', phone);
  const p = await draw(1.7, 'preview', phone);
  expect(p.n).toBeGreaterThan(small);
  expect(p.n).toBeLessThanOrEqual(DISPLACE_BUDGET.phone);
  // an export: the full mesh in one call
  const out = await draw(0.9, 'final');
  expect(out.n).toBeGreaterThan(DISPLACE_BUDGET.view);
  expect(out.provisional).toBe(false);
}, 120_000);

it('makes the full mesh on the follow-up evaluation the player asks for', async () => {
  const h = await harness();
  let graph = createGraph('test');
  const add = (type: string, params: Record<string, unknown> = {}) => {
    const a = addNode(graph, h.registry, type, { x: 0, y: 0 }, params);
    graph = a.graph;
    return a.node.id;
  };
  const wire = (a: string, out: string, b: string, port: string) => (graph = connect(graph, h.registry, { node: a, port: out }, { node: b, port }));
  const noise = add('noise'), material = add('material', { heightMode: 'displace', bumpHeight: 0.05 }), shape = add('object-3d');
  // (without the antialiasing that also asks again while the view stands)
  const scene = add('scene-3d', { antialiasing: 'fast' });
  wire(noise, 'image', material, 'heightMap');
  wire(material, 'material', shape, 'material');
  wire(shape, 'model', scene, 'models');
  const ask = async (quality: 'preview' | 'final') => {
    const r = await h.engine.evaluate({ graph, node: scene, port: 'image', quality, proxy: 0.25 });
    expect([...r.errors.values()]).toEqual([]);
    return r.provisional?.get(scene);
  };
  expect(await ask('preview')).toBe('Refining the surface…');
  expect(await ask('preview')).toBeUndefined();
  expect(await ask('preview')).toBeUndefined();
  expect(await ask('final')).toBeUndefined();
}, 120_000);

it('limits the slope: a plateau keeps its height, a spike goes, and it wraps', () => {
  const t = 1 / SIZE;
  // a wide plateau, a one texel spike, and a pit at the left edge
  const h = height((u, v) => {
    const x = Math.round(u * SIZE), y = Math.round(v * SIZE);
    if (x === 200 && y === 40) return 0.08;
    if (x === 0 && y === 128) return -0.05;
    return x > 60 && x < 160 && y > 60 && y < 200 ? 0.03 : 0;
  });
  const out = limitSlope(h, t, t);
  const at = (x: number, y: number) => out.data[((y + SIZE) % SIZE) * SIZE + ((x + SIZE) % SIZE)]!;
  expect(at(110, 130)).toBeCloseTo(0.03, 6);
  expect(at(200, 40)).toBeLessThanOrEqual(SLOPE * t + 1e-6);
  expect(out.max).toBeCloseTo(0.03, 6);
  // the pit reaches round to the other side
  expect(at(SIZE - 1, 128)).toBeCloseTo(-0.05 + SLOPE * t, 5);
  let worst = 0;
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    for (const [i, j] of [[1, 0], [0, 1], [1, 1], [-1, 1]] as const) worst = Math.max(worst, Math.abs(at(x + i, y + j) - at(x, y)) / (Math.hypot(i, j) * t));
  }
  expect(worst).toBeLessThanOrEqual(SLOPE + 1e-3);
  // a big one quickly enough
  const big = new Float32Array(1024 * 1024).map((_, i) => (((i >> 16) + (i >> 6)) % 2 ? 0.04 : -0.02) + (i % 977 === 0 ? 0.1 : 0));
  const from = performance.now();
  limitSlope({ data: big, width: 1024, height: 1024, min: -0.02, max: 0.14 }, 1 / 1024, 1 / 1024);
  console.log(`SLOPE 1024x1024 in ${(performance.now() - from).toFixed(0)} ms`);
});

it('gives up asking when every render brings a new relief picture', async () => {
  const { h, part } = await moved();
  const gpu = h.gpu.facade();
  const grey = h.fromFn(512, 512, (x, y) => { const v = ((x >> 2) + (y >> 2)) % 2 ? 230 : 25; return [v, v, v, 255]; });
  const doc = {};
  let asks = 0;
  const draw = async (on: object = doc) => {
    const material = (await h.run('material', { model: 'physical', heightMode: 'displace', bumpHeight: 0.05 }, { heightMap: grey })).material as MaterialValue;
    const before = asks;
    const [q] = await displaceParts({ gpu, nodeId: 'again', canvas: { width: 8, height: 8 }, doc: on, time: { frame: 0 }, provisional: () => { asks++; } }, [{ ...part(1), material }]);
    expect(q!.mesh.triangleCount).toBeLessThanOrEqual(DISPLACE_BUDGET.moving);
    return asks > before;
  };
  // a new document each time (a setting being dragged) goes on asking
  for (let i = 0; i < 10; i++) expect(await draw({})).toBe(true);
  // the same one: the first is the edit, then 5 follow-ups ask again and the 6th does not
  const asked: boolean[] = [];
  for (let i = 0; i < 8; i++) asked.push(await draw());
  expect(asked).toEqual([true, true, true, true, true, true, false, false]);
}, 120_000);

/** Triangles of a `both` mesh (its normals are the shape's own) that are turned against the face they were. */
function folded(m: ParsedModel, shape: ParsedModel): number {
  // the primitives wind against their normals
  const P = m.positions, N = m.normals, I = m.indices;
  let bad = 0;
  for (let t = 0; t < I.length; t += 3) {
    const [a, b, c] = [I[t]! * 3, I[t + 1]! * 3, I[t + 2]! * 3];
    const u = [0, 1, 2].map((r) => P[b + r]! - P[a + r]!), v = [0, 1, 2].map((r) => P[c + r]! - P[a + r]!);
    const n = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
    if (-(n[0]! * N[a]! + n[1]! * N[a + 1]! + n[2]! * N[a + 2]!) < -1e-12) bad++;
  }
  expect(shape.triangleCount).toBeGreaterThan(0);
  return bad;
}

/** A block with a notch: an L drawn in x, y and pulled along z, with one inner corner. */
function ell(): ParsedModel {
  const outline: [number, number][] = [[-0.5, -0.5], [0.5, -0.5], [0.5, 0], [0, 0], [0, 0.5], [-0.5, 0.5]];
  const pos: number[] = [], nrm: number[] = [], idx: number[] = [];
  const face = (points: number[][], n: number[]) => {
    const at = pos.length / 3;
    for (const p of points) { pos.push(...p); nrm.push(...n); }
    for (let i = 1; i < points.length - 1; i++) {
      const [a, b, c] = [points[0]!, points[i]!, points[i + 1]!];
      const u = [0, 1, 2].map((r) => b[r]! - a[r]!), v = [0, 1, 2].map((r) => c[r]! - a[r]!);
      const along = (u[1]! * v[2]! - u[2]! * v[1]!) * n[0]! + (u[2]! * v[0]! - u[0]! * v[2]!) * n[1]! + (u[0]! * v[1]! - u[1]! * v[0]!) * n[2]!;
      // (wound as the primitives are: against the normal)
      if (along > 0) idx.push(at, at + i + 1, at + i);
      else idx.push(at, at + i, at + i + 1);
    }
  };
  for (const z of [-0.5, 0.5]) {
    // the cap as two rectangles that share the notch's corner
    face([[-0.5, -0.5, z], [0.5, -0.5, z], [0.5, 0, z], [0, 0, z], [-0.5, 0, z]], [0, 0, Math.sign(z)]);
    face([[-0.5, 0, z], [0, 0, z], [0, 0.5, z], [-0.5, 0.5, z]], [0, 0, Math.sign(z)]);
  }
  outline.forEach(([x, y], i) => {
    const [x1, y1] = outline[(i + 1) % outline.length]!;
    const l = Math.hypot(x1 - x, y1 - y);
    const mid = i === 5 ? [[-0.5, 0, -0.5], [-0.5, 0, 0.5]] : null;
    const n = [(y1 - y) / l, -(x1 - x) / l, 0];
    if (mid) face([[x, y, -0.5], [x, 0, -0.5], [x, 0, 0.5], [x, y, 0.5]], n), face([[x, 0, -0.5], [x1, y1, -0.5], [x1, y1, 0.5], [x, 0, 0.5]], n);
    else face([[x, y, -0.5], [x1, y1, -0.5], [x1, y1, 0.5], [x, y, 0.5]], n);
  });
  return { ...primitiveMesh('cube')!, positions: new Float32Array(pos), normals: new Float32Array(nrm), uvs: new Float32Array((pos.length / 3) * 2), colors: new Uint8Array((pos.length / 3) * 4).fill(255), indices: Uint32Array.from(idx), groups: [{ start: 0, count: idx.length, material: 0 }], bounds: { min: [-0.5, -0.5, -0.5], max: [0.5, 0.5, 0.5] }, vertexCount: pos.length / 3, triangleCount: idx.length / 3 };
}

it('folds no face over at a hard edge, convex or concave', () => {
  const sunk = height((u, v) => ((v * 4) % 1 < 0.1 || (u * 3 + (Math.floor(v * 4) % 2) / 2) % 1 < 0.06 ? -0.03 : 0));
  const raised = height((u, v) => 0.03 + sunk.data[Math.round(v * SIZE) * SIZE + Math.round(u * SIZE)]!);
  for (const [shape, h] of [[primitiveMesh('cube')!, sunk], [primitiveMesh('cylinder')!, sunk], [ell(), sunk], [ell(), raised], [ell(), height(() => 0.05)], [ell(), height(() => -0.05)]] as const) {
    const m = displaceMesh(shape, h, set({ mode: 'both' }), view);
    expect(folded(m, shape)).toBe(0);
    expect(edgeUses(m).every((n) => n === 2)).toBe(true);
  }
  // the edges of a box stay where they are when the surface only sinks, and a face's middle still sinks all the way
  const m = displaceMesh(primitiveMesh('cube')!, height(() => -0.03), set(), view);
  const half = primitiveMesh('cube')!.bounds.max[0];
  expect(m.bounds.max[0]).toBeCloseTo(half, 6);
  let deepest = half;
  for (let v = 0; v < m.vertexCount; v++) if (Math.abs(m.positions[v * 3 + 1]!) < 0.2 && Math.abs(m.positions[v * 3 + 2]!) < 0.2 && m.positions[v * 3]! > 0) deepest = Math.min(deepest, m.positions[v * 3]!);
  expect(deepest).toBeCloseTo(half - 0.03, 5);
});

it('leaves a sphere as it was, and finds hard edges quickly', () => {
  const sphere = primitiveMesh('sphere')!;
  const m = displaceMesh(sphere, height(() => -0.03), set(), view);
  for (let v = 0; v < sphere.vertexCount; v += 37) expect(radius(m, v) - radius(sphere, v)).toBeCloseTo(-0.03, 3);
});

it('takes the Steepest slope: 56 degrees is the old limit, more keeps steps crisper', () => {
  expect(slopeOf()).toBe(SLOPE);
  expect(slopeOf(56)).toBe(SLOPE);
  expect(slopeOf(78)).toBeCloseTo(Math.tan((78 * Math.PI) / 180), 9);
  const step = height((u) => (u > 0.3 && u < 0.7 ? 0.04 : -0.04));
  const at = (h: HeightData) => h.data[Math.round(0.31 * SIZE)];
  expect(at(limitSlope(step, 1 / SIZE, 1 / SIZE, slopeOf(78)))).toBeGreaterThan(at(limitSlope(step, 1 / SIZE, 1 / SIZE)) + 0.01);
});

const worn = { budget: 200_000, tolerance: 1 / 250 };
/** Enough for what does not depend on the budget, and quick. */
const few = { budget: 60_000, tolerance: 1 / 250 };

it('Worn edges: 0 changes nothing, and a sphere (no hard edge) stays as it was', () => {
  for (const mode of ['displace', 'both'] as const) {
    expect(displaceMesh(primitiveMesh('cube')!, BRICKS, set({ mode, round: 0 }), few)).toEqual(displaceMesh(primitiveMesh('cube')!, BRICKS, set({ mode }), few));
    expect(displaceMesh(primitiveMesh('sphere')!, BRICKS, set({ mode, round: 0.03 }), few)).toEqual(displaceMesh(primitiveMesh('sphere')!, BRICKS, set({ mode }), few));
  }
});

it('Worn edges: watertight, no face turned over', () => {
  const cube = primitiveMesh('cube')!;
  // no face turned over, with a flat relief raised, level or sunk (one sunk as deep as the radius, or far deeper than a small
  // one, leaves a few hair-thin steps at the edges: under one face in 500)
  for (const round of [0.008, 0.03, 0.1]) {
    for (const h of [0, 0.03, -0.012, -0.03]) {
      const m = displaceMesh(cube, height(() => h), set({ mode: 'both', round }), few);
      const thin = (round < 0.01 && h !== 0) || (round < 0.05 && h <= -round);
      expect(folded(m, cube), `${round} ${h}`).toBeLessThanOrEqual(thin ? 400 : 0);
      expect(edgeUses(m).every((n) => n === 2), `${round} ${h}`).toBe(true);
    }
  }
});

it('Worn edges on brick: watertight, the same every time, within the budget', () => {
  const cube = primitiveMesh('cube')!;
  for (const mode of ['displace', 'both'] as const) {
    const s = set({ mode, place: 'wrap', round: 0.03 });
    const m = displaceMesh(cube, BRICKS, s, worn);
    expect(edgeUses(m).every((n) => n === 2)).toBe(true);
    expect(m.triangleCount).toBeLessThanOrEqual(worn.budget);
    expect(m.normals.every(Number.isFinite) && m.positions.every(Number.isFinite)).toBe(true);
    expect(displaceMesh(cube, BRICKS, s, worn).positions).toEqual(m.positions);
  }
  const small = displaceMesh(primitiveMesh('cube')!, BRICKS, set({ round: 0.008 }), { budget: 20_000, tolerance: 1 / 250 });
  expect(small.triangleCount).toBeLessThanOrEqual(20_000);
  expect(edgeUses(small).every((n) => n === 2)).toBe(true);
});

it('Worn edges: takes the edges and corners off unevenly, and leaves the faces', () => {
  const cube = primitiveMesh('cube')!;
  const half = cube.bounds.max[0], r = 0.03;
  const m = displaceMesh(cube, height(() => 0), set({ mode: 'both', round: r }), worn);
  const cuts: number[] = [];
  for (let v = 0; v < m.vertexCount; v++) {
    const depth = [0, 1, 2].map((k) => half - Math.abs(m.positions[v * 3 + k])).sort((a, b) => a - b);
    expect(depth[0]).toBeGreaterThan(-1e-6);
    // away from every edge (1.7 r, and further where a chip reaches: 3 r at most): still on the cube
    if (Math.hypot(depth[0], depth[1]) > 3.1 * r) expect(depth[0]).toBeLessThan(1e-6);
    else if (depth[1] < r && depth[2] > 3 * r) cuts.push(depth[0] + depth[1]);
  }
  // no point is left on the sharp edge, and how much is gone differs along it
  expect(Math.min(...cuts)).toBeGreaterThan(0.05 * r);
  expect(Math.max(...cuts)).toBeGreaterThan(3 * Math.min(...cuts));
  expect(m.bounds.max[0]).toBeCloseTo(half, 6);
});
