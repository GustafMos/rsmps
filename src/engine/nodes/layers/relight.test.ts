import { describe, expect, it } from 'vitest';
import type { LightSpec } from '../../lib/lights';
import { lightPart, modelValue } from '../../lib/model-value';
import { RELIGHT_CAMERA } from '../../lib/relight';
import { harness, type Harness } from '../../testing';
import type { ImageValue, ModelValue } from '../../types';

const W = 96;
const H = 96;
const ID = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

/** A white point lamp as the Light node sends it, aimed at the middle. */
const lamp = (o: Partial<LightSpec> & { brightness?: number } = {}, matrix = ID): ModelValue => {
  const pos = o.pos ?? [-3, 0, -2];
  const len = Math.hypot(...pos) || 1;
  const b = o.brightness ?? 14;
  return modelValue([lightPart({ kind: 'point', pos, dir: [-pos[0] / len, -pos[1] / len, -pos[2] / len], color: [b, b, b], reach: 40, coneCos: [-1, -1], size: 0.1, width: 0.2, height: 0.2, right: [1, 0, 0], up: [0, 1, 0], shadows: true, ...o }, matrix)]);
};
const plain = { keep: 0, haze: 0, shininess: 0, detail: 0, smooth: 0, round: 0 };

/** A ball bulging out of a far wall. */
const sphere = (t: Harness) => t.fromFn(W, H, (x, y) => {
  const r = Math.hypot(x + 0.5 - W / 2, y + 0.5 - H / 2) / (W * 0.35);
  const d = r < 1 ? Math.round(255 * (0.5 + 0.4 * Math.sqrt(1 - r * r))) : 25;
  return [d, d, d, 255];
});
/** A square block near the camera in front of a far wall. */
const block = (t: Harness) => t.fromFn(W, H, (x, y) => {
  const d = x >= 36 && x < 60 && y >= 36 && y < 60 ? 230 : 25;
  return [d, d, d, 255];
});

const run = async (t: Harness, depth: ImageValue, params: Record<string, unknown>, lights: ModelValue | null, picture = t.solid(W, H, [180, 180, 180, 255]), more: Record<string, unknown> = {}) => {
  const inputs: Record<string, never> = { image: picture as never, depth: depth as never, ...(more as Record<string, never>) };
  if (lights) inputs.lights = lights as never;
  const out = await t.run('relight', { ...plain, ...params }, inputs);
  return { image: await t.pixels(out.image as ImageValue), light: out.light ? await t.pixels(out.light as ImageValue) : null };
};

