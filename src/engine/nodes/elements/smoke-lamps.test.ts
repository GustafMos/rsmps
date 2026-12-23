/** Lamps and the sun on the smoke of a 3D Scene, in the normal picture and in Raytraced. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { gasPart } from '../../lib/model-value';
import { renderModelPartsFull } from '../../lib/model-render';
import { rtLimits, rtResetForTests } from '../../lib/raytrace/rt-render';
import { testAtlas } from '../../lib/raytrace/rt-testutil';
import { harness } from '../../testing';
import type { CameraValue, Host, ModelPart, ModelValue } from '../../types';
import scene from '../generate/scene-3d.node';

const T = 300_000;
const slow = rtLimits.tooSlowTileMs;
beforeEach(() => { rtLimits.tooSlowTileMs = Infinity; });
afterEach(() => { rtLimits.tooSlowTileMs = slow; rtResetForTests(); });
const noHost: Host = { assetInfo: () => null, assetFrame: async () => null };
let shared: ReturnType<typeof harness> | null = null;
const H = () => (shared ??= harness([], noHost));

const W = 96;
const HT = 64;
/** The camera sits on -z and looks into the screen; screen right = +x. */
const camera: CameraValue = { kind: 'camera', projection: 'perspective', fov: 40, orthoSize: 2, position: [0, 0.6, -5], target: [0, 0.6, 0], roll: 0, shift: [0, 0] };
/** Azimuth 0 = the sun stands on the camera's side (in front of the smoke), 180 = behind it. */
const FRONT = { lightAzimuth: 0, lightElevation: 30 };

interface Opts { lamps?: Record<string, unknown>[]; raytraced?: boolean; scene?: Record<string, unknown>; cube?: Record<string, unknown>; camera?: CameraValue }

/** A block of thin grey smoke (and a small floor far below, so there is something to trace) with these 3D Lights. */
async function draw(o: Opts = {}): Promise<Uint8ClampedArray> {
  const h = await H();
  const lampParts: ModelPart[] = [];
  for (const l of o.lamps ?? []) lampParts.push(...((await h.run('light-3d', l, {})).model as ModelValue).parts);
  const floor = (await h.run('object-3d', { shape: 'plane', objectScale: 0.3, rotX: 0, rotY: 0, rotZ: 0, posY: -1 }, {}, { port: 'model' } as never)).model as ModelValue;
  const defaults = Object.fromEntries(Object.entries(scene.params).map(([k, d]) => [k, (d as { default: unknown }).default]));
  const p = { ...defaults, ...FRONT, ambient: 0.1, ...o.scene };
  const cube = o.cube ? ((await h.run('object-3d', { shape: 'cube', ...o.cube }, {}, { port: 'model' } as never)).model as ModelValue).parts : [];
  h.gpu.begin('smoke-lamps');
  const gpu = h.gpu.facade();
  const a = testAtlas(gpu, 24, () => [1, 0]);
  const gas = gasPart({ atlas: a.gasAtlas.image, cols: a.cols, nx: 24, ny: 24, nz: 24, lo: [-0.8, -0.2, -0.8], hi: [0.8, 1.4, 0.8], time: 0, maxSteps: 48, lights: false,
    look: { smoke: [0.6, 0.6, 0.6], sigma: 1, flameGain: 0, fireSigma: 0, detail: 0, ambient: 0.1, exposure: 1, flame: [[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]] } });
  const ctx = { gpu, host: noHost, time: {} as never, item: { index: 0, count: 1 }, quality: 'final' as const, note: () => undefined, provisional: () => undefined };
  const r = await renderModelPartsFull(ctx, p as never, { width: W, height: HT, unit: 1 }, o.camera ?? camera, [...floor.parts, ...cube, gas, ...lampParts], { sky: null, skyBehind: false, shadows: false, shadowSoftness: 0.5, fireShadows: true, raytraced: o.raytraced === true, rtPasses: 64 });
  const data = new Uint8ClampedArray(await h.gpu.read(r.image, true));
  h.gpu.end();
  return data;
}

/** Brightness (times alpha) of the pixels x0..x1 (fractions of the width) across the middle of the smoke. */
function light(d: Uint8ClampedArray, x0 = 0.4, x1 = 0.6): number {
  let s = 0, n = 0;
  for (let y = Math.round(HT * 0.35); y < HT * 0.65; y++) for (let x = Math.round(W * x0); x < W * x1; x++) {
    const i = (y * W + x) * 4;
    s += ((d[i] + d[i + 1] + d[i + 2]) / 3) * (d[i + 3] / 255);
    n++;
  }
  return s / n;
}
const maxDiff = (a: Uint8ClampedArray, b: Uint8ClampedArray) => a.reduce((m, v, i) => Math.max(m, Math.abs(v - b[i])), 0);

const lamp = (posX: number, posZ: number, extra: Record<string, unknown> = {}) => ({ kind: 'point', posX, posY: 0.6, posZ, brightness: 4, reach: 8, color: [1, 1, 1, 1], ...extra });
const behind = lamp(0, 1.6);
const front = lamp(0, -1.6);

