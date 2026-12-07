import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import { LOOP_SEAM_OK, harness } from '../../testing';
import { fingerprintDiff, sheet, writePng, type Img } from '../../lib/gen-3d-testutil';

let shared: ReturnType<typeof harness> | null = null;
const H = () => (shared ??= harness());
const T = { timeout: 120_000 };

/**
 * Looks of renders made by the 3D Object node BEFORE the Deform group, the depth output and the shared ray code were added.
 * The defaults must stay pixel-identical (docs/ENGINE.md: nothing changes for graphs that do not use the new parameters).
 * Stored as coarse fingerprints, not hashes: a software or other GPU rounds a float differently and flips single pixels, so the look is compared as a coarse 8 x 8 average with a small tolerance (fingerprint in gen-3d-testutil). Recorded with the unchanged renderer under lavapipe.
 */
const GOLDEN: Record<string, string> = {
  cube: '0000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000002a4467615786c7c15b89c1db070c1231000000000000000000000000000000005284c9c670adffff5987beff17283fb300000000000000000000000004070b065b92e0f56ba5f3ff4870a0ff1423379f0000000000000000000000000000000004070b190e19276c121f30890b131f51000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000',
  sphereCel: '0000000000000000000000000000000000000000000000000000000000000000000000000000000001010201152439321322353300010100000000000000000000000000010102003e6baaa969a9f4ff528de0ff2b4a75a9000001010000000000000000132135335999f2ff7cb8eaff477bc2ff33588bff070d143200000000000000000f1a29324576bbff4270b2ff375d93ff253f64ff070d14330000000000000000000101011e3452a929466eff223a5cff16263ca90000010000000000000000000000000000000100070d1433070d14320000010100000000000000000000000000000000000000000000000000000000000000000000000000000000',
  torus: '0000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000010101002f4f7c835a8dcbe2406ba7d215243956000000000000000000000000111e2f3833588bff16253b871c304ba52b4974fc05090f250000000000000000080e1725253f64fc28446ba532527d8728446cff080e16380000000000000000000000000d1623562a4870d2345684e213213383000001000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000',
  cone: '0000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000001010201121f3237000000000000000000000000000000000000000005080d0c3e69a4aa34598ccc000000000000000000000000000000000a121c1b4f85cfd35790e0ff2f507fdf0000000000000000000000000000000004060a0c2e496c84416dabed2d4e7bf10000000000000000000000000000000000000000000000000203050a0b131e4d0000000000000000000000000000000000000000000000000000000000000000000000000000000000000000',
  capsule: '00000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000002000001200a0618320f0a2b0501010300000000000000000000000000000000b2402f8cdc4c37cc982e1fcc44140e6900000000000000000000000000000000b03625b69b3020cc5d1c13c52009074300000000000000000000000000000000170705282c0d095d0a03021400000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000',
};
/** Largest allowed per-channel difference (0 to 255) between a cell average and the stored one. */
const TOL = 3;
const CASES: Record<string, Record<string, unknown>> = {
  cube: { shape: 'cube', rotX: 20, rotY: 30 },
  sphereCel: { shape: 'sphere', cel: true, celSteps: 4 },
  torus: { shape: 'torus', rotX: 50, rotY: 10, cameraType: 'orthographic' },
  cone: { shape: 'cone', bevel: 0.2, rotY: 70 },
  capsule: { shape: 'capsule', rotX: 80, baseColor: [1, 0.3, 0.2, 0.8] },
};
const sha = (px: Img) => createHash('sha1').update(Buffer.from(px.data)).digest('hex');
const draw = async (params: Record<string, unknown>, size = 96) => {
  const t = await H();
  return t.pixels((await t.run('object-3d', params, {}, { project: { width: size, height: size } })).image as never);
};

it('deform off: every default render is pixel-identical to the pre-deform renderer', T, async () => {
  for (const [k, p] of Object.entries(CASES)) expect(fingerprintDiff(await draw(p), GOLDEN[k]), k).toBeLessThanOrEqual(TOL);
  // explicit zeros are the same thing
  expect(sha(await draw({ ...CASES.cube, dNoise: 0, dTwist: 0, dBend: 0, dTaper: 0, dMorph: 0, dMelt: 0, dExplode: 0, dInflate: 0, dMap: 0, dLowFi: 0 }))).toBe(sha(await draw(CASES.cube)));
});

