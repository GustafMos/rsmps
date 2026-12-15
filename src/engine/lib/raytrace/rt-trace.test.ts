import { describe, expect, it } from 'vitest';
import { testGpu } from '../../testing';
import type { NodeGpu } from '../../types';
import type { ModelPart } from '../../types';
import { DEFAULT_MATERIAL, type ParsedModel } from '../gen-model';
import { toHalf } from '../sky';
import { resolveAndDenoise } from './rt-denoise';
import { RT_INST_FLAT, RT_INST_UNLIT, RT_MAT_EMISSIVE, RT_MAT_PBR, RT_TILE_START } from './rt-layout';
import { packScene } from './rt-scene';
import { createAccum, destroyAccum, destroyScene, tracePasses, uploadScene } from './rt-trace';
import { boxTris, bruteForce, floorTris, packBvhScene, packTestScene, pixelRay, readAccum, readGuide, sphereTris, testFrame, type TestPart } from './rt-testutil';

const gpuOf = async (): Promise<NodeGpu> => (await testGpu()).facade();
const bitsEqual = (a: Float32Array, b: Float32Array) => {
  if (a.length !== b.length) return false;
  const x = new Uint32Array(a.buffer), y = new Uint32Array(b.buffer);
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false;
  return true;
};
type V3Tris = ReturnType<typeof floorTris>;
function soupMesh(seed: number, n: number): ParsedModel {
  let st = seed >>> 0;
  const r = () => ((st = (Math.imul(st, 1664525) + 1013904223) >>> 0) / 4294967296);
  const positions = new Float32Array(n * 9);
  const indices = new Uint32Array(n * 3);
  for (let t = 0; t < n; t++) {
    const c = [r() - 0.5, r() - 0.5, r() - 0.5];
    for (let k = 0; k < 3; k++) { for (let q = 0; q < 3; q++) positions[t * 9 + k * 3 + q] = c[q] + (r() - 0.5) * 0.1; indices[t * 3 + k] = t * 3 + k; }
  }
  const normals = new Float32Array(n * 9);
  for (let i = 0; i < n * 3; i++) normals[i * 3 + 1] = 1;
  return { positions, normals, uvs: new Float32Array(n * 6), colors: new Uint8Array(n * 12).fill(255), indices, groups: [], materials: [{ ...DEFAULT_MATERIAL }], bounds: { min: [-1, -1, -1], max: [1, 1, 1] }, vertexCount: n * 3, triangleCount: n, hasUVs: false, hasColors: false, notes: [] };
}
const mat4 = (s: number, x: number, y: number, z: number) => [s, 0, 0, 0, 0, s, 0, 0, 0, 0, s, 0, x, y, z, 1];
const finite = (a: Float32Array) => a.every((v) => Number.isFinite(v));

const topDown = (size: number) => ({ projection: 'orthographic' as const, fov: 40, orthoSize: size, position: [0, 10, 0] as [number, number, number], target: [0, 0, 0] as [number, number, number], roll: 0, shift: [0, 0] as [number, number] });
/** Pixel of a floor point seen by topDown(size) in a square picture (screen right = +x, screen up = +z). */
const floorPx = (x: number, z: number, size: number, W: number) => [Math.floor((x / size + 0.5) * W), Math.floor((0.5 - z / size) * W)] as const;

async function render(parts: TestPart[], W: number, H: number, over: Parameters<typeof testFrame>[2], passes: number, opts?: { tile?: number }) {
  const gpu = await gpuOf();
  const scene = uploadScene(gpu, packTestScene(parts));
  const accum = createAccum(gpu, W, H);
  const frame = testFrame(W, H, over);
  const done = await tracePasses(gpu, scene, frame, accum, 0, passes, 0, opts);
  const sum = await readAccum(gpu, accum);
  const nd = await readGuide(gpu, accum.normalDepth, W, H);
  const alb = await readGuide(gpu, accum.albedo, W, H);
  const out = { gpu, scene, accum, sum, nd, alb, done, mean: (x: number, y: number, c = 0) => sum[(y * W + x) * 4 + c] / passes };
  return out;
}
const free = (r: { gpu: NodeGpu; scene: Parameters<typeof destroyScene>[1]; accum: Parameters<typeof destroyAccum>[1] }) => { destroyScene(r.gpu, r.scene); destroyAccum(r.gpu, r.accum); };

