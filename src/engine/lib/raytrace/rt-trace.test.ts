import { beforeAll, describe, expect, it } from 'vitest';
import { testGpu } from '../../testing';
import type { NodeGpu } from '../../types';
import type { ModelPart } from '../../types';
import { DEFAULT_MATERIAL, type ParsedModel } from '../gen-model';
import { toHalf } from '../sky';
import { resolveAndDenoise } from './rt-denoise';
import { RT_INST_CATCHER, RT_INST_FLAT, RT_INST_UNLIT, RT_MAT_EMISSIVE, RT_MAT_GLASS, RT_MAT_MATTE, RT_MAT_PBR, RT_MAT_SOFT } from './rt-layout';
import { packScene } from './rt-scene';
import { createAccum, destroyAccum, destroyScene, skyTable, tracePasses, uploadScene } from './rt-trace';
import { testAtlas, boxTris, bruteForce, floorTris, packBvhScene, packTestScene, pixelRay, readAccum, readCover, readGuide, sphereTris, testFrame, type TestPart } from './rt-testutil';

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
  // The tracer's kernel is built once: about 30 s on a desktop processor, 60 to 120 s on a CI machine. That time belongs to no single test.
  beforeAll(async () => {
    free(await render(world(), 8, 8, {}, 1));
  }, 300_000);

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
    expect(await tracePasses(gpu, scene, frame, accum, 0, 2, 0, { tile: 256 })).toBe(2);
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
    // no UVs, as raster reads it (triplanar, picture scale 0.5: one tile per two units, centred on the scene): left half red, right half blue
    const tri = await render([{ tris: sq, color: [1, 1, 1], flags: RT_INST_UNLIT, map: split }], W, W, over, 4);
    const at = (x: number) => floorPx(x, 0, size, W);
    expect(tri.mean(...at(-0.75), 0)).toBeGreaterThan(0.9);
    expect(tri.mean(...at(-0.25), 0)).toBeGreaterThan(0.9);
    expect(tri.mean(...at(0.25), 2)).toBeGreaterThan(0.9);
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

  // ------------------------------------------------------------------ Brief E: full materials
  type F3 = [number, number, number];
  const redBlueSky = async (G: Awaited<ReturnType<typeof testGpu>>, texels: number) => {
    // red where u < 0.5, blue where u >= 0.5
    const sky = G.alloc(texels, 1, 1, 'rgba16float');
    G.retain(sky.texture);
    const data = new Uint16Array(texels * 4);
    for (let i = 0; i < texels; i++) {
      const red = i < texels / 2;
      data.set([toHalf(red ? 1 : 0), toHalf(0), toHalf(red ? 0 : 1), toHalf(1)], i * 4);
    }
    G.device.queue.writeTexture({ texture: sky.texture }, data, { bytesPerRow: texels * 8 }, [texels, 1]);
    return sky.texture;
  };
  const ballCam = { projection: 'perspective' as const, fov: 30, orthoSize: 4, position: [0, 0, 8] as F3, target: [0, 0, 0] as F3, roll: 0, shift: [0, 0] as [number, number] };
  const noSun = { dir: [0, 1, 0] as F3, color: [0, 0, 0] as F3, radius: 0 };

  it('glass bends what is behind it: a ball swaps the red and blue of the Sky, index 1 does not', async () => {
    const G = await testGpu();
    const sky = await redBlueSky(G, 1024);
    const W = 48;
    const ball = (ior: number): TestPart[] => [{ tris: sphereTris(1, 16, 12), color: [1, 1, 1], kind: RT_MAT_GLASS, roughness: 0.03, ior, normalAt: (p) => p }];
    const over = { camera: ballCam, sky: { texture: sky, strength: 1, turn: 0, even: [0, 0, 0] as F3, showBehind: true } };
    const bent = await render(ball(1.5), W, W, over, 16);
    const flat = await render(ball(1), W, W, over, 16);
    // screen right = -x: the left of the ball looks at +x (u > 0.5, blue) when nothing bends
    expect(flat.mean(W / 2 - 6, W / 2, 2)).toBeGreaterThan(flat.mean(W / 2 - 6, W / 2, 0) * 2);
    expect(flat.mean(W / 2 + 6, W / 2, 0)).toBeGreaterThan(flat.mean(W / 2 + 6, W / 2, 2) * 2);
    expect(bent.mean(W / 2 - 6, W / 2, 0)).toBeGreaterThan(bent.mean(W / 2 - 6, W / 2, 2) * 2);
    expect(bent.mean(W / 2 + 6, W / 2, 2)).toBeGreaterThan(bent.mean(W / 2 + 6, W / 2, 0) * 2);
    free(bent); free(flat);
  });

  it('a green glass slab casts a green shadow: dimmer than outside, but not black', async () => {
    const W = 64, size = 8;
    const parts: TestPart[] = [
      { tris: floorTris(6), color: [1, 1, 1] },
      { tris: boxTris([-1, 2, -1], [1, 2.1, 1]), color: [0.2, 0.7, 0.2], kind: RT_MAT_GLASS, roughness: 0.03, ior: 1 },
    ];
    // the sun stands to +x, one unit up per unit across: the slab's shadow lands on x = -3 .. -1, beside the slab as the camera sees it
    const sun = { dir: [1, 1, 0] as F3, color: [1, 1, 1] as F3, radius: 0 };
    const r = await render(parts, W, W, { camera: topDown(size), sun, sky: { texture: null, strength: 1, turn: 0, even: [0, 0, 0], showBehind: false } }, 8);
    const [sx, sy] = floorPx(-2, 0, size, W), [ox, oy] = floorPx(2.5, 0, size, W);
    const shade = [0, 1, 2].map((c) => r.mean(sx, sy, c)), lit = [0, 1, 2].map((c) => r.mean(ox, oy, c));
    expect(shade[1] / shade[0]).toBeGreaterThan(2);
    const l = (v: number[]) => 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
    expect(l(shade) / l(lit)).toBeGreaterThan(0.2);
    expect(l(shade) / l(lit)).toBeLessThan(0.9);
    free(r);
  });

  it('light through glass is counted once: a floor under clear glass (index 1) reads as the floor without it', async () => {
    const W = 32, size = 4;
    const lum = (r: { mean: (x: number, y: number, c?: number) => number }) => { const [x, y] = floorPx(0.3, 0.2, size, W); return r.mean(x, y); };
    const slab: TestPart = { tris: boxTris([-3, 1, -3], [3, 1.1, 3]), color: [1, 1, 1], kind: RT_MAT_GLASS, roughness: 0.03, ior: 1 };
    const floor: TestPart = { tris: floorTris(6), color: [0.7, 0.7, 0.7] };
    // an even surrounding only
    const sky = { texture: null, strength: 1, turn: 0, even: [1, 1, 1] as F3, showBehind: true };
    const bare = await render([floor], W, W, { camera: topDown(size), sky }, 64);
    const under = await render([floor, slab], W, W, { camera: topDown(size), sky }, 64);
    console.log(`even surrounding: floor ${lum(bare).toFixed(4)}, under the slab ${lum(under).toFixed(4)}`);
    expect(Math.abs(lum(under) / lum(bare) - 1)).toBeLessThan(0.06);
    free(bare); free(under);
    // a large sun and nothing else: the sun is counted by the light ray alone, not again by a bounce that crosses the glass
    const sun = { dir: [0.2, 1, 0.1] as F3, color: [1, 1, 1] as F3, radius: 0.2 };
    const dark = { texture: null, strength: 1, turn: 0, even: [0, 0, 0] as F3, showBehind: false };
    const bare2 = await render([floor], W, W, { camera: topDown(size), sun, sky: dark }, 64);
    const under2 = await render([floor, slab], W, W, { camera: topDown(size), sun, sky: dark }, 64);
    console.log(`sun: floor ${lum(bare2).toFixed(4)}, under the slab ${lum(under2).toFixed(4)} (ratio ${(lum(under2) / lum(bare2)).toFixed(3)})`);
    // the two crossings dim the light a little (0.96 each), never brighten it
    expect(lum(under2) / lum(bare2)).toBeLessThan(1.03);
    expect(lum(under2) / lum(bare2)).toBeGreaterThan(0.85);
    free(bare2); free(under2);
  });

  it('colour that deepens: a thick absorbing slab is darker and bluer than a thin one, and its shadow follows exp(-absorption x thickness)', async () => {
    const W = 32, size = 4;
    const abs: F3 = [1.2, 0.5, 0.1];
    const floor: TestPart = { tris: floorTris(6), color: [1, 1, 1] };
    const slab = (t: number): TestPart => ({ tris: boxTris([-3, 1, -3], [3, 1 + t, 3]), color: [1, 1, 1], kind: RT_MAT_GLASS, roughness: 0.03, ior: 1.33, absorb: abs });
    const sky = { texture: null, strength: 1, turn: 0, even: [1, 1, 1] as F3, showBehind: true };
    const thin = await render([floor, slab(0.2)], W, W, { camera: topDown(size), sky }, 64);
    const thick = await render([floor, slab(1)], W, W, { camera: topDown(size), sky }, 64);
    const [cx, cy] = floorPx(0.3, 0.2, size, W);
    const px = (r: typeof thin) => [0, 1, 2].map((c) => r.mean(cx, cy, c));
    const a = px(thin), b = px(thick);
    console.log(`thin ${a.map((v) => v.toFixed(3))}, thick ${b.map((v) => v.toFixed(3))}`);
    expect(b[1]).toBeLessThan(a[1]);
    expect(b[0]).toBeLessThan(a[0] * 0.8);
    expect(b[2] / b[0]).toBeGreaterThan((a[2] / a[0]) * 1.5);
    free(thin); free(thick);
    // the shadow on the floor: the sun at a slant from +x, the slab's shadow lands beside it as the camera sees it
    const T = 1;
    const sunDir: F3 = [0.3, 1, 0];
    const k = Math.hypot(...sunDir) / sunDir[1]; // the way through the slab is longer by this much
    const sun = { dir: sunDir, color: [1, 1, 1] as F3, radius: 0 };
    const dark = { texture: null, strength: 1, turn: 0, even: [0, 0, 0] as F3, showBehind: false };
    const big: TestPart = { tris: boxTris([-1, 3, -1], [1, 3 + T, 1]), color: [1, 1, 1], kind: RT_MAT_GLASS, roughness: 0.03, ior: 1, absorb: [0.5, 0.5, 0.5] };
    const r = await render([floor, big], W, W, { camera: topDown(size), sun, sky: dark }, 8);
    // the shadow of x in -1..1 at height 3..4 falls on x = -1.9 .. 0.1 .. -1.2 .. (shifted by 0.3 per unit of height): x = -1.5 is inside it, outside the slab's picture
    const [sx, sy] = floorPx(-1.5, 0, size, W), [ox, oy] = floorPx(1.8, 0, size, W);
    const ratio = r.mean(sx, sy) / r.mean(ox, oy);
    const expected = Math.exp(-0.5 * T);
    console.log(`slab shadow ratio ${ratio.toFixed(3)} vs exp(-abs x thickness) ${expected.toFixed(3)} (along the ray ${(Math.exp(-0.5 * T * k) * 0.92).toFixed(3)})`);
    expect(Math.abs(ratio / expected - 1)).toBeLessThan(0.25);
    free(r);
  });

  it('a matte ball inside an absorbing block is tinted by it, and absorption 0 is the same bits as plain glass', async () => {
    const W = 32;
    const sky = { texture: null, strength: 1, turn: 0, even: [1, 1, 1] as F3, showBehind: true };
    const cam = { ...topDown(4) };
    const parts = (absorb?: F3): TestPart[] => [
      { tris: sphereTris(0.5, 12, 8), color: [1, 1, 1], normalAt: (p) => p },
      { tris: boxTris([-2, -2, -2], [2, 2, 2]), color: [1, 1, 1], kind: RT_MAT_GLASS, roughness: 0.03, ior: 1.0, absorb },
    ];
    const clear = await render(parts(), W, W, { camera: cam, sky }, 32);
    const tint = await render(parts([1, 0.3, 0.05]), W, W, { camera: cam, sky }, 32);
    const c = W / 2;
    const rb = (r: typeof clear) => r.mean(c, c, 0) / r.mean(c, c, 2);
    console.log(`ball in clear block r/b ${rb(clear).toFixed(3)}, in absorbing block ${rb(tint).toFixed(3)}`);
    expect(Math.abs(rb(clear) - 1)).toBeLessThan(0.05);
    expect(rb(tint)).toBeLessThan(0.3);
    free(clear); free(tint);
    const plain = await render(parts(), W, W, { camera: cam, sky }, 8);
    const zero = await render(parts([0, 0, 0]), W, W, { camera: cam, sky }, 8);
    expect(bitsEqual(plain.sum, zero.sum)).toBe(true);
    free(plain); free(zero);
  });

  it('furnace: clear glass ball (index 1.5) in an even surrounding of 1 reads 1; a soft ball of 0.5 reads at most 0.51', async () => {
    const W = 32;
    const sky = { texture: null, strength: 1, turn: 0, even: [1, 1, 1] as F3, showBehind: true };
    const block = (r: { mean: (x: number, y: number, c?: number) => number }) => { let t = 0; for (let y = 12; y < 20; y++) for (let x = 12; x < 20; x++) t += r.mean(x, y); return t / 64; };
    const glass = await render([{ tris: sphereTris(1, 16, 12), color: [1, 1, 1], kind: RT_MAT_GLASS, roughness: 0.03, ior: 1.5, normalAt: (p) => p }], W, W, { camera: ballCam, sky }, 64);
    expect(Math.abs(block(glass) - 1)).toBeLessThan(0.03);
    free(glass);
    const soft = await render([{ tris: sphereTris(1, 16, 12), color: [0.5, 0.5, 0.5], kind: RT_MAT_SOFT, softness: 1, shine: [0.5, 0.5, 0.5], normalAt: (p) => p }], W, W, { camera: ballCam, sky }, 64);
    expect(block(soft)).toBeLessThan(0.51);
    expect(block(soft)).toBeGreaterThan(0.2);
    free(soft);
  });

  it('soft with softness 0 is exactly matte; the sun behind a thin soft square shows through on the camera side', async () => {
    const W = 32, over = { camera: topDown(4), sun: { dir: [0.3, 1, 0] as F3, color: [1, 1, 1] as F3, radius: 0.02 }, sky: { texture: null, strength: 1, turn: 0, even: [0.2, 0.2, 0.2] as F3, showBehind: true } };
    const sq = (kind: typeof RT_MAT_MATTE | typeof RT_MAT_SOFT, softness: number): TestPart[] => [{ tris: floorTris(1), color: [0.7, 0.7, 0.7], kind, softness, shine: [1, 0.8, 0.5] }];
    const a = await render(sq(RT_MAT_MATTE, 0), W, W, over, 8);
    const b = await render(sq(RT_MAT_SOFT, 0), W, W, over, 8);
    expect(bitsEqual(a.sum, b.sum)).toBe(true);
    free(a); free(b);
    const behind = { ...over, sun: { dir: [0.3, -1, 0] as F3, color: [1, 1, 1] as F3, radius: 0.02 }, sky: { texture: null, strength: 1, turn: 0, even: [0, 0, 0] as F3, showBehind: false } };
    const matte = await render(sq(RT_MAT_MATTE, 0), W, W, behind, 8);
    const soft = await render(sq(RT_MAT_SOFT, 1), W, W, behind, 8);
    const c = W / 2;
    expect(soft.mean(c, c, 0)).toBeGreaterThan(Math.max(3 * matte.mean(c, c, 0), 0.02));
    expect(soft.mean(c, c, 0)).toBeGreaterThan(soft.mean(c, c, 2)); // the shine-through colour is warm
    free(matte); free(soft);
  });

  it('a normal map tilts the surface like raster (green up), strength 0 changes nothing', async () => {
    const G = await testGpu();
    // one pixel whose normal leans 0.5 along the picture's u (red 191 = +0.498), v flat (green 128)
    const nmap = G.upload(new Uint8ClampedArray([191, 128, 255, 255]), 1, 1, 1, true);
    G.retain(nmap.texture);
    const W = 32, size = 4;
    const sun = { dir: [-0.5, 1, 0] as F3, color: [1, 1, 1] as F3, radius: 0 };
    const over = { camera: topDown(size), sun, sky: { texture: null, strength: 1, turn: 0, even: [0, 0, 0] as F3, showBehind: false } };
    const uvAt = (p: F3): [number, number] => [(p[0] + 1) / 2, (p[2] + 1) / 2];
    const base: TestPart = { tris: floorTris(1), color: [1, 1, 1], uvAt };
    const plain = await render([base], W, W, over, 1);
    const tilted = await render([{ ...base, normalMap: nmap }], W, W, over, 1);
    const off = await render([{ ...base, normalMap: nmap, normalStrength: 0 }], W, W, over, 1);
    const tx = 191 / 255 * 2 - 1, ty = 128 / 255 * 2 - 1, L = [-0.5 / Math.hypot(0.5, 1), 1 / Math.hypot(0.5, 1)];
    const nl = Math.hypot(tx, 1, ty);
    // u grows with +x here, so T = +x; B (green up) points to -v = -z
    const expected = ((tx * L[0] + L[1]) / nl) / L[1];
    const got = tilted.mean(W / 2, W / 2, 0) / plain.mean(W / 2, W / 2, 0);
    expect(Math.abs(got / expected - 1)).toBeLessThan(0.05);
    expect(bitsEqual(plain.sum, off.sum)).toBe(true);
    free(plain); free(tilted); free(off);
  });

  it('a roughness map: the sky edge mirrored in a metal wall is sharp where the map is black and blurred where it is white', async () => {
    const G = await testGpu();
    const sky = await redBlueSky(G, 64);
    const map = G.upload(new Uint8ClampedArray([...new Array(4).fill([0, 0, 0, 255]).flat(), ...new Array(4).fill([255, 255, 255, 255]).flat()]), 8, 1, 1, true);
    G.retain(map.texture);
    const W = 48;
    const wall: TestPart = { tris: boxTris([-3, -3, -0.01], [3, 3, 0]), color: [1, 1, 1], kind: RT_MAT_PBR, metal: 1, roughness: 0.5, roughMap: map, uvAt: (p) => [(p[0] + 3) / 6, (p[1] + 3) / 6] };
    const r = await render([wall], W, W, { camera: ballCam, sky: { texture: sky, strength: 1, turn: 0, even: [0, 0, 0], showBehind: true } }, 64);
    // screen right = -x. World x < 0 (screen right) is black in the map (sharp), x > 0 (screen left) white (blurred); x = +-1.5 is 1.9 sky texels from the edge
    const mix = (x: number) => { const rr = r.mean(x, W / 2, 0), bb = r.mean(x, W / 2, 2); return Math.min(rr, bb) / Math.max(rr, bb, 1e-6); };
    expect(mix(40)).toBeLessThan(0.1);
    expect(mix(8)).toBeGreaterThan(0.3);
    free(r);
  });

  it('an emission map: the floor is brighter beside the half of a part that glows', async () => {
    const G = await testGpu();
    const map = G.upload(new Uint8ClampedArray([...new Array(4).fill([0, 0, 0, 255]).flat(), ...new Array(4).fill([255, 255, 255, 255]).flat()]), 8, 1, 1, true);
    G.retain(map.texture);
    const W = 64, size = 6;
    const parts: TestPart[] = [
      { tris: floorTris(6), color: [0.8, 0.8, 0.8] },
      { tris: boxTris([-0.2, 0.2, -0.2], [0.2, 0.6, 0.2]), pos: [0, 0, 0], emission: [1, 1, 1], emissionStrength: 6, emissionMap: map, color: [1, 1, 1], uvAt: (p) => [(p[0] + 0.2) / 0.4, (p[2] + 0.2) / 0.4] },
    ];
    const r = await render(parts, W, W, { camera: topDown(size), sky: { texture: null, strength: 1, turn: 0, even: [0, 0, 0], showBehind: false } }, 128);
    const block = (x: number, y: number) => { let t = 0; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) t += r.mean(x + i, y + j); return t / 9; };
    const [gx, gy] = floorPx(0.45, 0, size, W), [dx, dy] = floorPx(-0.45, 0, size, W);
    if (process.env.RT_DEBUG) console.log('EMIS', block(gx, gy), block(dx, dy), [8,16,24,28,32,36,40,48,56].map((x) => r.mean(x, 32).toFixed(2)).join(' '));
    expect(block(gx, gy)).toBeGreaterThan(block(dx, dy) * 1.5);
    free(r);
  });

  it('picture scale: doubling it shows twice as many tiles', async () => {
    const G = await testGpu();
    const split = G.upload(new Uint8ClampedArray([...new Array(4).fill([255, 0, 0, 255]).flat(), ...new Array(4).fill([0, 0, 255, 255]).flat()]), 8, 1, 1, true);
    G.retain(split.texture);
    const W = 64, size = 4;
    const over = { camera: topDown(size), sky: { texture: null, strength: 1, turn: 0, even: [0, 0, 0] as F3, showBehind: false } };
    const flips = async (uvScale: number) => {
      const r = await render([{ tris: floorTris(1), color: [1, 1, 1], flags: RT_INST_UNLIT, map: split, uvAt: (p) => [(p[0] + 1) / 2, (p[2] + 1) / 2], uvScale }], W, W, over, 2);
      let n = 0, prev = -1;
      for (let x = floorPx(-0.95, 0, size, W)[0]; x <= floorPx(0.95, 0, size, W)[0]; x++) {
        const red = r.mean(x, W / 2, 0) > r.mean(x, W / 2, 2) ? 1 : 0;
        if (prev >= 0 && red !== prev) n++;
        prev = red;
      }
      free(r);
      return n;
    };
    const one = await flips(0.5), two = await flips(1);
    expect(one).toBe(1);
    expect(two).toBe(3);
  });

  it('no UVs and not triplanar: the picture is projected from the front, like raster (left of the picture = -x of the part)', async () => {
    const G = await testGpu();
    const split = G.upload(new Uint8ClampedArray([...new Array(4).fill([255, 0, 0, 255]).flat(), ...new Array(4).fill([0, 0, 255, 255]).flat()]), 8, 1, 1, true);
    G.retain(split.texture);
    const size = 4, W = 64;
    const r = await render([{ tris: floorTris(1), color: [1, 1, 1], flags: RT_INST_UNLIT, map: split, planar: true }], W, W, { camera: topDown(size), sky: { texture: null, strength: 1, turn: 0, even: [0, 0, 0], showBehind: false } }, 2);
    const [lx, ly] = floorPx(-0.5, 0, size, W), [rx, ry] = floorPx(0.5, 0.5, size, W);
    expect(r.mean(lx, ly, 0)).toBeGreaterThan(0.9);
    expect(r.mean(rx, ry, 2)).toBeGreaterThan(0.9);
    free(r);
  });

  it('rim light shows at the edge of what the camera sees first, and not in the middle', async () => {
    const W = 32;
    const ball: TestPart = { tris: sphereTris(1, 16, 12), color: [0, 0, 0], normalAt: (p) => p, rim: { color: [1, 1, 1], power: 2 } };
    const r = await render([ball], W, W, { camera: ballCam, sky: { texture: null, strength: 1, turn: 0, even: [0, 0, 0], showBehind: false } }, 4);
    const edge = Math.max(...[5, 6, 7].map((k) => r.mean(W / 2 - k, W / 2)));
    expect(r.mean(W / 2, W / 2)).toBeLessThan(0.05);
    expect(edge).toBeGreaterThan(0.2);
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

  // ------------------------------------------------------------------ Brief F: lights
  const V = (x: number, y: number, z: number): [number, number, number] => [x, y, z];
  /** A 128 x 64 Sky picture: `dim` everywhere, `bright` in a 4 x 4 patch at columns 60..63, rows 14..17 (about 45 degrees up, towards +z). */
  const patchSky = async (dim: number, bright: number) => {
    const G = await testGpu();
    const sky = G.alloc(128, 64, 1, 'rgba16float');
    G.retain(sky.texture);
    const data = new Uint16Array(128 * 64 * 4);
    for (let y = 0; y < 64; y++) for (let x = 0; x < 128; x++) {
      const v = x >= 60 && x < 64 && y >= 14 && y < 18 ? bright : dim;
      data.set([toHalf(v), toHalf(v), toHalf(v), toHalf(1)], (y * 128 + x) * 4);
    }
    G.device.queue.writeTexture({ texture: sky.texture }, data, { bytesPerRow: 128 * 8 }, [128, 64]);
    return { G, texture: sky.texture, value: { kind: 'sky' as const, texture: sky.texture, width: 128, height: 64, strength: 1, turn: 0, key: `patch-${dim}-${bright}`, sh: [] as number[], mips: 1 } };
  };
  const stats = (r: { sum: Float32Array }, W: number, passes: number, x0: number, x1: number, y0: number, y1: number) => {
    let m = 0, sd = 0, n = 0;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const i = (y * W + x) * 4;
      const mean = r.sum[i] / passes;
      m += mean; sd += Math.sqrt(Math.max(r.sum[i + 3] / passes - mean * mean, 0)); n++;
    }
    return { mean: m / n, grain: sd / n };
  };
  const lightsBuffer = (G: Awaited<ReturnType<typeof testGpu>>, count: number, lights: { pos: F3; reach: number; color: F3 }[]) => {
    const f = new Float32Array(68);
    f[0] = count;
    lights.forEach((l, k) => { f.set([...l.pos, l.reach], 4 + k * 8); f.set([...l.color, 0], 8 + k * 8); });
    const b = G.facade().createBuffer({ label: 'test fire lights', size: 68 * 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    G.device.queue.writeBuffer(b, 0, f);
    return b;
  };

  it('Sky table: a Sky that is dim except one bright patch gives a far smoother floor, with the same brightness', async () => {
    const { G, value } = await patchSky(0.05, 300);
    const cdf = await skyTable(G.facade(), value);
    const W = 64;
    const parts: TestPart[] = [{ tris: floorTris(5), color: [0.8, 0.8, 0.8] }, { tris: boxTris([2, 0, 2], [3, 0.8, 3]), color: [0.8, 0.8, 0.8] }];
    const base = { camera: topDown(6), sun: noSun, sky: { texture: value.texture, strength: 1, turn: 0, even: [0, 0, 0] as F3, showBehind: false } };
    const withT = { ...base, sky: { ...base.sky, cdf } };
    // the lit part of the floor: left of the box, away from its shadow (which falls towards -z at x about 2.5)
    const [ax, ay] = floorPx(-2.5, 2, 6, W), [bx, by] = floorPx(0, -1, 6, W);
    const a16 = await render(parts, W, W, base, 16), b16 = await render(parts, W, W, withT, 16);
    const sa = stats(a16, W, 16, ax, bx, ay, by), sb = stats(b16, W, 16, ax, bx, ay, by);
    expect(sb.grain).toBeLessThan(sa.grain / 4);
    free(a16); free(b16);
    const a64 = await render(parts, W, W, base, 64), b64 = await render(parts, W, W, withT, 64);
    const ma = stats(a64, W, 64, ax, bx, ay, by).mean, mb = stats(b64, W, 64, ax, bx, ay, by).mean;
    expect(Math.abs(ma - mb) / mb).toBeLessThan(0.04);
    expect(finite(b64.sum)).toBe(true);
    free(a64); free(b64);
  });

  it('Sky table: furnace, a ball of 0.5 under an even Sky picture of 1 still reads 0.5 (within 2 %)', async () => {
    const { G, value } = await patchSky(1, 1);
    const cdf = await skyTable(G.facade(), value);
    const parts: TestPart[] = [{ tris: sphereTris(1, 8, 6), color: [0.5, 0.5, 0.5], flags: RT_INST_FLAT }];
    const r = await render(parts, 32, 32, { camera: { ...topDown(3), position: [0, 0, 6], target: [0, 0, 0] }, sky: { texture: value.texture, strength: 1, turn: 0, even: [0, 0, 0], showBehind: true, cdf } }, 64);
    let n = 0, sum = 0;
    for (let y = 12; y < 20; y++) for (let x = 12; x < 20; x++) { sum += r.mean(x, y); n++; }
    expect(Math.abs(sum / n - 0.5)).toBeLessThan(0.01);
    free(r);
  });

  it('with no Sky picture, or an empty list of lights, the bits are the same as without them', async () => {
    const G = await testGpu();
    const parts = world();
    const over = { sun: { dir: V(0.4, 1, 0.3), color: V(1, 1, 1), radius: 0.03 }, sky: { texture: null, strength: 1, turn: 0, even: V(0.3, 0.4, 0.5), showBehind: true } };
    const a = await render(parts, 48, 30, over, 8);
    const { value } = await patchSky(0.2, 5);
    const cdf = await skyTable(G.facade(), value);
    const b = await render(parts, 48, 30, { ...over, sky: { ...over.sky, cdf }, lights: lightsBuffer(G, 0, []) }, 8);
    expect(bitsEqual(a.sum, b.sum)).toBe(true);
    free(a); free(b);
  });

  it('fire lights: brightest under the light, nothing beyond its reach, a plate in between casts a shadow', async () => {
    const G = await testGpu();
    const W = 64, size = 8;
    const lights = lightsBuffer(G, 1, [{ pos: V(0, 1, 0), reach: 3, color: V(5, 5, 5) }]);
    const over = { camera: topDown(size), lights, sky: { texture: null, strength: 1, turn: 0, even: V(0, 0, 0), showBehind: false } };
    const open = await render([{ tris: floorTris(6), color: [0.8, 0.8, 0.8] }], W, W, over, 64);
    const at = (r: typeof open, x: number) => { const [px, py] = floorPx(x, 0, size, W); return r.mean(px, py); };
    expect(at(open, 0.1)).toBeGreaterThan(at(open, 1.2));
    expect(at(open, 1.2)).toBeGreaterThan(0.3);
    expect(at(open, 4)).toBe(0);
    const plate = await render([{ tris: floorTris(6), color: [0.8, 0.8, 0.8] }, { tris: boxTris([0.2, 0.45, -0.5], [1, 0.55, 0.5]), color: [0.8, 0.8, 0.8] }], W, W, over, 64);
    expect(at(plate, 1.2)).toBeLessThan(at(open, 1.2) * 0.1);
    free(open); free(plate);
  });

  // a catcher floor under a ball, the sun a little from the side: the shadow lands at x = -1
  const ballOver = (a = 0.2) => ({ camera: topDown(6), sun: { dir: V(0.5, 1, 0), color: V(1 - a, 1 - a, 1 - a), radius: 0.01 }, sky: { texture: null, strength: 1, turn: 0, even: V(a, a, a), showBehind: false } });
  const catcherFloor = (tintA = 1): TestPart => ({ tris: floorTris(6), flags: RT_INST_CATCHER, doubleSided: true, tintA });
  const ball: TestPart = { tris: sphereTris(0.4, 12, 8), pos: [0, 2, 0], color: [0.7, 0.7, 0.7], normalAt: (p) => p };

  it('a catcher floor shows only the shadow: alpha in the ball\'s shadow, none far from it, colour 0; strength 0.5 halves it', async () => {
    const W = 64, passes = 64;
    const alphaAt = async (strength: number, x: number) => {
      const r = await render([catcherFloor(strength), ball], W, W, ballOver(), passes);
      const cov = await readCover(r.gpu, r.accum);
      const [px, py] = floorPx(x, 0, 6, W);
      const a = cov[py * W + px] / passes, c = r.mean(px, py, 0) + r.mean(px, py, 1) + r.mean(px, py, 2);
      free(r);
      return { a, c };
    };
    const inShadow = await alphaAt(1, -1), far = await alphaAt(1, 3), half = await alphaAt(0.5, -1);
    expect(inShadow.a).toBeGreaterThan(0.2);
    expect(far.a).toBeLessThan(0.02);
    expect(inShadow.c).toBe(0);
    expect(half.a / inShadow.a).toBeGreaterThan(0.45);
    expect(half.a / inShadow.a).toBeLessThan(0.55);
  });

  it('a catcher is not seen in a mirror ball (the mirror shows the Sky, not the floor)', async () => {
    const cam = { projection: 'perspective' as const, fov: 30, orthoSize: 4, position: V(0, 2, 8), target: V(0, 0.5, 0), roll: 0, shift: [0, 0] as [number, number] };
    const over = { camera: cam, sun: noSun, sky: { texture: null, strength: 1, turn: 0, even: V(1, 1, 1), showBehind: true } };
    const mirror: TestPart = { tris: sphereTris(1, 16, 12), pos: [0, 1, 0], color: [1, 1, 1], kind: RT_MAT_PBR, roughness: 0.03, metal: 1, normalAt: (p) => p };
    const W = 48;
    const withCatcher = await render([catcherFloor(), mirror], W, W, over, 16);
    const withFloor = await render([{ tris: floorTris(6), color: [0.2, 0.2, 0.2] }, mirror], W, W, over, 16);
    // lower middle of the ball reflects what is below it
    const x = W / 2, y = 27;
    expect(withCatcher.mean(x, y)).toBeGreaterThan(0.9);
    expect(withFloor.mean(x, y)).toBeLessThan(0.7);
    free(withCatcher); free(withFloor);
  });

  it('a matte plate behind a catcher is darkened in the ball\'s shadow, not hidden; elsewhere the picture is the same', async () => {
    const W = 64, passes = 64;
    const plate: TestPart = { tris: floorTris(6, -0.05), color: [0.8, 0.8, 0.8] };
    const a = await render([catcherFloor(), plate, ball], W, W, ballOver(), passes);
    const b = await render([plate, ball], W, W, ballOver(), passes);
    const cov = await readCover(a.gpu, a.accum);
    const [sx, sy] = floorPx(-1, 0, 6, W), [fx, fy] = floorPx(3, 0, 6, W);
    expect(cov[sy * W + sx]).toBe(passes);
    expect(a.mean(sx, sy)).toBeGreaterThan(0.005);
    expect(a.mean(sx, sy)).toBeLessThan(b.mean(sx, sy) * 0.6);
    expect(Math.abs(a.mean(fx, fy) - b.mean(fx, fy))).toBeLessThan(0.02);
    free(a); free(b);
  });

  // ------------------------------------------------------------------ Step 3 brief H: smoke and fire in the kernel
  const sideCam = (x = 0, y = 0.5, z = 10, size = 4) => ({ projection: 'orthographic' as const, fov: 40, orthoSize: size, position: V(x, y, z), target: V(x, y, 0), roll: 0, shift: [0, 0] as [number, number] });
  const farPlate: TestPart = { tris: floorTris(0.1, -50), color: [0.5, 0.5, 0.5] };
  const noSky = { texture: null, strength: 1, turn: 0, even: V(0, 0, 0), showBehind: false };
  const evenSky = (v: number, behind = true) => ({ texture: null, strength: 1, turn: 0, even: V(v, v, v), showBehind: behind });
  const avg = (r: { mean: (x: number, y: number, c?: number) => number }, x0: number, x1: number, y0: number, y1: number, c = 0) => {
    let m = 0, n = 0;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { m += r.mean(x, y, c); n++; }
    return m / n;
  };
  const withVolumes = async (parts: TestPart[], W: number, H: number, over: Parameters<typeof testFrame>[2], vols: Parameters<typeof testAtlas>[3][] | null, passes: number, mk: (G: NodeGpu) => ReturnType<typeof testAtlas>[]) => {
    const G = (await testGpu()).facade();
    return render(parts, W, H, { ...over, volumes: vols === null ? undefined : mk(G) }, passes);
  };

  it('H: no volumes, and an empty list of volumes, give the same bits', async () => {
    const parts = world();
    const over = { sun: { dir: V(0.4, 1, 0.3), color: V(1, 1, 1), radius: 0.03 }, sky: evenSky(0.4) };
    const a = await render(parts, 48, 30, over, 8);
    const b = await render(parts, 48, 30, { ...over, volumes: [] }, 8);
    expect(bitsEqual(a.sum, b.sum)).toBe(true);
    free(a); free(b);
  });

  it('H: with a volume the picture is deterministic (8 passes, 8 calls of 1 pass, two tile sizes)', async () => {
    const G = await gpuOf();
    const W = 48, H = 30, parts = world();
    const vol = testAtlas(G, 12, (x, y, z) => [x > 3 && x < 9 ? 0.8 : 0.2, y > 5 ? 0.9 : 0.1], { lo: V(-1, 0.2, -1), hi: V(1, 1.4, 1), detail: 0.6, flameGain: 2, fireSigma: 1, sigma: 3, steps: 12 });
    const over = { sun: { dir: V(0.4, 1, 0.3), color: V(1, 1, 1), radius: 0.03 }, sky: evenSky(0.4), volumes: [vol] };
    const a = await render(parts, W, H, over, 8);
    const b = createAccum(G, W, H);
    for (let p = 0; p < 8; p++) await tracePasses(G, a.scene, testFrame(W, H, over), b, p, 1, 0);
    const c = await render(parts, W, H, over, 8, { tile: 16 });
    const d = await render(parts, W, H, over, 8, { tile: 29 });
    expect(finite(a.sum)).toBe(true);
    expect(bitsEqual(a.sum, await readAccum(G, b))).toBe(true);
    expect(bitsEqual(a.sum, c.sum)).toBe(true);
    expect(bitsEqual(a.sum, d.sum)).toBe(true);
    const none = await render(parts, W, H, { ...over, volumes: null }, 8);
    expect(bitsEqual(a.sum, none.sum)).toBe(false); // the gas is really in the picture
    destroyAccum(G, b);
    free(a); free(c); free(d); free(none);
  });

  it('H: smoke between the sun and a floor shadows it; sigma 0 leaves the floor as it was', async () => {
    const G = await gpuOf();
    const W = 48, parts: TestPart[] = [{ tris: floorTris(3), color: [0.8, 0.8, 0.8] }];
    const over = { camera: topDown(6), sun: { dir: V(1, 1, 0), color: V(1, 1, 1), radius: 0 }, sky: noSky };
    const mk = (sigma: number) => testAtlas(G, 16, () => [1, 0], { smoke: V(0, 0, 0), sigma });
    const [lx, ly] = floorPx(2.5, 0, 6, W), [sx, sy] = floorPx(-1.5, 0, 6, W);
    const plain = await render(parts, W, W, over, 16);
    const smoky = await render(parts, W, W, { ...over, volumes: [mk(4)] }, 16);
    const thin = await render(parts, W, W, { ...over, volumes: [mk(0)] }, 16);
    expect(plain.mean(lx, ly)).toBeGreaterThan(0.2);
    expect(smoky.mean(sx, sy)).toBeLessThan(plain.mean(lx, ly) * 0.35);
    expect(smoky.mean(lx, ly)).toBeGreaterThan(plain.mean(lx, ly) * 0.9);
    expect(bitsEqual(thin.sum, plain.sum)).toBe(true);
    free(plain); free(smoky); free(thin);
  });

  it('H: smoke in front of a red wall hides it; black smoke absorbs, bright smoke lit by the sun is far brighter', async () => {
    const G = await gpuOf();
    const W = 32, wall: TestPart = { tris: boxTris([-3, -2, -3], [3, 3, -2]), color: [0.8, 0.1, 0.1] };
    const over = { camera: sideCam(), sun: { dir: V(0, 0, 1), color: V(1, 1, 1), radius: 0 }, sky: noSky };
    const box = { lo: V(-1, 0, -1), hi: V(1, 1, 1) };
    const at = (r: { mean: (x: number, y: number, c?: number) => number }) => r.mean(W / 2, W / 2, 0);
    const plain = await render([wall], W, W, over, 32);
    const dark = await render([wall], W, W, { ...over, volumes: [testAtlas(G, 16, () => [1, 0], { ...box, smoke: V(0, 0, 0), sigma: 4 })] }, 32);
    const bright = await render([wall], W, W, { ...over, volumes: [testAtlas(G, 16, () => [1, 0], { ...box, smoke: V(0.8, 0.8, 0.8), sigma: 4 })] }, 32);
    expect(at(plain)).toBeGreaterThan(0.5);
    expect(at(dark)).toBeLessThan(at(plain) * 0.25);
    expect(at(dark)).toBeLessThan(0.02);
    expect(at(bright)).toBeGreaterThan(Math.max(at(dark) * 5, 0.05));
    free(plain); free(dark); free(bright);
  });

  it('H: furnace, thin smoke of colour 1 in an even surrounding of 1 reads 1; thick smoke loses light, never gains', async () => {
    const G = await gpuOf();
    const W = 32;
    const over = { camera: sideCam(), sun: noSun, sky: evenSky(1) };
    const run = async (sigma: number) => {
      const r = await render([farPlate], W, W, { ...over, volumes: [testAtlas(G, 16, () => [1, 0], { lo: V(-1, 0, -1), hi: V(1, 1, 1), sigma })] }, 64);
      const v = avg(r, 12, 20, 12, 20);
      free(r);
      return v;
    };
    expect(Math.abs((await run(0.3)) - 1)).toBeLessThan(0.04);
    const thick = await run(6);
    expect(thick).toBeGreaterThan(0.6);
    expect(thick).toBeLessThanOrEqual(1.0001);
  });

  it('H: a hot block with nothing behind it glows warm and is mostly opaque; it does not light a floor beside it; a mirror ball shows it', async () => {
    const G = await gpuOf();
    const W = 32;
    const hot = (extra = {}) => testAtlas(G, 16, () => [0, 1.2], { lo: V(-1, 0, -1), hi: V(1, 1, 1), flameGain: 8, fireSigma: 3, ...extra });
    const r = await render([farPlate], W, W, { camera: sideCam(), sun: noSun, sky: noSky, volumes: [hot()] }, 32);
    const cov = await readCover(r.gpu, r.accum);
    const px = (W / 2) + (W / 2) * W;
    expect(cov[px] / 32).toBeGreaterThan(0.8);
    expect(r.mean(W / 2, W / 2, 0)).toBeGreaterThan(0.3);
    expect(r.mean(W / 2, W / 2, 0)).toBeGreaterThan(r.mean(W / 2, W / 2, 2) * 1.2);
    free(r);
    // a floor beside the block: as bright as without it (the fire lights list does that job, once)
    const parts: TestPart[] = [{ tris: floorTris(6), color: [0.8, 0.8, 0.8] }];
    const over = { camera: topDown(8), sun: { dir: V(0, 1, 0), color: V(1, 1, 1), radius: 0 }, sky: evenSky(0.2, false) };
    const [fx, fy] = floorPx(3, 0, 8, 32);
    const a = await render(parts, 32, 32, over, 16);
    const b = await render(parts, 32, 32, { ...over, volumes: [hot({ lo: V(-1, 1, -1), hi: V(1, 2, 1) })] }, 16);
    expect(b.mean(fx, fy)).toBeLessThan(a.mean(fx, fy) * 1.02);
    expect(b.mean(fx, fy)).toBeGreaterThan(a.mean(fx, fy) * 0.9);
    free(a); free(b);
    // the mirror ball: the block stands outside the picture, to the right and behind the ball
    const mirror: TestPart = { tris: sphereTris(1, 16, 12), pos: V(0, 0, 0), color: [1, 1, 1], kind: RT_MAT_PBR, roughness: 0.03, metal: 1, normalAt: (p) => p };
    const m = await render([mirror], 48, 48, { camera: sideCam(0, 0, 10, 4), sun: noSun, sky: noSky, volumes: [hot({ lo: V(3, -1.5, -3), hi: V(5, 1.5, -0.8) })] }, 32);
    const mr = avg(m, 12, 15, 23, 26, 0), mb = avg(m, 12, 15, 23, 26, 2);
    expect(mr).toBeGreaterThan(0.1);
    expect(mr).toBeGreaterThan(mb * 1.2);
    free(m);
  });

  it('H: a fire light inside smoke lights the smoke near it more than far from it', async () => {
    const G = await testGpu();
    const W = 32;
    const lights = lightsBuffer(G, 1, [{ pos: V(-0.8, 0.5, 0), reach: 3, color: V(4, 4, 4) }]);
    const vol = testAtlas(G.facade(), 16, () => [1, 0], { lo: V(-1, 0, -1), hi: V(1, 1, 1), sigma: 1.5 });
    const r = await render([farPlate], W, W, { camera: sideCam(), sun: noSun, sky: noSky, lights, volumes: [vol] }, 64);
    // the camera looks down -z, so screen right is -x: the light at x = -0.8 sits on the right
    const near = avg(r, 20, 24, 14, 18), far = avg(r, 8, 12, 14, 18);
    expect(near).toBeGreaterThan(0.005);
    expect(near).toBeGreaterThan(far * 1.3);
    free(r);
  });

  it('H: a catcher floor under a smoke block shows its shadow', async () => {
    const G = await gpuOf();
    const W = 64, passes = 64;
    const vol = testAtlas(G, 16, () => [1, 0], { lo: V(-0.4, 1.6, -0.4), hi: V(0.4, 2.4, 0.4), smoke: V(0, 0, 0), sigma: 8 });
    const r = await render([catcherFloor(1)], W, W, { ...ballOver(), volumes: [vol] }, passes);
    const cov = await readCover(r.gpu, r.accum);
    const [px, py] = floorPx(-1, 0, 6, W), [fx, fy] = floorPx(3, 0, 6, W);
    expect(cov[py * W + px] / passes).toBeGreaterThan(0.15);
    expect(cov[fy * W + fx] / passes).toBeLessThan(0.02);
    free(r);
  });

  it('H: a spark is a bright dot in front of nothing, and a dense box in front hides it', async () => {
    const G = await gpuOf();
    const W = 32;
    const spark = { x: 0, y: 0.5, z: 0, r: 0.3, b: 1, heat: 1 };
    const empty = testAtlas(G, 8, () => [0, 0], { lo: V(-1, 0, -1), hi: V(1, 1, 1), sparks: [spark] });
    const over = { camera: sideCam(), sun: noSun, sky: noSky };
    const a = await render([farPlate], W, W, { ...over, volumes: [empty] }, 8);
    expect(a.mean(W / 2, W / 2, 0)).toBeGreaterThan(0.5);
    expect(a.mean(2, 2, 0)).toBeLessThan(1e-3);
    const wall = testAtlas(G, 16, () => [1, 0], { lo: V(-1, 0, 2), hi: V(1, 1, 4), smoke: V(0, 0, 0), sigma: 10 });
    const b = await render([farPlate], W, W, { ...over, volumes: [empty, wall] }, 8);
    expect(b.mean(W / 2, W / 2, 0)).toBeLessThan(a.mean(W / 2, W / 2, 0) * 0.1);
    free(a); free(b);
  });

  it('H: no NaN with an empty box, or with a box the camera sits inside', async () => {
    const G = await gpuOf();
    const parts = world();
    const over = { sun: { dir: V(0.4, 1, 0.3), color: V(1, 1, 1), radius: 0.03 }, sky: evenSky(0.4) };
    const zero = testAtlas(G, 8, () => [0, 0], { lo: V(-2, 0, -2), hi: V(2, 2, 2) });
    const inside = testAtlas(G, 12, () => [0.5, 0.5], { lo: V(-5, -1, -5), hi: V(5, 5, 6), detail: 0.5, flameGain: 1, fireSigma: 1, sigma: 1 });
    for (const v of [zero, inside]) {
      const r = await render(parts, 32, 20, { ...over, volumes: [v] }, 8);
      expect(finite(r.sum)).toBe(true);
      free(r);
    }
  });

  it('H: measurements (software GPU, a ratio only): the shadow scene with and without the block, and the lightGain check against renderGas', async () => {
    const G = await gpuOf();
    const W = 96, H = 64;
    const parts: TestPart[] = [{ tris: floorTris(3), color: [0.8, 0.8, 0.8] }];
    const over = { camera: topDown(6), sun: { dir: V(1, 1, 0), color: V(1, 1, 1), radius: 0 }, sky: noSky };
    const vol = testAtlas(G, 16, () => [1, 0], { smoke: V(0.8, 0.8, 0.8), sigma: 4 });
    const a = await render(parts, W, H, over, 4);
    const t0 = a.scene.lastPassMs;
    const b = await render(parts, W, H, { ...over, volumes: [vol] }, 4);
    const t1 = b.scene.lastPassMs;
    // the same sunlit block seen from the side by the tracer and by renderGas
    const cam = sideCam();
    const thick = testAtlas(G, 16, () => [1, 0], { lo: V(-1, 0, -1), hi: V(1, 1, 1), smoke: V(0.8, 0.8, 0.8), sigma: 1 });
    const r = await render([farPlate], 32, 32, { camera: cam, sun: { dir: V(0, 0, 1), color: V(1, 1, 1), radius: 0 }, sky: noSky, volumes: [thick] }, 64);
    const ours = avg(r, 14, 18, 14, 18);
    const { renderGas } = await import('../gas/render');
    const g = renderGas(G, {
      atlas: thick.gasAtlas, nx: 16, ny: 16, nz: 16, lo: thick.lo, hi: thick.hi,
      camera: { kind: 'camera', ...cam, ground: undefined } as never, size: { width: 32, height: 32, unit: 1 }, light: V(0, 0, 1), time: 0,
      look: { smoke: V(0.8, 0.8, 0.8).map((c) => Math.pow(c, 1 / 2.2)) as F3, sigma: thick.sigma, flameGain: 0, fireSigma: 0, detail: 0, ambient: 0, exposure: 1, flame: [V(1, 0, 0), V(1, 0, 0), V(1, 0, 0), V(1, 0, 0)] },
      hide: null, wantDepth: false,
    });
    const px = new Uint16Array(await (async () => {
      const bpr = 256;
      const rb = G.createBuffer({ label: 'rt-test-gas', size: bpr * 32, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
      const enc = G.device.createCommandEncoder();
      enc.copyTextureToBuffer({ texture: g.image.texture }, { buffer: rb, bytesPerRow: bpr }, { width: 32, height: 32 });
      G.device.queue.submit([enc.finish()]);
      await rb.mapAsync(GPUMapMode.READ);
      const out = rb.getMappedRange().slice(0);
      rb.unmap();
      return out;
    })());
    const half = (h: number) => { const e = (h >> 10) & 31, m = h & 1023; return e === 0 ? m * 2 ** -24 : (1 + m / 1024) * 2 ** (e - 15); };
    const o = 16 * 128 + 16 * 4;
    const alpha = half(px[o + 3]);
    const srgb = half(px[o]) / Math.max(alpha, 1e-4);
    const c0 = Math.pow(srgb, 2.2);
    const theirs = (c0 / Math.max(1 - 0.18 * c0, 1e-3)) * alpha;
    console.log(`H measure: ms per pass at ${W}x${H}: without ${t0.toFixed(1)}, with the block ${t1.toFixed(1)} (x${(t1 / Math.max(t0, 1e-6)).toFixed(2)}); sunlit smoke (sigma 1): tracer ${ours.toFixed(3)}, renderGas ${theirs.toFixed(3)}, ratio ${(ours / Math.max(theirs, 1e-6)).toFixed(2)}`);
    expect(Number.isFinite(ours)).toBe(true);
    free(a); free(b); free(r);
  }, 120_000);
});
