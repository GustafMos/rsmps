import { describe, expect, it } from 'vitest';
import { bakeSplats, encodeSplatFile, exportLookOf, hash2, pictureSettingsOf, pictureToSplats, plyHeader, splatExportTransform, splatFileBytes, type ExportXform, type HalfPicture, type SplatArrays } from './splat-export';
import { type SplatCloud } from './splat-cloud';
import { ballCloud, manualCloud, quatAxisAngle, torusCloud } from './splat-gen';
import { quatToMat3, viewSetup, worldCovariance } from './splat-math';
import { parsePly, parseSplat32, parseSplatBytes, writeSplatPly } from './splat-ply';
import { sceneXform, type SplatSceneParams } from './splat-scene';
import type { CameraValue } from '../types';

const instant = { yieldNow: async () => {} };
const I3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];
const xf = (A: number[], t: [number, number, number] = [0, 0, 0], centre: [number, number, number] = [0, 0, 0], fitK = 1): ExportXform => ({ A, t, centre, fitK });
const bytesOf = async (b: Blob) => new Uint8Array(await b.arrayBuffer());
const sameQuat = (a: ArrayLike<number>, b: ArrayLike<number>) => Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]);

/** World covariance (row-major) of splat i of a cloud. */
const covOf = (c: SplatArrays, i: number) => worldCovariance(I3, [c.rotations[i * 4], c.rotations[i * 4 + 1], c.rotations[i * 4 + 2], c.rotations[i * 4 + 3]], [c.scales[i * 3], c.scales[i * 3 + 1], c.scales[i * 3 + 2]]);
const mulM = (a: number[], b: number[]) => {
  const r = new Array(9).fill(0);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) r[i * 3 + j] += a[i * 3 + k] * b[k * 3 + j];
  return r;
};
const tr = (a: number[]) => [a[0], a[3], a[6], a[1], a[4], a[7], a[2], a[5], a[8]];