const world = (): TestPart[] => [
  { tris: floorTris(3), color: [0.7, 0.7, 0.7] },
  { tris: boxTris([-0.5, 0, -0.5], [0.5, 1, 0.5]), color: [0.8, 0.2, 0.2], pos: [0.6, 0, 0] },
  { tris: sphereTris(0.5), color: [0.2, 0.6, 0.9], pos: [-1, 0.5, 0.3], scale: 1.1, normalAt: (p) => p },
];

describe('rt-trace (GPU)', () => {
  it('first-hit depth, normal and coverage equal a brute-force CPU trace per pixel', async () => {
    const W = 64, H = 36, parts = world();
    const r = await render(parts, W, H, {}, 1);
    let bad = 0, hits = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const ray = pixelRay(testFrame(W, H), x, y);
      const b = bruteForce(parts, ray.o, ray.d);
      const i = (y * W + x) * 4;
      const t = r.nd[i + 3], cov = r.alb[i + 3];
      if (!b) { if (cov !== 0 || t !== 0) { bad++; if (process.env.RT_DEBUG) console.log('BADMISS', x, y, t, cov); } continue; }
      hits++;
      const okT = Math.abs(t - b.t) <= 2e-3 * b.t + 1e-3;
      // flat faces: the guide normal is the face normal facing the ray
      const flat = parts[b.part].normalAt === undefined;
      const okN = !flat || (Math.abs(r.nd[i] - b.n[0]) < 2e-3 && Math.abs(r.nd[i + 1] - b.n[1]) < 2e-3 && Math.abs(r.nd[i + 2] - b.n[2]) < 2e-3);
      if (cov !== 1 || !okT || !okN) { bad++; if (process.env.RT_DEBUG) console.log('BAD', x, y, 'gpu', t, cov, 'cpu', b.t, 'tri', b.tri, JSON.stringify(parts[b.part].tris[b.tri]), okT, okN); }
    }
    expect(hits).toBeGreaterThan(W * H * 0.5);
    expect(bad / (W * H)).toBeLessThan(0.005);
    free(r);
  });

  it('is deterministic: 8 passes in one call, 8 calls of 1 pass and two tile sizes give identical bits', async () => {
    const W = 48, H = 30, parts = world();
    const over = { sun: { dir: [0.4, 1, 0.3] as [number, number, number], color: [1, 1, 1] as [number, number, number], radius: 0.03 }, sky: { texture: null, strength: 1, turn: 0, even: [0.3, 0.4, 0.5] as [number, number, number], showBehind: true } };
    const a = await render(parts, W, H, over, 8);
    const gpu = a.gpu;
    const frame = testFrame(W, H, over);
    const b = createAccum(gpu, W, H);
    for (let p = 0; p < 8; p++) await tracePasses(gpu, a.scene, frame, b, p, 1, 0);
    const sb = await readAccum(gpu, b);
    const c = await render(parts, W, H, over, 8, { tile: 16 });
    const d = await render(parts, W, H, over, 8, { tile: 40 });
    const e = await render(parts, W, H, over, 8, { tile: 29 });
    expect(finite(a.sum)).toBe(true);
    expect(bitsEqual(a.sum, sb)).toBe(true);
    expect(bitsEqual(a.sum, c.sum)).toBe(true);
    expect(bitsEqual(a.sum, d.sum)).toBe(true);
    expect(bitsEqual(a.sum, e.sum)).toBe(true);
    expect(a.sum.some((v) => v > 0)).toBe(true);
    destroyAccum(gpu, b);
    free(a); free(c); free(d); free(e);
  });

  it('furnace: a ball of colour 0.5 in an even surrounding of 1 reads 0.5', async () => {
    const W = 32, H = 32;
    const parts: TestPart[] = [{ tris: sphereTris(1, 8, 6), color: [0.5, 0.5, 0.5], flags: RT_INST_FLAT }];
    const r = await render(parts, W, H, { camera: { ...topDown(3), position: [0, 0, 6], target: [0, 0, 0] }, sky: { texture: null, strength: 1, turn: 0, even: [1, 1, 1], showBehind: true } }, 64);
    let n = 0, sum = 0;
    for (let y = 12; y < 20; y++) for (let x = 12; x < 20; x++) { sum += r.mean(x, y); n++; }
    expect(Math.abs(sum / n - 0.5)).toBeLessThan(0.01);
    // outside the ball the sky itself is seen
    expect(r.mean(1, 1)).toBeCloseTo(1, 3);
    free(r);
  });

  it('a box shadows the floor', async () => {
    const W = 64, size = 4;
    const parts: TestPart[] = [{ tris: floorTris(5), color: [1, 1, 1] }, { tris: boxTris([-0.5, 0, -0.5], [0.5, 1, 0.5]), color: [1, 1, 1] }];
    const sun = { dir: [0.5, 1, 0] as [number, number, number], color: [1, 1, 1] as [number, number, number], radius: 0.01 };
    const r = await render(parts, W, W, { camera: topDown(size), sun, sky: { texture: null, strength: 1, turn: 0, even: [0, 0, 0], showBehind: false } }, 16);
    const [lx, ly] = floorPx(1.3, 0, size, W), [sx, sy] = floorPx(-0.8, 0, size, W);
    const lit = r.mean(lx, ly), shade = r.mean(sx, sy);
    const cos = 1 / Math.hypot(0.5, 1);
    expect(lit).toBeGreaterThan(cos * 0.9);
    expect(shade).toBeLessThan(lit * 0.1);
    expect(finite(r.sum)).toBe(true);
    free(r);
  });

  it('a glowing box brightens the floor next to it', async () => {
    const W = 64, size = 6;
    const parts: TestPart[] = [
      { tris: floorTris(6), color: [0.8, 0.8, 0.8] },
      { tris: boxTris([-0.2, 0.2, -0.2], [0.2, 0.6, 0.2]), pos: [2, 0, 0], kind: RT_MAT_EMISSIVE, emission: [1, 1, 1], emissionStrength: 6, color: [1, 1, 1] },
    ];
    const r = await render(parts, W, W, { camera: topDown(size), sky: { texture: null, strength: 1, turn: 0, even: [0, 0, 0], showBehind: false } }, 256);
    const [nx, ny] = floorPx(1.4, 0, size, W), [fx, fy] = floorPx(-2.2, 0, size, W);
    const block = (x: number, y: number) => { let t = 0; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) t += r.mean(x + i, y + j); return t / 9; };
    expect(block(nx, ny)).toBeGreaterThan(0.1);
    expect(block(nx, ny)).toBeGreaterThan(block(fx, fy) * 3);
    expect(finite(r.sum)).toBe(true);
    free(r);
  });

  it('a shiny ball mirrors the surrounding and gives no NaN', async () => {
    const W = 32;
    const parts: TestPart[] = [{ tris: sphereTris(1, 8, 6), color: [1, 1, 1], kind: RT_MAT_PBR, roughness: 0.05, metal: 1, normalAt: (p) => p }];
    const r = await render(parts, W, W, { camera: { ...topDown(3), position: [0, 0, 6] }, sky: { texture: null, strength: 1, turn: 0, even: [0.5, 0.5, 0.5], showBehind: true } }, 16);
    expect(finite(r.sum)).toBe(true);
    const c = r.mean(16, 16);
    expect(c).toBeGreaterThan(0.3);
    expect(c).toBeLessThan(0.6);
    free(r);
  });

  it('dispatches the expected number of tiles and honours the budget', async () => {
    const gpu = await gpuOf();
    const scene = uploadScene(gpu, packTestScene([{ tris: floorTris(2) }]));
    const accum = createAccum(gpu, 640, 360);
    const frame = testFrame(640, 360);
    expect(await tracePasses(gpu, scene, frame, accum, 0, 2, 0, { tile: RT_TILE_START })).toBe(2);
    expect(scene.tiles).toBe(2 * 3 * 2);
    const done = await tracePasses(gpu, scene, frame, accum, 0, 50, 1, { tile: 256 });
    expect(done).toBeGreaterThanOrEqual(1);
    expect(done).toBeLessThan(50);
    destroyScene(gpu, scene);
    destroyAccum(gpu, accum);
  });

  it('uploading a changed scene rewrites only the changed ranges', async () => {
    const gpu = await gpuOf();
    const a = packTestScene(world());
    const s1 = uploadScene(gpu, a);
    expect(s1.bytesWritten).toBeGreaterThan(0);
    const moved = packTestScene(world().map((p, i) => (i === 1 ? { ...p, color: [0, 1, 0] as [number, number, number] } : p)));
    const s2 = uploadScene(gpu, moved, s1);
    expect(s2.bytesWritten).toBeGreaterThan(0);
    expect(s2.bytesWritten).toBeLessThan(s1.bytesWritten / 4);
    expect(s2.buffers.tris).toBe(s1.buffers.tris);
    destroyScene(gpu, s2);
  });

  it('a tile edge that changes inside a pass gives the same bits (adaptive tiles)', async () => {
    const W = 96, H = 64, parts = world();
    const over = { sun: { dir: [0.4, 1, 0.3] as [number, number, number], color: [1, 1, 1] as [number, number, number], radius: 0.03 }, sky: { texture: null, strength: 1, turn: 0, even: [0.3, 0.4, 0.5] as [number, number, number], showBehind: true } };
    const a = await render(parts, W, H, over, 4, { tile: 64 });
    // adaptive: starts at 256 and halves / doubles as the timings say; whatever it does, the picture is the same
    const gpu = a.gpu;
    const scene = uploadScene(gpu, packTestScene(parts));
    scene.tile = 16;
    const b = createAccum(gpu, W, H);
    await tracePasses(gpu, scene, testFrame(W, H, over), b, 0, 4, 0);
    expect(bitsEqual(a.sum, await readAccum(gpu, b))).toBe(true);
    expect(scene.lastPassMs).toBeGreaterThan(0);
    expect(scene.lastPassTiles).toBeGreaterThan(0);
    destroyAccum(gpu, b); destroyScene(gpu, scene);
    free(a);
  });

  it('a white unlit ball with no Sky has no dark fringe: colour / alpha stays 1 along the outline, alpha at the edge is between 0 and 1', async () => {
    const G = await testGpu();
    const gpu = G.facade();
    const W = 48, passes = 64;
    const parts: TestPart[] = [{ tris: sphereTris(1, 16, 12), color: [1, 1, 1], flags: RT_INST_UNLIT }];
    const scene = uploadScene(gpu, packTestScene(parts));
    const accum = createAccum(gpu, W, W);
    await tracePasses(gpu, scene, testFrame(W, W, { camera: { ...topDown(3), position: [0, 0, 6] }, sky: { texture: null, strength: 1, turn: 0, even: [0, 0, 0], showBehind: false } }), accum, 0, passes, 0);
    G.begin('rt fringe');
    const { image } = resolveAndDenoise(gpu, { buffer: accum.buffer, cover: accum.cover, width: W, height: W }, { normalDepth: { texture: accum.normalDepth }, albedo: { texture: accum.albedo } }, passes, { sky: false, skyBehind: false });
    const px = await G.read(image, false);
    let edge = 0;
    for (let i = 0; i < W * W; i++) {
      const a = px[i * 4 + 3];
      if (a === 0 || a === 255) continue;
      edge++;
      if (a >= 64) expect(Math.abs(px[i * 4] / a - 1)).toBeLessThan(0.03);
    }
    expect(edge).toBeGreaterThan(20);
    expect(px[(W / 2) * W * 4 + (W / 2) * 4 + 3]).toBe(255);
    expect(px[3]).toBe(0);
    G.end();
    destroyScene(gpu, scene); destroyAccum(gpu, accum);
  });

  it('a textured unlit square reads the picture where expected: with UVs, and without (projected from the axes)', async () => {
    const G = await testGpu();
    const split = G.upload(new Uint8ClampedArray([...new Array(4).fill([255, 0, 0, 255]).flat(), ...new Array(4).fill([0, 0, 255, 255]).flat()]), 8, 1, 1, true); // left half red, right half blue (wide flat parts: a smooth filter blends only at the middle)
    G.retain(split.texture);
    const size = 4, W = 64;
    const sq: V3Tris = floorTris(1, 0);
    const over = { camera: topDown(size), sky: { texture: null, strength: 1, turn: 0, even: [0, 0, 0] as [number, number, number], showBehind: false } };
    // screen right = +x in topDown: u = (x + 1) / 2 puts red on the left, blue on the right
    const withUv = await render([{ tris: sq, color: [1, 1, 1], flags: RT_INST_UNLIT, map: split, uvAt: (p) => [(p[0] + 1) / 2, (p[2] + 1) / 2] }], W, W, over, 4);
    const [lx, ly] = floorPx(-0.5, 0, size, W), [rx, ry] = floorPx(0.5, 0, size, W);
    expect(withUv.mean(lx, ly, 0)).toBeGreaterThan(0.9);
    expect(withUv.mean(lx, ly, 2)).toBeLessThan(0.1);
    expect(withUv.mean(rx, ry, 2)).toBeGreaterThan(0.9);
    expect(withUv.mean(rx, ry, 0)).toBeLessThan(0.1);
    free(withUv);
    // no UVs: one tile per unit of the mesh, so x = -0.75 (u 0.25) is red, -0.25 (u 0.75) blue, 0.25 red, 0.75 blue
    const tri = await render([{ tris: sq, color: [1, 1, 1], flags: RT_INST_UNLIT, map: split }], W, W, over, 4);
    const at = (x: number) => floorPx(x, 0, size, W);
    expect(tri.mean(...at(-0.75), 0)).toBeGreaterThan(0.9);
    expect(tri.mean(...at(-0.25), 2)).toBeGreaterThan(0.9);
    expect(tri.mean(...at(0.25), 0)).toBeGreaterThan(0.9);
    expect(tri.mean(...at(0.75), 2)).toBeGreaterThan(0.9);
    free(tri);
  });

  it('a cut-out square lets the floor behind it be seen and casts a holed shadow', async () => {
    const G = await testGpu();
    // left half: clear (alpha 0); right half: opaque blue
    const pic = G.upload(new Uint8ClampedArray([0, 0, 0, 0, 0, 0, 255, 255]), 2, 1, 1, true);
    G.retain(pic.texture);
    const size = 6, W = 96;
    const parts: TestPart[] = [
      { tris: floorTris(5), color: [0.8, 0.8, 0.8] },
      { tris: floorTris(0.5, 1), color: [1, 1, 1], map: pic, uvAt: (p) => [p[0] + 0.5, p[2] + 0.5], cutoff: 0.5, doubleSided: true },
    ];
    const sun = { dir: [1, 1, 0] as [number, number, number], color: [1, 1, 1] as [number, number, number], radius: 0 };
    const r = await render(parts, W, W, { camera: topDown(size), sun, sky: { texture: null, strength: 1, turn: 0, even: [0, 0, 0], showBehind: false } }, 8);
    const at = (x: number) => floorPx(x, 0, size, W);
    // seen through the clear half: the floor (grey), not the blue square
    expect(r.mean(...at(-0.25), 0)).toBeGreaterThan(0.3);
    // on the opaque half the blue square itself
    expect(r.mean(...at(0.25), 0)).toBeLessThan(0.1);
    expect(r.mean(...at(0.25), 2)).toBeGreaterThan(0.2);
    // shadow of the opaque half lands at x -0.75 (sun from +x, one unit up); the clear half's would land at -1.25: lit
    expect(r.mean(...at(-0.75), 0)).toBeLessThan(0.05);
    expect(r.mean(...at(-1.25), 0)).toBeGreaterThan(0.3);
    free(r);
  });

  it('a Sky picture that is red on one side and blue on the other is mirrored red / blue on the matching sides of a shiny ball', async () => {
    const G = await testGpu();
    const sky = G.alloc(2, 1, 1, 'rgba16float');
    G.retain(sky.texture);
    G.device.queue.writeTexture({ texture: sky.texture }, new Uint16Array([toHalf(1), toHalf(0), toHalf(0), toHalf(1), toHalf(0), toHalf(0), toHalf(1), toHalf(1)]), { bytesPerRow: 16 }, [2, 1]);
    const W = 48;
    const parts: TestPart[] = [{ tris: sphereTris(1, 16, 12), color: [1, 1, 1], kind: RT_MAT_PBR, roughness: 0.03, metal: 1, normalAt: (p) => p }];
    const r = await render(parts, W, W, { camera: { projection: 'perspective', fov: 30, orthoSize: 4, position: [0, 0, 8], target: [0, 0, 0], roll: 0, shift: [0, 0] }, sky: { texture: sky.texture, strength: 1, turn: 0, even: [0, 0, 0], showBehind: true } }, 16);
    // the camera looks along -z with screen right = -x: the right edge of the ball reflects the -x side (u 0.25 = red), the left edge +x (blue)
    const rightRed = r.mean(W / 2 + 8, W / 2, 0), rightBlue = r.mean(W / 2 + 8, W / 2, 2);
    const leftRed = r.mean(W / 2 - 8, W / 2, 0), leftBlue = r.mean(W / 2 - 8, W / 2, 2);
    expect(rightRed).toBeGreaterThan(rightBlue * 2);
    expect(leftBlue).toBeGreaterThan(leftRed * 2);
    free(r);
  });

  it('moving one part of a two-mesh scene writes less than 4 KB to the graphics card and allocates no new tris', async () => {
    const gpu = await gpuOf();
    const m1 = soupMesh(1, 400), m2 = soupMesh(2, 400);
    const at = (x: number): ModelPart[] => [{ mesh: m1, matrix: mat4(1, 0, 0, 0) }, { mesh: m2, matrix: mat4(1, x, 0, 0) }];
    const a = packScene(at(0));
    const s1 = uploadScene(gpu, a);
    expect(s1.bytesWritten).toBeGreaterThan(40_000);
    const b = packScene(at(0.5), {}, a);
    expect(b.tris).toBe(a.tris);
    expect(b.attrs).toBe(a.attrs);
    expect(b.key).not.toBe(a.key);
    const s2 = uploadScene(gpu, b, s1);
    expect(s2.bytesWritten).toBeGreaterThan(0);
    expect(s2.bytesWritten).toBeLessThan(4096);
    expect(s2.buffers.tris).toBe(s1.buffers.tris);
    destroyScene(gpu, s2);
  });

  it('measures ms per pass for 100,000 triangles', async () => {
    const gpu = await gpuOf();
    const packed = packBvhScene(100_000);
    const scene = uploadScene(gpu, packed);
    const out: string[] = [];
    for (const [W, H] of [[640, 360], [1920, 1080]] as const) {
      const accum = createAccum(gpu, W, H);
      const frame = testFrame(W, H, { camera: { projection: 'perspective', fov: 50, orthoSize: 4, position: [0, 1.2, 4], target: [0, 0.6, 0], roll: 0, shift: [0, 0] }, sun: { dir: [0.4, 1, 0.3], color: [1, 1, 1], radius: 0.03 }, sky: { texture: null, strength: 1, turn: 0, even: [0.4, 0.5, 0.6], showBehind: true } });
      await tracePasses(gpu, scene, frame, accum, 0, 1, 0); // warm up (pipeline)
      const t0 = performance.now();
      const n = W > 1000 ? 2 : 4;
      await tracePasses(gpu, scene, frame, accum, 1, n, 0);
      const ms = (performance.now() - t0) / n;
      out.push(`${W}x${H}: ${ms.toFixed(1)} ms/pass (tile ${scene.tile})`);
      const sum = await readAccum(gpu, accum);
      expect(finite(sum)).toBe(true);
      destroyAccum(gpu, accum);
    }
    const info = (gpu.device as unknown as { adapterInfo?: Record<string, string> }).adapterInfo;
    console.log(`BENCH 100k triangles: ${out.join('; ')}; adapter ${info ? `${info.vendor} ${info.architecture} ${info.description}` : 'unknown'}`);
    destroyScene(gpu, scene);
  }, 300_000);
});
