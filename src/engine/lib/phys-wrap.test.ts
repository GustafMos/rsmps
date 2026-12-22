/** Texture placed by "Wrapped box": the pictures turn the upright corners (lib/mesh-displace.ts `placement`, lib/gen-phys-maps.ts, rt-wgsl). */
import { expect, it } from 'vitest';
import { harness } from '../testing';
import { createGraph } from '../graph';
import { placement, displaceMesh, type DisplaceSettings, type HeightData } from './mesh-displace';
import { PH_WRAP_VARS, PH_WRAP_WGSL, physMapsWgsl, wrapBounds } from './gen-phys-maps';
import { PHYS_DEFAULTS, physPlaceCode } from './gen-physical';
import { rtPipeline } from './raytrace/rt-trace';
import { primitiveMesh } from './primitive-mesh';
import type { Edge, GraphDoc, ImageValue, NodeInstance } from '../types';

const set = (more: Partial<DisplaceSettings> = {}): DisplaceSettings => ({ mode: 'displace', scale: 0.7, offset: [0.1, -0.2], turn: 0, place: 'wrap', grain: 'x', frame: 'scene', size: [1, 1, 1], ...more });
/** A box in mesh units, well off the part's origin. */
const BOXES = [
  { min: [-0.5, -0.5, -0.5], max: [0.5, 0.5, 0.5] },
  { min: [-0.2, 0.1, -0.9], max: [1.4, 0.7, -0.1] },
  { min: [-1.1, -0.3, 0.2], max: [-0.4, 1.9, 1.5] },
];
const SIZES: [number, number, number][] = [[1, 1, 1], [1.6, 1.6, 1.6], [2, 0.5, 1.3]];

type At = ReturnType<typeof placement>;
/** The picture coordinates at a point of the face seen along `axis`, facing `sign`. */
function on(at: At, axis: number, sign: number, p: number[]): [number, number] {
  at.facing(axis === 0 ? sign : 0, axis === 1 ? sign : 0, axis === 2 ? sign : 0);
  return [at.u(axis, p[0], p[1], p[2], 0, 0), at.v(axis, p[0], p[1], p[2], 0, 0)];
}
/** How far apart two picture coordinates are, round the tile. */
const apart = (a: [number, number], b: [number, number]) => Math.max(...[0, 1].map((i) => Math.abs(a[i] - b[i] - Math.round(a[i] - b[i]))));

it('gives the same place in the pictures on both sides of every upright edge', () => {
  let closed = 0, open = 0;
  for (const box of BOXES) for (const size of SIZES) for (const grain of ['x', 'y', 'z'] as const) for (const turn of [0, Math.PI / 2, 0.3]) for (const frame of ['scene', 'object'] as const) {
    const s = set({ size, grain, turn, frame });
    const at = placement(s, false, wrapBounds({ bounds: box }));
    const [x0, y0, z0] = box.min, [x1, y1, z1] = box.max;
    const units = frame === 'object' ? [1, 1, 1] : size;
    const copies = 2 * ((x1 - x0) * units[0] + (z1 - z0) * units[2]) * s.scale;
    const whole = Math.round(copies);
    const closes = turn !== 0.3 && whole >= 1 && Math.abs(whole / copies - 1) <= 0.13;
    for (const y of [y0, y0 + (y1 - y0) * 0.37, y1]) {
      // front / right, right / back, front / left
      expect(apart(on(at, 2, -1, [x1, y, z0]), on(at, 0, 1, [x1, y, z0]))).toBeLessThan(1e-9);
      expect(apart(on(at, 0, 1, [x1, y, z1]), on(at, 2, 1, [x1, y, z1]))).toBeLessThan(1e-9);
      expect(apart(on(at, 2, -1, [x0, y, z0]), on(at, 0, -1, [x0, y, z0]))).toBeLessThan(1e-9);
      const seam = apart(on(at, 2, 1, [x0, y, z1]), on(at, 0, -1, [x0, y, z1]));
      if (closes) expect(seam).toBeLessThan(1e-9);
    }
    if (closes) closed++; else open++;
    // the top and the bottom go on from the front's edges
    expect(apart(on(at, 2, -1, [(x0 + x1) / 2 + 0.11, y1, z0]), on(at, 1, 1, [(x0 + x1) / 2 + 0.11, y1, z0]))).toBeLessThan(1e-9);
    expect(apart(on(at, 2, -1, [(x0 + x1) / 2 + 0.11, y0, z0]), on(at, 1, -1, [(x0 + x1) / 2 + 0.11, y0, z0]))).toBeLessThan(1e-9);
  }
  expect(closed).toBeGreaterThan(20);
  expect(open).toBeGreaterThan(20);
});