describe('writers', () => {
  const cloud = torusCloud(900, 7);

  it('.ply is byte for byte what writeSplatPly writes, and the app loader reads it back', async () => {
    const { blob, bytes } = await encodeSplatFile(cloud, { type: 'ply', up: '+y', ...instant });
    const mine = await bytesOf(blob);
    expect(mine.length).toBe(bytes);
    expect(bytes).toBe(splatFileBytes(cloud.count, 'ply', 0, '+y'));
    expect(Buffer.from(mine).equals(Buffer.from(new Uint8Array(writeSplatPly(cloud, '+y'))))).toBe(true);
    const back = parsePly(mine.buffer.slice(mine.byteOffset, mine.byteOffset + mine.byteLength) as ArrayBuffer);
    expect(back.count).toBe(cloud.count);
    expect(back.upHint).toBe('+y');
    for (let i = 0; i < cloud.count; i++) {
      for (let k = 0; k < 3; k++) {
        expect(back.positions[i * 3 + k]).toBeCloseTo(cloud.positions[i * 3 + k], 6);
        expect(back.scales[i * 3 + k]).toBeCloseTo(cloud.scales[i * 3 + k], 5);
        expect(back.colors[i * 3 + k]).toBeCloseTo(cloud.colors[i * 3 + k], 5);
      }
      expect(back.opacity[i]).toBeCloseTo(cloud.opacity[i], 5);
      expect(sameQuat(back.rotations.subarray(i * 4, i * 4 + 4), cloud.rotations.subarray(i * 4, i * 4 + 4))).toBeGreaterThan(0.99999);
    }
  });

  it('.ply keeps degree-1 colour data (9 f_rest values) when the cloud has it', async () => {
    const withSh: SplatArrays = { ...cloud, sh1: Float32Array.from({ length: cloud.count * 9 }, (_, i) => Math.sin(i) * 0.2) };
    const { blob } = await encodeSplatFile(withSh, { type: 'ply', up: null, ...instant });
    const mine = await bytesOf(blob);
    const head = new TextDecoder().decode(mine.subarray(0, 700));
    expect(head).toContain('property float f_rest_8');
    expect(head).not.toContain('f_rest_9');
    expect(head).not.toContain('comment up');
    const back = parsePly(mine.buffer.slice(mine.byteOffset, mine.byteOffset + mine.byteLength) as ArrayBuffer);
    expect(back.sh1).not.toBeNull();
    for (let i = 0; i < 40; i++) expect(back.sh1![i]).toBeCloseTo(withSh.sh1![i], 6);
  });

  it('.splat is 32 bytes per splat and reads back within 8-bit precision', async () => {
    const { blob, bytes } = await encodeSplatFile(cloud, { type: 'splat', up: null, ...instant });
    const mine = await bytesOf(blob);
    expect(bytes).toBe(cloud.count * 32);
    expect(mine.length).toBe(cloud.count * 32);
    const back = parseSplatBytes(mine.buffer.slice(mine.byteOffset, mine.byteOffset + mine.byteLength) as ArrayBuffer);
    expect(back.count).toBe(cloud.count);
    for (let i = 0; i < cloud.count; i++) {
      for (let k = 0; k < 3; k++) {
        expect(back.positions[i * 3 + k]).toBe(cloud.positions[i * 3 + k]);
        expect(back.scales[i * 3 + k]).toBe(cloud.scales[i * 3 + k]);
        expect(Math.abs(back.colors[i * 3 + k] - Math.min(1, Math.max(0, cloud.colors[i * 3 + k])))).toBeLessThan(1 / 255 + 1e-6);
      }
      expect(Math.abs(back.opacity[i] - cloud.opacity[i])).toBeLessThan(1 / 255 + 1e-6);
      expect(sameQuat(back.rotations.subarray(i * 4, i * 4 + 4), cloud.rotations.subarray(i * 4, i * 4 + 4))).toBeGreaterThan(0.9998);
    }
    expect(parseSplat32(mine.buffer.slice(mine.byteOffset, mine.byteOffset + mine.byteLength) as ArrayBuffer).count).toBe(cloud.count);
  });

  it('writes big clouds in chunks, reports progress and can be cancelled', async () => {
    const big: SplatArrays = { count: 100_000, positions: new Float32Array(300_000), scales: new Float32Array(300_000).fill(0.01), rotations: Float32Array.from({ length: 400_000 }, (_, i) => (i % 4 === 0 ? 1 : 0)), colors: new Float32Array(300_000).fill(0.5), opacity: new Float32Array(100_000).fill(0.5), sh1: null };
    const seen: number[] = [];
    const { bytes } = await encodeSplatFile(big, { type: 'ply', up: null, ...instant, onProgress: (f) => seen.push(f) });
    expect(seen.length).toBeGreaterThanOrEqual(4);
    expect(seen[seen.length - 1]).toBe(1);
    expect(bytes).toBe(plyHeader(100_000, 0, null).length + 100_000 * 17 * 4);
    const ac = new AbortController();
    await expect(encodeSplatFile(big, { type: 'splat', up: null, ...instant, signal: ac.signal, onProgress: () => ac.abort() })).rejects.toThrow(/abort/i);
  });
});