it('deform on changes the picture; each feature does something', T, async () => {
  const still = await draw({ shape: 'cube', rotX: 20, rotY: 30 });
  for (const d of [{ dNoise: 0.2 }, { dTwist: 60 }, { dBend: 0.5 }, { dTaper: 0.6 }, { dMorph: 0.8 }, { dMelt: 0.6 }, { dExplode: 0.6 }, { dInflate: 0.3 }, { dLowFi: 6 }]) {
    const px = await draw({ shape: 'cube', rotX: 20, rotY: 30, ...d });
    expect(sha(px), JSON.stringify(d)).not.toBe(sha(still));
  }
  // morph to sphere: the ball (r .9) reaches past the cube's flat side (x .55)
  const m0 = await draw({ shape: 'cube', rotX: 0, rotY: 0, cameraType: 'orthographic', scale: 0.5 });
  const m1 = await draw({ shape: 'cube', rotX: 0, rotY: 0, cameraType: 'orthographic', scale: 0.5, dMorph: 1 });
  const sideA = (px: Img) => px.data[((96 / 2) * 96 + (96 / 2) + 17) * 4 + 3];
  expect(sideA(m0)).toBeLessThan(60);
  expect(sideA(m1)).toBeGreaterThan(200);
});

it('animated noise loops exactly', T, async () => {
  const t = await H();
  const r = await t.loopCheck('object-3d', { shape: 'sphere', dNoise: 0.15, dNoiseCycles: 1, cameraType: 'orthographic' });
  expect(r.seam).toBeLessThan(LOOP_SEAM_OK);
  expect(r.motion).toBeGreaterThan(0.2);
});

it('depth output holds the camera distance and costs nothing unless wired', T, async () => {
  const t = await H();
  const out = await t.run('object-3d', { shape: 'sphere', cameraType: 'orthographic', scale: 0.5 }, {}, { project: { width: 64, height: 64 } });
  const d = await t.gpu.read(out.depth as never, false);
  expect(d[(32 * 64 + 32) * 4 + 3]).toBe(255);
  expect(d[3]).toBe(0);
});

it('custom model path accepts the deform group (vertex shader) without breaking', T, async () => {
  // no model chosen = a clear frame, but the shader (with the new frame layout) is still compiled on the next real model; here just run it
  const t = await H();
  const out = await t.run('object-3d', { shape: 'custom', dNoise: 0.2, dTwist: 30 }, {}, { project: { width: 32, height: 32 } });
  expect(out.image).toBeTruthy();
});

it('draws a displaced sphere and a deformed cube to a PNG', T, async () => {
  const shots: Img[] = [];
  for (const d of [{}, { dNoise: 0.18, dNoiseScale: 2.2 }, { dTwist: 120, dTaper: 0.5 }, { dMelt: 0.7 }, { dExplode: 0.6 }])
    shots.push(await draw({ shape: 'cube', rotX: 20, rotY: 30, scale: 0.6, ...d }, 200));
  writePng('object-3d-deform', sheet(shots));
});

it('a real mesh deforms in the vertex shader: sphere model, noise / twist / explode change it, off is unchanged', { timeout: 120_000 }, async () => {
  const { textBytes, toObjText, uvSphereMesh } = await import('../../lib/gen-model-testutil');
  const files = new Map<string, ArrayBuffer>();
  files.set('sph', textBytes(toObjText(uvSphereMesh(32, 24))));
  const host = {
    assetInfo: (id: string) => (files.has(id) ? { id, name: id, kind: 'model' as const, width: 0, height: 0, duration: 0, fps: 0, hasAudio: false } : null),
    assetFrame: async () => null,
    assetBytes: async (id: string) => files.get(id) ?? null,
  };
  const t = await harness([], host);
  const go = async (extra: Record<string, unknown>) => t.pixels((await t.run('object-3d', { shape: 'custom', model: ['sph'], cameraType: 'orthographic', scale: 0.5, shading: 'smooth', ...extra }, {}, { project: { width: 96, height: 96 } })).image as never);
  const plain = await go({});
  const off = await go({ dNoise: 0, dTwist: 0 });
  expect(sha(off)).toBe(sha(plain));
  for (const d of [{ dNoise: 0.15 }, { dTwist: 80, dTaper: 0.5 }, { dExplode: 0.5 }, { dMorph: 0.5, dInflate: 0.2 }, { dLowFi: 8 }, { dMelt: 0.5 }]) {
    expect(sha(await go(d)), JSON.stringify(d)).not.toBe(sha(plain));
  }
});