it('leaves Box as it was, and is Box where the bounds are not known', () => {
  const box = wrapBounds({ bounds: BOXES[1] });
  const p = [0.3, 0.4, -0.5];
  for (const [at, plain] of [
    [placement(set({ place: 'box' }), false, box), placement(set({ place: 'box' }), false)],
    [placement(set(), false), placement(set({ place: 'box' }), false)],
    [placement(set(), false, wrapBounds({ bounds: BOXES[1], liveKey: 'cloth' })), placement(set({ place: 'box' }), false)],
  ]) for (const axis of [0, 1, 2]) for (const sign of [1, -1]) expect(on(at, axis, sign, p)).toEqual(on(plain, axis, sign, p));
});

it('keeps a displaced box closed', () => {
  const data = new Float32Array(256 * 256).map((_, i) => ((i % 256) % 64 < 8 || (i >> 8) % 64 < 8 ? -0.03 : 0.03));
  const h: HeightData = { data, width: 256, height: 256, min: -0.03, max: 0.03 };
  const cube = primitiveMesh('cube')!;
  const m = displaceMesh(cube, h, set({ mode: 'both' }), { budget: 40_000, tolerance: 1 / 250 });
  expect(m.placeBounds).toEqual(cube.bounds);
  const key = (v: number) => [0, 1, 2].map((r) => Math.round(m.positions[v * 3 + r] * 1e5)).join();
  const uses = new Map<string, number>();
  for (let t = 0; t < m.indices.length; t += 3) for (let e = 0; e < 3; e++) {
    const k = [key(m.indices[t + e]), key(m.indices[t + ((e + 1) % 3)])].sort().join('_');
    uses.set(k, (uses.get(k) ?? 0) + 1);
  }
  expect([...uses.values()].filter((n) => n !== 2).length).toBe(0);
});

it('puts the pictures in the shader where the processor does', async () => {
  const { gpu } = await harness();
  const size: [number, number, number] = [1.6, 0.9, 1.2];
  const bounds = wrapBounds({ bounds: BOXES[1] });
  // a point on each side, the top and the bottom, and one on a rounded corner
  const points: [number[], number[]][] = [
    [[0.3, 0.3, -1.08], [0, 0, -1]], [[2.24, 0.5, -0.4], [1, 0, 0]], [[0.6, 0.2, -0.12], [0, 0, 1]], [[-0.32, 0.4, -0.7], [-1, 0, 0]],
    [[0.9, 0.63, -0.5], [0, 1, 0]], [[0.1, 0.09, -0.6], [0, -1, 0]], [[2.0, 0.3, -0.9], [0.7, 0.2, -0.7]],
  ];
  for (const [grain, turn, frame] of [['x', 0, 'scene'], ['y', 90, 'scene'], ['z', 30, 'object'], ['x', 180, 'object']] as const) {
    const s = set({ size, grain, turn: (turn * Math.PI) / 180, frame });
    const at = placement(s, false, bounds);
    const list = (get: (i: number) => number[]) => `array<vec3f, ${points.length}>(${points.map((_, i) => `vec3f(${get(i).join(', ')})`).join(', ')})`;
    const inUnits = points.map(([p]) => (frame === 'object' ? p.map((v, r) => v / size[r]) : p));
    const image = gpu.pass({
      label: 'wrap places', size: { width: points.length, height: 6, unit: 1 },
      uniforms: { mD: [s.scale, ...s.offset, 0], ph6: [0, 0, s.turn, physPlaceCode({ ...PHYS_DEFAULTS, mapPlace: 'wrap', mapGrain: grain, mapFrame: frame })], t0: [1, 0, 0], t1: [0, 1, 0], t2: [0, 0, 1], bA: bounds.slice(0, 4), bB: bounds.slice(4) },
      wgsl: `var<private> gFoot: f32;
${PH_WRAP_VARS}
${PH_WRAP_WGSL}
${physMapsWgsl(false, false)}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  var P = ${list((i) => inUnits[i])};
  var N = ${list((i) => points[i][1])};
  gWrapA = u.bA; gWrapB = u.bB; gWrapSize = vec3f(${(frame === 'object' ? [1, 1, 1] : size).map((v) => v.toFixed(3)).join(', ')});
  phPlace(P[i32(px.x)], N[i32(px.x)]);
  let T = gTap[i32(px.y) / 2];
  let v = select(T.uv.x, T.uv.y, i32(px.y) % 2 == 1);
  let q = floor(fract(v) * 65535.0 + 0.5);
  return vec4f(floor(q / 256.0) / 255.0, (q - floor(q / 256.0) * 256.0) / 255.0, step(1e-6, T.w), 1.0);
}`,
    });
    const d = await gpu.read(image, false);
    points.forEach(([, n], i) => {
      at.facing(n[0], n[1], n[2]);
      for (let axis = 0; axis < 3; axis++) {
        if (!(at.weight[axis] > 0)) continue;
        const p = inUnits[i].map((v) => v);
        // (placement takes mesh units: it applies the part's size itself)
        const mesh = frame === 'object' ? p : p.map((v, r) => v / size[r]);
        for (const [row, want] of [[0, at.u(axis, mesh[0], mesh[1], mesh[2], 0, 0)], [1, at.v(axis, mesh[0], mesh[1], mesh[2], 0, 0)]]) {
          const o = ((axis * 2 + row) * points.length + i) * 4;
          const got = (d[o] * 256 + d[o + 1]) / 65535;
          expect(Math.abs(got - want - Math.round(got - want)), `${grain} ${turn} ${frame} point ${i} axis ${axis} ${row}`).toBeLessThan(1e-3);
          expect(d[o + 2]).toBe(255);
        }
      }
    });
  }
});

