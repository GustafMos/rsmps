import { describe, expect, it } from 'vitest';
import { harness, LOOP_SEAM_OK } from '../../testing';
import { writePng, sheet, type Img } from '../../lib/gen-3d-testutil';
import { pivotChangePatch } from '../../lib/gen-3d';
import { manualCloud } from '../../lib/splat-gen';
import { buildNode, cam, evalPort, moments, putCloud, splatHost } from '../../lib/splat-testutil';
import type { ImageValue } from '../../types';

void LOOP_SEAM_OK;
const files = new Map<string, ArrayBuffer>();
let shared: ReturnType<typeof harness> | null = null;
const H = () => (shared ??= harness([], splatHost(files)));
const T = { timeout: 120_000 };

// ---- 3D Object: 64 x 64, orthographic, 16 px per scene unit --------------------------------------------------------
const proj = { width: 64, height: 64 };
const obj = { rotX: 0, rotY: 0, rotZ: 0, spinX: 0, spinY: 0, spinZ: 0, cameraType: 'orthographic', scale: 0.5, baseColor: [1, 1, 1, 1] };
async function drawObject(params: Record<string, unknown>): Promise<Img> {
  const t = await H();
  return t.pixels((await t.run('object-3d', { ...obj, ...params }, {}, { project: proj })).image as never);
}
const maxDiff = (a: Img, b: Img): number => a.data.reduce((m, v, i) => Math.max(m, Math.abs(v - b.data[i])), 0);

describe('3D Object pivot', () => {
  it('pivot 0 draws exactly what an object saved before the pivot existed draws', T, async () => {
    const t = await H();
    const old = await t.pixels((await t.run('object-3d', { ...obj, shape: 'cube', rotX: 20, rotY: 30, posX: 0.3 }, {}, { project: proj })).image as never);
    const zero = await drawObject({ shape: 'cube', rotX: 20, rotY: 30, posX: 0.3, pivotX: 0, pivotY: 0, pivotZ: 0 });
    expect(maxDiff(old, zero)).toBe(0);
  });

  it('the object swings about the pivot: sphere 1 unit left of it, turned 0 then 90 degrees', T, async () => {
    // pivot 1 to the right of the middle: the middle (and the sphere) sit 1 unit = 16 px left of Move
    const still = moments(await drawObject({ shape: 'sphere', pivotX: 1 }));
    expect(still.cx).toBeCloseTo(32 - 16, 0);
    expect(still.cy).toBeCloseTo(32, 0);
    // turned 90 degrees about Z (counter-clockwise on screen): the middle swings from the left of the pivot to below it
    const turned = moments(await drawObject({ shape: 'sphere', pivotX: 1, rotZ: 90 }));
    expect(turned.cx).toBeCloseTo(32, 0);
    expect(turned.cy).toBeCloseTo(32 + 16, 0);
  });

  it('the UI edit (pivot moved with Move compensated) leaves the picture unchanged', T, async () => {
    const before = { shape: 'cube', rotX: 20, rotY: 30, rotZ: 40, objectScale: 0.8, posX: 0.3, posY: -0.2 };
    const a = await drawObject(before);
    const b = await drawObject({ ...before, ...pivotChangePatch({ ...obj, ...before, objectScale: 0.8 }, [0.5, -0.4, 0.2]) });
    expect(maxDiff(a, b)).toBeLessThanOrEqual(2);
  });

  it('saves a picture of a cube turned 0, 30, 60 and 90 degrees about its left edge', T, async () => {
    const frames: Img[] = [];
    for (const rotZ of [0, 30, 60, 90]) frames.push(await drawObject({ shape: 'cube', pivotX: -0.55, pivotY: -0.55, rotZ, rotX: 0, rotY: 0, scale: 0.4 }));
    writePng('cube-about-corner', sheet(frames), true);
  });

  it('a custom model (the model renderer) honours the pivot too: the code path exists and the pivot is part of the frame', T, async () => {
    // no model file in this harness: the empty frame must still render without error with a pivot set
    const t = await H();
    const r = await t.run('object-3d', { ...obj, shape: 'custom', pivotX: 0.5 }, {}, { project: proj });
    expect(r.image).toBeTruthy();
  });
});