describe('smoke and lamps in a 3D Scene', () => {
  for (const raytraced of [false, true]) {
    const name = raytraced ? 'Raytraced' : 'normal';
    it(`${name}: a lamp behind the smoke brightens it, and more than the same lamp in front`, async () => {
      const none = light(await draw({ raytraced, scene: { sun: 0 } }));
      const b = light(await draw({ raytraced, scene: { sun: 0 }, lamps: [behind] }));
      const f = light(await draw({ raytraced, scene: { sun: 0 }, lamps: [front] }));
      console.log(`smoke lamps ${name}: none ${none.toFixed(1)}, behind ${b.toFixed(1)}, front ${f.toFixed(1)}`);
      // (really traced, not the normal picture handed back)
      if (raytraced) expect(maxDiff(await draw({ raytraced, lamps: [behind] }), await draw({ lamps: [behind] }))).toBeGreaterThan(3);
      expect(f).toBeGreaterThan(none + 3);
      expect(b).toBeGreaterThan(f * 1.25);
    }, T);

    it(`${name}: a strong warm lamp behind keeps its colour instead of burning to white`, async () => {
      const d = await draw({ raytraced, scene: { sun: 0, ambient: 0 }, lamps: [{ ...behind, brightness: 14, color: [1, 0.55, 0.2, 1] }] });
      let r = 0, b = 0;
      for (let y = Math.round(HT * 0.35); y < HT * 0.65; y++) for (let x = Math.round(W * 0.4); x < W * 0.6; x++) { r += d[(y * W + x) * 4]; b += d[(y * W + x) * 4 + 2]; }
      expect(b / r).toBeLessThan(0.7);
    }, T);

    it(`${name}: a pale warm lamp just behind stays warm in every pixel, thin smoke too`, async () => {
      const color = [1, 0.85, 0.65, 1];
      const d = await draw({ raytraced, scene: { sun: 0, ambient: 0 }, lamps: [{ ...behind, posZ: 1.2, brightness: 14, color, showLamp: false }] });
      let seen = 0, wrong = 0;
      // (the lowest rows show the small floor)
      for (let i = 0; i < W * Math.round(HT * 0.7) * 4; i += 4) {
        if (d[i + 3] < 60 || d[i] < 80) continue;
        seen++;
        // red > green > blue, as in the lamp: a channel that runs into the limit turns this to yellow and then to white
        if (d[i + 1] > d[i] * 0.97 || d[i + 2] > d[i] * 0.9) wrong++;
      }
      console.log(`warm lamp ${name}: ${wrong} of ${seen} pixels lost its colour`);
      expect(seen).toBeGreaterThan(300);
      expect(wrong / seen).toBeLessThan(0.05);
    }, T);

    it(`${name}: Sunlight 0 darkens the smoke, and a sun behind makes it glow`, async () => {
      const on = light(await draw({ raytraced }));
      const off = light(await draw({ raytraced, scene: { sun: 0 } }));
      const back = light(await draw({ raytraced, scene: { lightAzimuth: 180, lightElevation: 0 } }));
      expect(off).toBeLessThan(on * 0.8);
      expect(back).toBeGreaterThan(on * 1.15);
    }, T);

    it(`${name}: moving the lamp moves the light`, async () => {
      const left = await draw({ raytraced, scene: { sun: 0 }, lamps: [lamp(-1, 0.6)] });
      const right = await draw({ raytraced, scene: { sun: 0 }, lamps: [lamp(1, 0.6)] });
      expect(light(left, 0.36, 0.48)).toBeGreaterThan(light(left, 0.52, 0.64) * 1.2);
      expect(light(right, 0.52, 0.64)).toBeGreaterThan(light(right, 0.36, 0.48) * 1.2);
    }, T);
  }

  it('a model between a lamp and the smoke shadows it (a point lamp and a sun lamp)', async () => {
    const cube = { objectScale: 0.6, posX: -1.5, posY: 0.6, posZ: 0 };
    for (const l of [lamp(-2.6, 0, { brightness: 14 }), { ...lamp(-2.6, 0), kind: 'sun', aimX: 0, aimY: 0.6, aimZ: 0, brightness: 2.5 }]) {
      const open = light(await draw({ scene: { sun: 0 }, cube, lamps: [{ ...l, shadows: false }] }), 0.4, 0.5);
      const shaded = light(await draw({ scene: { sun: 0 }, cube, lamps: [l] }), 0.4, 0.5);
      expect(shaded).toBeLessThan(open * 0.8);
    }
  }, T);

  it('the flat (orthographic) camera glows from behind too', async () => {
    const flat: CameraValue = { ...camera, projection: 'orthographic', orthoSize: 3 };
    const b = light(await draw({ camera: flat, scene: { sun: 0 }, lamps: [behind] }));
    const f = light(await draw({ camera: flat, scene: { sun: 0 }, lamps: [front] }));
    expect(b).toBeGreaterThan(f * 1.25);
  }, T);

  it('a lamp out of reach changes nothing', async () => {
    const none = await draw();
    const far = await draw({ lamps: [lamp(6, 0, { reach: 1 })] });
    expect(maxDiff(none, far)).toBeLessThanOrEqual(1);
  }, T);

  it('without lamps, with the default sun in front, the picture is the one from before lamps lit smoke', async () => {
    const d = await draw();
    BEFORE.forEach(([x, y, rgba]) => rgba.forEach((v, c) => expect(Math.abs(d[(y * W + x) * 4 + c] - v), `pixel ${x},${y}`).toBeLessThanOrEqual(2)));
  }, T);
});

// pixels of that picture, taken with the code before this change
const BEFORE: [number, number, number[]][] = [[48,32,[130,130,130,186]],[40,24,[130,130,130,175]],[56,40,[128,128,128,159]],[36,32,[121,121,121,63]],[60,26,[115,115,115,31]],[48,18,[116,116,116,11]],[5,5,[0,0,0,0]]];