it('the normal picture and the raytraced one place them alike on a cube', { timeout: 900_000 }, async () => {
  const base = createGraph('t');
  const node = (id: string, type: string, params: Record<string, unknown> = {}): NodeInstance => ({ id, type, x: 0, y: 0, params });
  const wire = (n: number, from: string, to: string): Edge => ({ id: `e${n}`, from: { node: from.split('.')[0], port: from.split('.')[1] }, to: { node: to.split('.')[0], port: to.split('.')[1] } });
  const h = await harness();
  const shot = async (mapPlace: string, rt: boolean): Promise<Uint8ClampedArray> => {
    const nodes = [
      node('t', 'texture-noise', { size: '512', kind: 'cells', scale: 5, contrast: 2, colorA: [0.05, 0.05, 0.05, 1], colorB: [1, 1, 1, 1] }),
      node('m', 'material', { model: 'physical', roughness: 1, specularLevel: 0, mapScale: 0.8, mapPlace }),
      node('o', 'object-3d', { shape: 'cube', objectScale: 1.6, rotX: 0, rotY: 0, rotZ: 0 }),
      node('c', 'camera', { azimuth: 38, elevation: 20, distance: 4.4 }),
      node('s', 'scene-3d', { sun: 0.5, ambient: 0.5, shadows: false, ...(rt ? { raytraced: true, rtViewSamples: 32, rtRenderSamples: 32 } : {}) }),
      node('out', 'image-out'),
    ];
    const edges = [wire(1, 't.image', 'm.colorMap'), wire(2, 'm.material', 'o.material'), wire(3, 'o.model', 's.models'), wire(4, 'c.camera', 's.camera'), wire(5, 's.image', 'out.image')];
    const doc: GraphDoc = { ...base, project: { ...base.project, width: 192, height: 192, loop: false }, nodes, edges };
    for (let i = 0; ; i++) {
      const r = await h.engine.evaluate({ graph: doc, node: 's', port: 'image', quality: 'final' });
      if (r.errors.size) throw new Error([...r.errors.values()].join(';'));
      if (!r.provisional?.size || i > 60) return new Uint8ClampedArray((await h.pixels(r.value as ImageValue)).data);
      await rtPipeline(h.gpu.facade());
    }
  };
  const off = (a: Uint8ClampedArray, b: Uint8ClampedArray) => {
    let sum = 0, n = 0;
    for (let i = 0; i < a.length; i += 4) {
      if (a[i + 3] < 255 || b[i + 3] < 255) continue;
      sum += Math.abs(a[i] - b[i]);
      n++;
    }
    return sum / n;
  };
  const [raster, rt, box] = [await shot('wrap', false), await shot('wrap', true), await shot('box', true)];
  const same = off(raster, rt), other = off(raster, box);
  console.log(`wrap: normal against raytraced ${same.toFixed(1)}, against raytraced Box ${other.toFixed(1)}`);
  expect(same).toBeLessThan(other / 2);
});