describe('Apply my changes: baking the transform', () => {
  it('a 90 degree turn about z and a x2 scale give the expected position, rotation and size', async () => {
    const q = quatAxisAngle([0, 0, 1], Math.PI / 2);
    const c = manualCloud([{ p: [1, 0, 0], s: [0.1, 0.2, 0.3], rgb: [0.2, 0.4, 0.6], o: 0.8 }]);
    const R = quatToMat3(q[0], q[1], q[2], q[3]);
    const r = await bakeSplats(c, { xf: xf(R.map((v) => v * 2), [0.5, 0, 0]) }, instant);
    expect(r.cloud.count).toBe(1);
    expect(Array.from(r.cloud.positions).map((v) => Math.round(v * 1e5) / 1e5)).toEqual([0.5, 2, 0]);
    expect(Array.from(r.cloud.scales).map((v) => Math.round(v * 1e5) / 1e5)).toEqual([0.2, 0.4, 0.6]);
    expect(sameQuat(r.cloud.rotations, q)).toBeGreaterThan(0.99999);
    // the splat's own turn is carried too: 90 degrees about z after 90 degrees about x
    const own = quatAxisAngle([1, 0, 0], Math.PI / 2);
    const c2 = manualCloud([{ p: [0, 0, 0], s: [0.3, 0.1, 0.1], rgb: [1, 1, 1], o: 1, q: own }]);
    const r2 = await bakeSplats(c2, { xf: xf(R) }, instant);
    const want = mulM(R, quatToMat3(own[0], own[1], own[2], own[3]));
    const got = quatToMat3(r2.cloud.rotations[0], r2.cloud.rotations[1], r2.cloud.rotations[2], r2.cloud.rotations[3]);
    for (let i = 0; i < 9; i++) expect(got[i]).toBeCloseTo(want[i], 5);
  });

  it('the covariance of every splat becomes A Sigma A^T (rotation, mirror, uneven scale)', async () => {
    const c = ballCloud(60, 5);
    const rot = quatToMat3(...(quatAxisAngle([0.3, 0.8, -0.2], 0.9) as [number, number, number, number]));
    const cases: Record<string, number[]> = {
      turn: rot,
      'turn x 1.7': rot.map((v) => v * 1.7),
      mirror: [1, 0, 0, 0, -1, 0, 0, 0, 1],
      'turn + mirror': mulM([1, 0, 0, 0, -1, 0, 0, 0, 1], rot).map((v) => v * 0.6),
      uneven: mulM(rot, [2, 0, 0, 0, 1, 0, 0, 0, 0.5]),
    };
    for (const [name, A] of Object.entries(cases)) {
      const r = await bakeSplats(c, { xf: xf(A, [0.1, -0.2, 0.3], [0.05, 0.05, 0.05]) }, instant);
      expect(r.cloud.count, name).toBe(c.count);
      for (let i = 0; i < c.count; i += 7) {
        const want = mulM(mulM(A, covOf(c, i)), tr(A));
        const got = covOf(r.cloud, i);
        const scale = Math.max(...want.map(Math.abs));
        for (let k = 0; k < 9; k++) expect(Math.abs(got[k] - want[k]), `${name} splat ${i} entry ${k}`).toBeLessThan(2e-5 + 1e-4 * scale);
        // the position follows A (p - centre) + t
        const p = [c.positions[i * 3] - 0.05, c.positions[i * 3 + 1] - 0.05, c.positions[i * 3 + 2] - 0.05];
        for (let a = 0; a < 3; a++) expect(r.cloud.positions[i * 3 + a]).toBeCloseTo(A[a * 3] * p[0] + A[a * 3 + 1] * p[1] + A[a * 3 + 2] * p[2] + [0.1, -0.2, 0.3][a], 5);
      }
    }
  });

  it('the y-down frame of a baked file flips y and keeps the picture (the loader turns it back with the up note)', async () => {
    const c = manualCloud([{ p: [0.2, 0.5, -0.1], s: [0.3, 0.1, 0.05], rgb: [1, 0, 0], o: 0.7, q: quatAxisAngle([1, 1, 0], 0.7) }]);
    const r = await bakeSplats(c, { xf: xf(I3), yDown: true }, instant);
    expect(Array.from(r.cloud.positions)).toEqual([Math.fround(0.2), Math.fround(-0.5), Math.fround(-0.1)]);
    const F = [1, 0, 0, 0, -1, 0, 0, 0, 1];
    const want = mulM(mulM(F, covOf(c, 0)), F);
    const got = covOf(r.cloud, 0);
    for (let k = 0; k < 9; k++) expect(got[k]).toBeCloseTo(want[k], 5);
  });

  it('the opacity limit drops exactly the faint splats, and the multiplier counts first', async () => {
    const mk = (o: number) => ({ p: [0, 0, 0] as [number, number, number], s: [0.1, 0.1, 0.1] as [number, number, number], rgb: [1, 1, 1] as [number, number, number], o });
    const c = manualCloud([mk(0.01), mk(0.5), mk(0.9), mk(0.001), mk(0.03)]);
    const look = (over: Record<string, unknown>) => exportLookOf({ minOpacity: 0.02, ...over });
    const a = await bakeSplats(c, { xf: xf(I3), look: look({}) }, instant);
    expect(a.cloud.count).toBe(3);
    expect(a.droppedByOpacity).toBe(2);
    // x2.1 opacity: 0.01 -> 0.021 now stays, 0.001 -> 0.0021 still goes (0.0039 is the floor of the renderer)
    const b = await bakeSplats(c, { xf: xf(I3), look: look({ opacityMul: 2.1 }) }, instant);
    expect(b.cloud.count).toBe(4);
    expect(Array.from(b.cloud.opacity).every((v) => v <= 1)).toBe(true);
    expect(b.cloud.opacity[2]).toBe(1);
    await expect(bakeSplats(c, { xf: xf(I3), look: look({ minOpacity: 1 }) }, instant)).rejects.toThrow(/nothing to save/);
  });

  it('the crop keeps what the node shows: box and sphere in the fitted space, inverted too', async () => {
    const pts = [[0, 0, 0], [0.4, 0, 0], [1.5, 0, 0], [0, 3, 0], [0, 0, -0.9]] as const;
    const c = manualCloud(pts.map((p) => ({ p: [p[0], p[1], p[2]] as [number, number, number], s: [0.1, 0.1, 0.1] as [number, number, number], rgb: [1, 1, 1] as [number, number, number], o: 1 })));
    // fitK 2: the fitted space is twice the file's
    const box = await bakeSplats(c, { xf: xf(I3, [0, 0, 0], [0, 0, 0], 2), look: exportLookOf({ cropMode: 'box', cropSizeX: 1, cropSizeY: 1, cropSizeZ: 2 }) }, instant);
    expect(box.cloud.count).toBe(3); // (0,0,0) (0.4,0,0) -> 0.8 ok, (1.5,0,0) -> 3 out, (0,3,0) out, (0,0,-0.9) -> -1.8 within 2
    expect(box.droppedByCrop).toBe(2);
    const sphere = await bakeSplats(c, { xf: xf(I3, [0, 0, 0], [0, 0, 0], 1), look: exportLookOf({ cropMode: 'sphere', cropRadius: 1 }) }, instant);
    expect(sphere.cloud.count).toBe(3);
    const inv = await bakeSplats(c, { xf: xf(I3), look: exportLookOf({ cropMode: 'sphere', cropRadius: 1, cropInvert: true }) }, instant);
    expect(inv.cloud.count).toBe(2);
  });

  it('size, exposure, saturation and tint are baked; the colour shine is kept only when nothing turns or recolours', async () => {
    const withSh: SplatArrays = { ...manualCloud([{ p: [0, 0, 0], s: [0.1, 0.2, 0.3], rgb: [0.5, 0.25, 0.1], o: 1 }]), sh1: new Float32Array(9).fill(0.1) };
    const plain = await bakeSplats(withSh, { xf: xf(I3), look: exportLookOf({}) }, instant);
    expect(plain.cloud.sh1).not.toBeNull();
    expect(plain.shDropped).toBe(false);
    const turned = await bakeSplats(withSh, { xf: xf(quatToMat3(...(quatAxisAngle([0, 1, 0], 0.5) as [number, number, number, number]))) }, instant);
    expect(turned.cloud.sh1).toBeNull();
    expect(turned.shDropped).toBe(true);
    const look = await bakeSplats(withSh, { xf: xf(I3), look: exportLookOf({ splatSize: 2, exposure: 1, saturation: 0, tint: [1, 0.5, 1, 1] }) }, instant);
    expect(look.shDropped).toBe(true);
    expect(Array.from(look.cloud.scales).map((v) => Math.round(v * 1e5) / 1e5)).toEqual([0.2, 0.4, 0.6]);
    const lum = (0.2126 * 0.5 + 0.7152 * 0.25 + 0.0722 * 0.1) * 2;
    expect(look.cloud.colors[0]).toBeCloseTo(lum, 5);
    expect(look.cloud.colors[1]).toBeCloseTo(lum * 0.5, 5);
  });

  it('with Fit to view the file is centred and scaled by the node: splatExportTransform is sceneXform, and reads the new vector names', () => {
    const c = ballCloud(300, 4, 3);
    const params = { autoFit: true, orientation: 'asis', rotX: 20, rotY: 35, rotZ: -10, spinX: 0, spinY: 0, spinZ: 0, posX: 0.3, posY: -0.2, posZ: 0.1, objectScale: 1.5 };
    const old = splatExportTransform(c, params);
    const ref = sceneXform(c, params as unknown as SplatSceneParams, 0);
    expect(old.A).toEqual(ref.A.slice());
    expect(old.centre).toEqual(Array.from(ref.centre));
    expect(old.fitK).toBe(ref.fitK);
    const named = splatExportTransform(c, { autoFit: true, orientation: 'asis', rotX: 0, rotY: 0, rotZ: 0, spinX: 0, spinY: 0, spinZ: 0, posX: 0, posY: 0, posZ: 0, objectScale: 1, scale: 0.6, pos: [0.3, -0.2, 0.1], rot: [20, 35, -10] });
    // `scale: 0.6` is the built-in camera's frame size and must not act as the object scale
    const unscaled = splatExportTransform(c, { ...params, objectScale: 1 });
    for (let i = 0; i < 9; i++) expect(named.A[i]).toBeCloseTo(unscaled.A[i], 9);
    expect(named.t).toEqual(old.t);
    const vec = splatExportTransform(c, { ...params, objectScale: 1, scale: [2, 2, 2] });
    for (let i = 0; i < 9; i++) expect(vec.A[i]).toBeCloseTo(unscaled.A[i] * 2, 9);
  });
});