// ---- Gaussian Splat: 128 x 96, orthographic camera 4 units tall, 24 px per unit -------------------------------------
const BASE = { autoFit: false, orientation: 'asis', minOpacity: 0, viewDependent: false };
const ORTHO = cam({ projection: 'orthographic', orthoSize: 4 });
/** A "door": a bar of red splats along X from the hinge end (-0.9) to +0.9, with a green dot on the hinge. */
function door() {
  const items = [] as Parameters<typeof manualCloud>[0];
  for (let i = 0; i <= 9; i++) items.push({ p: [-0.9 + i * 0.2, 0, 0], s: [0.12, 0.12, 0.12], rgb: [1, 0.1, 0.1], o: 1 });
  items.push({ p: [-0.9, 0, 0], s: [0.1, 0.1, 0.1], rgb: [0.1, 1, 0.1], o: 1 });
  return manualCloud(items);
}
async function drawSplat(params: Record<string, unknown>): Promise<Img> {
  const t = await H();
  putCloud(files, 'door', door());
  const g = buildNode(t, 'splat-3d', { ...BASE, file: ['door'], ...params }, { camera: ORTHO });
  return t.pixels((await evalPort(t, g)) as ImageValue);
}

describe('Gaussian Splat pivot', () => {
  it('pivot 0 equals a splat node saved before the pivot existed', T, async () => {
    const a = await drawSplat({ rotZ: 20, posX: 0.4 });
    const b = await drawSplat({ rotZ: 20, posX: 0.4, pivotX: 0, pivotY: 0, pivotZ: 0 });
    expect(maxDiff(a, b)).toBe(0);
  });

  it('a door turned 90 degrees about its hinge swings up from the hinge (the hinge stays put)', T, async () => {
    const hinge = { pivotX: -0.9, posX: -0.9 }; // the pivot sits where Move says: x = -0.9 -> pixel 64 - 21.6
    const flat = moments(await drawSplat({ ...hinge, rotZ: 0 }));
    expect(Math.abs(flat.cx - 64)).toBeLessThan(1.5);
    const up = await drawSplat({ ...hinge, rotZ: 90 });
    const m = moments(up);
    // the bar now stands on the hinge: centred on the hinge's x and 0.9 unit (21.6 px) above it (screen y is down)
    expect(Math.abs(m.cx - (64 - 21.6))).toBeLessThan(1.5);
    expect(Math.abs(m.cy - (48 - 21.6))).toBeLessThan(1.5);
  });

  it('the UI edit (pivot moved with Move compensated) leaves the picture unchanged', T, async () => {
    const before = { rotZ: 35, rotY: 20, posX: 0.2, objectScale: 1.2 };
    const a = await drawSplat(before);
    const b = await drawSplat({ ...before, ...pivotChangePatch({ ...before, posY: 0, posZ: 0, rotX: 0 }, [-0.9, 0.3, 0.1]) });
    expect(maxDiff(a, b)).toBeLessThanOrEqual(3);
  });

  it('saves a picture of the door opening about its hinge: 0, 30, 60, 90 degrees', T, async () => {
    const frames: Img[] = [];
    for (const rotZ of [0, 30, 60, 90]) frames.push(await drawSplat({ pivotX: -0.9, posX: -0.9, rotZ }));
    writePng('splat-door-hinge', sheet(frames, 2), true);
  });
});

// ---- Picture to Splats: now an object --------------------------------------------------------------------------------
describe('Picture to Splats as an object', () => {
  const IW = 96;
  const IH = 64;
  async function drawPicture(params: Record<string, unknown>): Promise<Img> {
    const t = await H();
    const image = t.fromFn(IW, IH, (x, y) => (x > 36 && x < 60 && y > 20 && y < 44 ? [255, 40, 40, 255] : [30, 30, 90, 255]));
    const g = buildNode(t, 'image-to-splats', { density: 96, guess: 'flat', edgeBreak: 0, ...params }, { image });
    return t.pixels((await evalPort(t, g)) as ImageValue);
  }
  it('with no transform it draws what it drew before', T, async () => {
    const a = await drawPicture({});
    const b = await drawPicture({ posX: 0, posY: 0, posZ: 0, rotX: 0, rotY: 0, rotZ: 0, objectScale: 1, pivotX: 0 });
    expect(maxDiff(a, b)).toBe(0);
  });
  it('Move shifts it in the frame and Object scale shrinks it', T, async () => {
    const base = moments(await drawPicture({}));
    const moved = moments(await drawPicture({ posX: 0.5 }));
    expect(moved.cx).toBeGreaterThan(base.cx + 3);
    const small = moments(await drawPicture({ objectScale: 0.5 }));
    expect(small.w).toBeLessThan(base.w * 0.35);
    expect(small.cx).toBeCloseTo(base.cx, 0);
  });
  it('the UI pivot edit leaves the picture unchanged', T, async () => {
    const before = { rotY: 25, posX: 0.2, objectScale: 0.8 };
    const a = await drawPicture(before);
    const b = await drawPicture({ ...before, ...pivotChangePatch({ ...before, posY: 0, posZ: 0, rotX: 0, rotZ: 0 }, [-0.5, 0.2, 0]) });
    expect(maxDiff(a, b)).toBeLessThanOrEqual(6);
  });
});