describe('relight', () => {
  it('a light from the left lights the left of a ball', async () => {
    const t = await harness();
    const { image } = await run(t, sphere(t), {}, lamp());
    expect(image.at(28, 48)[0]).toBeGreaterThan(image.at(68, 48)[0] + 40);
  });

  it('a near block shadows the wall away from the light', async () => {
    const t = await harness();
    const on = await run(t, block(t), { shadows: true }, lamp({ pos: [-3, 0, -2] }));
    const off = await run(t, block(t), { shadows: false }, lamp({ pos: [-3, 0, -2] }));
    // the wall right of the block is in its shadow (offset by the block standing out); left of it is not
    expect(on.image.at(76, 48)[0]).toBeLessThan(off.image.at(76, 48)[0] * 0.6);
    expect(Math.abs(on.image.at(20, 48)[0] - off.image.at(20, 48)[0])).toBeLessThan(4);
  });

  it('a light behind the block does not light its front but lights the wall', async () => {
    const t = await harness();
    const { image } = await run(t, block(t), {}, lamp({ pos: [0, 0, 0] }));
    expect(image.at(48, 48)[0]).toBeLessThan(8);
    expect(image.at(72, 48)[0]).toBeGreaterThan(60);
  });

  it('a light behind a near thing draws a rim along its outline', async () => {
    const t = await harness();
    const behind = lamp({ pos: [-1.2, 0, 0.2] });
    const { image } = await run(t, block(t), { round: 0.8 }, behind);
    // the block's left edge catches it, the middle of its front does not
    expect(image.at(36, 48)[0]).toBeGreaterThan(image.at(48, 48)[0] + 40);
  });

  it('a lamp behind the wall still rims the ball: its backdrop is a thin sheet', async () => {
    const t = await harness();
    const picture = t.solid(W, H, [180, 180, 180, 255]);
    const { image } = await run(t, sphere(t), { keep: 0.2, round: 0.8 }, lamp({ pos: [0, 0.3, 2] }), picture);
    const middle = image.at(48, 48)[0];
    // the brightest pixel across the ball's top outline (radius 0.35 of the width)
    const outline = Math.max(...[13, 14, 15, 16, 17].map((y) => image.at(48, y)[0]));
    expect(outline).toBeGreaterThan(middle + 25);
  });

  it('a strong blue lamp stays blue instead of burning to white', async () => {
    const t = await harness();
    const { image } = await run(t, sphere(t), {}, lamp({ color: [25, 50, 250] }));
    const [r, , b] = image.at(32, 48);
    expect(b).toBeGreaterThan(230);
    expect(b - r).toBeGreaterThan(50);
  });

  it('with the original light kept and no brightness the picture is unchanged', async () => {
    const t = await harness();
    const picture = t.fromFn(W, H, (x, y) => [(x * 3) % 256, (y * 5) % 256, 255, x < 8 ? 128 : 255]);
    const before = await t.pixels(picture);
    const { image } = await run(t, sphere(t), { keep: 1, haze: 0.5, shininess: 0.5 }, lamp({ brightness: 0 }), picture);
    let worst = 0;
    for (let i = 0; i < image.data.length; i++) worst = Math.max(worst, Math.abs(image.data[i] - before.data[i]));
    expect(worst).toBeLessThanOrEqual(1);
  });

  it('gives a picture and the added light alone, both finite, and keeps transparency', async () => {
    const t = await harness();
    const picture = t.fromFn(W, H, (x) => [200, 100, 50, x < 10 ? 0 : 255]);
    const { image, light } = await run(t, sphere(t), { haze: 0.3, shininess: 0.3 }, lamp(), picture);
    expect(image.at(2, 48)[3]).toBe(0);
    expect(image.at(40, 48)[3]).toBe(255);
    expect(light).not.toBeNull();
    expect([...light!.data].some((v) => v > 0)).toBe(true);
    for (const v of [...image.data, ...light!.data]) expect(Number.isFinite(v)).toBe(true);
    // black where no lamp reaches: the pass holds only the added light
    const dark = await run(t, sphere(t), {}, lamp({ brightness: 0 }), picture);
    expect(dark.light!.at(48, 48).slice(0, 3)).toEqual([0, 0, 0]);
  });

  it('a lamp behind a near thing has its glow hidden', async () => {
    const t = await harness();
    const behind = await run(t, block(t), { haze: 1 }, lamp({ pos: [0, 0, 0], brightness: 4 }));
    const front = await run(t, block(t), { haze: 1 }, lamp({ pos: [0, 0, -1.6], brightness: 4 }));
    expect(front.light!.at(48, 48)[0]).toBeGreaterThan(behind.light!.at(48, 48)[0] + 60);
  });

  it('shows a lit ball when added alone, and lights a picture with its own key light and guessed depth', async () => {
    const t = await harness();
    const alone = await t.run('relight', {}, {});
    const px = await t.pixels(alone.image as ImageValue);
    let lo = 255;
    let hi = 0;
    for (let i = 0; i < px.data.length; i += 4) {
      lo = Math.min(lo, px.data[i]);
      hi = Math.max(hi, px.data[i]);
    }
    expect(hi - lo).toBeGreaterThan(60);
    const lit = await t.run('relight', {}, { image: t.scene(W, H) });
    expect((await t.pixels(lit.image as ImageValue)).data.some((v) => v > 0)).toBe(true);
  });

  it('"Only here" keeps the rest of the picture as it was', async () => {
    const t = await harness();
    const picture = t.solid(W, H, [120, 120, 120, 255]);
    const mask = t.fromFn(W, H, (x) => (x < W / 2 ? [255, 255, 255, 255] : [0, 0, 0, 255]));
    const { image } = await run(t, sphere(t), {}, lamp(), picture, { mask: { ...mask, kind: 'mask' } });
    expect(Math.abs(image.at(75, 48)[0] - 120)).toBeLessThanOrEqual(1);
    expect(Math.abs(image.at(20, 48)[0] - 120)).toBeGreaterThan(20);
  });

  it('a wired camera is used, orthographic too', async () => {
    const t = await harness();
    const base = { kind: 'camera', projection: 'perspective', fov: 40, orthoSize: 3, position: [0, 0, -4.5], target: [0, 0, 0], roll: 0, shift: [0, 0] };
    const out = async (camera: Record<string, unknown> | null) => (await run(t, sphere(t), { useCamera: true }, lamp(), undefined, camera ? { camera } : {})).image.data;
    const own = await out(null);
    expect(await out(base)).toEqual(own);
    for (const other of [{ ...base, position: [3, 0, -3.4] }, { ...base, projection: 'orthographic' }]) {
      const d = await out(other);
      let changed = 0;
      for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i] - own[i]) > 8) changed++;
      expect(changed).toBeGreaterThan(200);
    }
  });

  it('a lamp moved by its part matrix (as Group 3D does) lights from the new place', async () => {
    const t = await harness();
    // moved 6 to the right: from the left side of the ball to its right side
    const moved = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 6, 0, 0, 1];
    const { image } = await run(t, sphere(t), {}, lamp({ pos: [-3, 0, -2] }, moved));
    expect(image.at(68, 48)[0]).toBeGreaterThan(image.at(28, 48)[0] + 40);
  });

  it('a wired model with no lamp gives no light and says so', async () => {
    const t = await harness();
    const { image } = await run(t, sphere(t), {}, modelValue([]));
    expect(image.at(48, 48).slice(0, 3)).toEqual([0, 0, 0]);
  });

  it('every kind of Light node lights Relight', async () => {
    const t = await harness();
    for (const kind of ['sun', 'point', 'spot', 'area']) {
      const made = await t.run('light-3d', { kind, posX: -2, posZ: -1.5, brightness: kind === 'sun' ? 2.5 : 6 }, {});
      const { image } = await run(t, sphere(t), {}, made.model as ModelValue);
      expect(image.at(40, 48)[0]).toBeGreaterThan(30);
    }
  });

  it('a sharp depth step under even light draws no dark outline', async () => {
    const t = await harness();
    // near on the left, far on the right, one antialiased column between them
    const depth = t.fromFn(W, H, (x) => {
      const d = x < 48 ? 204 : x === 48 ? 128 : 51;
      return [d, d, d, 255];
    });
    const sun = lamp({ kind: 'sun', pos: [0, 0, -3], dir: [0, 0, 1], color: [0.6, 0.6, 0.6] });
    // every other setting at its default: round edges, surface detail, smoothing
    const out = await t.run('relight', { keep: 0, haze: 0, shininess: 0 }, { image: t.solid(W, H, [180, 180, 180, 255]), depth, lights: sun as never });
    const image = await t.pixels(out.image as ImageValue);
    for (const y of [20, 48, 75]) {
      const floor = Math.min(image.at(30, y)[0], image.at(66, y)[0]);
      expect(floor).toBeGreaterThan(80);
      for (let x = 30; x <= 66; x++) expect(image.at(x, y)[0], `x ${x} y ${y}`).toBeGreaterThanOrEqual(floor - 4);
    }
  });

  it('a flat wall sent along by a 3D Scene (Output AOVs) is lit as a flat wall', async () => {
    const t = await harness();
    const wall = await t.run('object-3d', { shape: 'plane', objectScale: 8, rotX: -90, rotY: 0, rotZ: 0 }, {});
    // a wide lens, where reading a ray distance as a forward one would bow the wall clearly
    const wide = { ...RELIGHT_CAMERA, fov: 75 };
    const scene = await t.run('scene-3d', { sendLayers: true }, { models: [wall.model as never], camera: wide as never, size: t.solid(W, H, [0, 0, 0, 255]) });
    const sun = lamp({ kind: 'sun', pos: [0, 0, -3], dir: [0, 0, 1], color: [0.6, 0.6, 0.6] });
    // a grey picture carrying the scene's depth layer, so only the shape shows
    const picture = { ...t.solid(W, H, [180, 180, 180, 255]), layers: (scene.image as ImageValue).layers };
    const out = await t.run('relight', { keep: 0, haze: 0, shininess: 0, useCamera: true }, { image: picture as never, lights: sun as never, camera: wide as never });
    expect((scene.image as ImageValue).width).toBe(W);
    const image = await t.pixels(out.image as ImageValue);
    let lo = 255;
    let hi = 0;
    for (let y = 8; y < H - 8; y++) for (let x = 8; x < W - 8; x++) {
      lo = Math.min(lo, image.at(x, y)[0]);
      hi = Math.max(hi, image.at(x, y)[0]);
    }
    expect(lo).toBeGreaterThan(80);
    expect(hi - lo).toBeLessThanOrEqual(2);
  });
});