describe('Picture to Splats on the CPU', () => {
  const toHalf = (f: number) => {
    const b = new DataView(new ArrayBuffer(4));
    b.setFloat32(0, f);
    const x = b.getUint32(0);
    const sgn = (x >> 16) & 0x8000;
    let e = ((x >> 23) & 0xff) - 127 + 15;
    const m = x & 0x7fffff;
    if (e <= 0) return sgn;
    if (e >= 31) return sgn | 0x7c00;
    return sgn | (e << 10) | (m >> 13);
  };
  const picture = (w: number, h: number, fn: (x: number, y: number) => number[]): HalfPicture => {
    const data = new Uint16Array(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) fn(x, y).forEach((v, k) => (data[(y * w + x) * 4 + k] = toHalf(v)));
    return { width: w, height: h, data };
  };
  const capture: CameraValue = { kind: 'camera', projection: 'perspective', fov: 40, orthoSize: 4, position: [0, 0, -4.5], target: [0, 0, 0], roll: 0, shift: [0, 0] };
  const base = { density: 16, near: 3.5, far: 5.5, edgeBreak: 0, thickness: 0.3, splatSize: 1, depthEncoding: 'luma-near-white', guess: 'flat', opacity: 1, jitter: 0, edgeMode: 'shrink' };

  it('a flat card: positions are the capture rays at the middle depth, splats lie flat and face the camera', async () => {
    const img = picture(32, 16, () => [0.2, 0.4, 0.6, 1]);
    const view = viewSetup(capture, 32, 16);
    const s = pictureSettingsOf(base, img);
    expect(s.grid).toEqual({ w: 16, h: 8 });
    const cloud = await pictureToSplats(img, null, view, s, instant);
    expect(cloud.count).toBe(128);
    const tanH = Math.tan((40 * Math.PI) / 360);
    // cell (3, 2): u = 3.5/16, v = 2.5/8; the file frame is y down
    const i = 2 * 16 + 3;
    const ux = ((3.5 / 16 - 0.5) * 32) / 8, uy = (-(2.5 / 8 - 0.5) * 16) / 8;
    const dir = [ux * tanH, uy * tanH, 1];
    const l = Math.hypot(...dir);
    const dist = 4.5;
    expect(cloud.positions[i * 3]).toBeCloseTo((dir[0] / l) * 4.5, 5);
    expect(cloud.positions[i * 3 + 1]).toBeCloseTo(-(dir[1] / l) * dist, 5);
    expect(cloud.positions[i * 3 + 2]).toBeCloseTo(-4.5 + (dir[2] / l) * dist, 5);
    // colour is the picture's, opacity 1
    expect(cloud.colors[i * 3 + 2]).toBeCloseTo(0.6, 2);
    expect(cloud.opacity[i]).toBe(1);
    // covariance = sigma^2 (a a^T + b b^T) + th^2 n n^T from the neighbours' positions, independent of the eigen-decomposition
    const view2 = (u: number, v: number) => {
      const px = (u - 0.5) * 32, py = -(v - 0.5) * 16;
      const d = [(px / 8) * tanH, (py / 8) * tanH, 1];
      const ll = Math.hypot(...d);
      return [(d[0] / ll) * dist, -((d[1] / ll) * dist), -4.5 + (d[2] / ll) * dist];
    };
    const sp = [1 / 16, 1 / 8];
    const uc = 3.5 / 16, vc = 2.5 / 8;
    const pl = view2(uc - sp[0], vc), pr = view2(uc + sp[0], vc), pu = view2(uc, vc - sp[1]), pd = view2(uc, vc + sp[1]);
    const a = pr.map((v, k) => (v - pl[k]) / 2), b = pd.map((v, k) => (v - pu[k]) / 2);
    const n = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const nl = Math.hypot(...n);
    const nn = n.map((v) => v / nl);
    const fp = (2 * tanH) / 16 * dist * (32 / 16);
    const sg = 0.7, th = 0.3 * fp;
    const want = new Array(9).fill(0).map((_, k) => sg * sg * (a[Math.floor(k / 3)] * a[k % 3] + b[Math.floor(k / 3)] * b[k % 3]) + th * th * nn[Math.floor(k / 3)] * nn[k % 3]);
    const got = covOf(cloud, i);
    for (let k = 0; k < 9; k++) expect(got[k]).toBeCloseTo(want[k], 5);
  });

  it('depth: white is near, black is far; the depth jump rule drops or shrinks stretched splats; empty cells make no splat', async () => {
    const img = picture(16, 8, (x) => [1, 1, 1, x < 4 ? 0 : 1]);
    const dep = picture(16, 8, (x) => [x < 8 ? 1 : 0, x < 8 ? 1 : 0, x < 8 ? 1 : 0, 1]);
    const view = viewSetup(capture, 16, 8);
    const s = pictureSettingsOf({ ...base, density: 16 }, img);
    const cloud = await pictureToSplats(img, dep, view, s, instant);
    expect(cloud.count).toBe(13 * 8); // the 3 fully transparent columns are left out; the 4th blends half-transparent texels into its cell, so it stays
    const tanH = Math.tan((40 * Math.PI) / 360);
    const distOf = (k: number) => Math.hypot(cloud.positions[k * 3], cloud.positions[k * 3 + 1], cloud.positions[k * 3 + 2] + 4.5);
    expect(distOf(0)).toBeCloseTo(3.5, 3); // first kept cell is in the white half (near = 3.5)
    expect(distOf(cloud.count - 1)).toBeCloseTo(5.5, 3);
    expect(tanH).toBeGreaterThan(0);
    // edge break: with a strong threshold the stretched splats at the jump are dropped (drop) or smaller (shrink)
    const strong = { ...s, edgeThreshold: 1.5 };
    const dropped = await pictureToSplats(img, dep, view, { ...strong, edgeMode: 'drop' }, instant);
    const shrunk = await pictureToSplats(img, dep, view, { ...strong, edgeMode: 'shrink' }, instant);
    expect(dropped.count).toBeLessThan(cloud.count);
    expect(shrunk.count).toBe(cloud.count);
    const area = (c: SplatArrays) => Array.from({ length: c.count }, (_, k) => c.scales[k * 3] * c.scales[k * 3 + 1]).reduce((p, q) => p + q, 0);
    expect(area(shrunk)).toBeLessThan(area(cloud));
  });

  it('jitter uses the shader hash (same shift every time, inside the cell)', () => {
    const h = hash2(5, 9);
    expect(hash2(5, 9)).toEqual(h);
    expect(h[0]).toBeGreaterThanOrEqual(0);
    expect(h[0]).toBeLessThan(1);
    expect(hash2(6, 9)).not.toEqual(h);
  });

  it('the cloud writes and loads back like any splat file', async () => {
    const img = picture(32, 16, (x, y) => [x / 32, y / 16, 0.5, 1]);
    const view = viewSetup(capture, 32, 16);
    const cloud = await pictureToSplats(img, null, view, pictureSettingsOf({ ...base, guess: 'bulge' }, img), instant);
    const { blob } = await encodeSplatFile(cloud, { type: 'ply', up: '-y', ...instant });
    const u = await bytesOf(blob);
    const back = parsePly(u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) as ArrayBuffer);
    expect(back.count).toBe(cloud.count);
    expect(back.upHint).toBe('-y');
    const c = back as SplatCloud;
    expect(Array.from(c.scales).every((v) => v > 0 && Number.isFinite(v))).toBe(true);
  });
});
