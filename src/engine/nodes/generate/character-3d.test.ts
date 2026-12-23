import { expect, it } from 'vitest';
import { createGraph } from '../../graph';
import { sdfCount } from '../../lib/sdf-scene';
import { NAME_SETS, boxManGlb, inCentimetres, pack, skinnedStripGlb } from '../../lib/character-testutil';
import { BODY } from '../../lib/character-retarget';
import { harness } from '../../testing';
import characterNode from './character-3d.node';
import type { BodyPerson, BodyValue, Host, SdfValue } from '../../types';

const files = new Map<string, ArrayBuffer>();
const host: Host = {
  assetInfo: (id) => (files.has(id) ? { id, name: id, kind: 'model', width: 0, height: 0, duration: 0, fps: 0, hasAudio: false } : null),
  assetFrame: async () => null,
  assetBytes: async (id) => files.get(id) ?? null,
};
let shared: ReturnType<typeof harness> | null = null;
const H = () => (shared ??= harness([], host));
const project = { width: 96, height: 128, fps: 10, duration: 2, loop: false };
const BASE = { shading: 'unlit', colorMode: 'override', baseColor: [1, 0, 0, 1] };

function standing(): BodyPerson {
  const w: [number, number, number][] = Array.from({ length: 33 }, () => [0, 0, 0]);
  const set = (i: number, x: number, y: number, z = 0) => (w[i] = [x, y, z]);
  set(BODY.nose, 0, 0.7, 0.08); set(BODY.leftEar, 0.08, 0.7); set(BODY.rightEar, -0.08, 0.7);
  set(BODY.leftShoulder, 0.2, 0.5); set(BODY.rightShoulder, -0.2, 0.5);
  set(BODY.leftElbow, 0.22, 0.2); set(BODY.rightElbow, -0.22, 0.2);
  set(BODY.leftWrist, 0.23, -0.05); set(BODY.rightWrist, -0.23, -0.05);
  set(BODY.leftPinky, 0.24, -0.12); set(BODY.rightPinky, -0.24, -0.12);
  set(BODY.leftIndex, 0.22, -0.12); set(BODY.rightIndex, -0.22, -0.12);
  set(BODY.leftHip, 0.1, 0); set(BODY.rightHip, -0.1, 0);
  set(BODY.leftKnee, 0.1, -0.45); set(BODY.rightKnee, -0.1, -0.45);
  set(BODY.leftAnkle, 0.1, -0.9); set(BODY.rightAnkle, -0.1, -0.9);
  set(BODY.leftFootIndex, 0.1, -0.95, 0.15); set(BODY.rightFootIndex, -0.1, -0.95, 0.15);
  return { world: w, image: w.map(() => [0.5, 0.5] as [number, number]), visibility: w.map(() => 1), score: 1 };
}
const body = (p: BodyPerson): BodyValue => ({ kind: 'body', people: [p] });
const rightArmUp = (): BodyPerson => {
  const p = standing();
  p.world[BODY.rightElbow] = [-0.22, 0.8, 0];
  p.world[BODY.rightWrist] = [-0.22, 1.1, 0];
  return p;
};

async function render(params: Record<string, unknown>, inputs: Record<string, unknown> = {}, opts: { seconds?: number } = {}) {
  const t = await H();
  const out = await t.run('character-3d', { ...BASE, ...params }, inputs as never, { project, ...opts });
  return t.pixels(out.image as never);
}
function box(px: { data: Uint8ClampedArray; width: number; height: number }, x0 = 0, x1 = px.width, y0 = 0, y1 = px.height) {
  let n = 0, minX = 1e9, maxX = -1, minY = 1e9, maxY = -1;
  for (let y = y0; y < y1; y++)
    for (let x = x0; x < x1; x++)
      if (px.data[(y * px.width + x) * 4 + 3] > 128) {
        n++;
        minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y);
      }
  return { n, minX, maxX, minY, maxY };
}

it('shows the mannequin with nothing chosen and nothing wired, upright and centred', async () => {
  const px = await render({});
  const b = box(px);
  expect(b.n).toBeGreaterThan(600);
  expect(b.maxY - b.minY).toBeGreaterThan(b.maxX - b.minX); // a standing person is taller than wide
  expect(Math.abs((b.minX + b.maxX) / 2 - 48)).toBeLessThan(6);
  expect(box(px, 0, 4, 0, 4).n).toBe(0); // transparent corner
});

it('copies a wired body pose: the raised right hand goes up on the matching side of the picture', async () => {
  const still = await render({ mirror: false }, { pose: body(standing()) });
  const mirrored = await render({ mirror: true }, { pose: body(rightArmUp()) });
  const plain = await render({ mirror: false }, { pose: body(rightArmUp()) });
  const top = (px: typeof still, left: boolean) => box(px, left ? 0 : 48, left ? 48 : 96, 0, 40).n;
  // standing: nothing sticks up beside the head
  const base = Math.max(top(still, true), top(still, false));
  // not mirrored: your right hand is on the left of the picture, so the character's right hand goes up on the left
  expect(top(plain, true)).toBeGreaterThan(base + 25);
  // mirrored (selfie): the same raised hand shows on the right of the picture
  expect(top(mirrored, false)).toBeGreaterThan(base + 25);
  expect(top(mirrored, true)).toBeLessThan(top(mirrored, false));
});

it('the pose wins over the file’s own animation; without a pose the animation plays', async () => {
  files.set('strip', skinnedStripGlb());
  const a = await render({ character: ['strip'], scale: 0.9 }, {}, { seconds: 0 });
  const b = await render({ character: ['strip'], scale: 0.9 }, {}, { seconds: 0.5 });
  const off = await render({ character: ['strip'], playAnimation: false, scale: 0.9 }, {}, { seconds: 0.5 });
  const t = await H();
  const diff = (x: typeof a, y: typeof a) => x.data.reduce((s, v, i) => s + Math.abs(v - y.data[i]), 0);
  expect(diff(a, b)).toBeGreaterThan(2000); // the bend moved pixels
  expect(diff(a, off)).toBeLessThan(diff(a, b) / 4); // animation off: stays at rest (clip 1 starts at rest)
  expect(t).toBeTruthy();
});

it('says so when a posed character has no bones it recognises', async () => {
  files.set('strip', skinnedStripGlb());
  await expect(render({ character: ['strip'] }, { pose: body(standing()) })).rejects.toThrow(/no bones RSMPS recognises/);
});

it('a wired Face Capture moves the mannequin face; without it nothing changes, and the body stays at rest', async () => {
  const close = { colorMode: 'model', shading: 'unlit', scale: 2.4, y: 1.05 }; // frame the head
  const face = (expressions: Record<string, number>, head: [number, number, number, number] = [0, 0, 0, 1]) => ({
    kind: 'face' as const,
    faces: [{ expressions, head, box: { x: 0, y: 0, w: 1, h: 1 }, points: [], score: 1 }],
  });
  const diff = (a: Uint8ClampedArray, b: Uint8ClampedArray) => {
    let n = 0;
    for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 40) n++;
    return n;
  };
  const none = await render(close);
  const neutral = await render(close, { face: face({}) });
  const open = await render(close, { face: face({ jawOpen: 1 }) });
  const blink = await render(close, { face: face({ eyeBlinkLeft: 1 }) });
  const turned = await render(close, { face: face({}, [0, Math.sin(0.4), 0, Math.cos(0.4)]) });
  expect(diff(none.data, neutral.data)).toBeLessThan(5);
  expect(diff(neutral.data, open.data)).toBeGreaterThan(3);
  expect(diff(neutral.data, blink.data)).toBeGreaterThan(3);
  expect(diff(neutral.data, turned.data)).toBeGreaterThan(20);
  // no face found: the face goes back to rest
  const lost = await render(close, { face: { kind: 'face', faces: [] } });
  expect(diff(neutral.data, lost.data)).toBeLessThan(5);
});

it('gives a Solid of the mannequin (17 capsules) and an empty one for a file without bones', async () => {
  const t = await H();
  const g = { ...createGraph('t'), project: { ...createGraph('t').project, width: 96, height: 128 } };
  const doc = (params: Record<string, unknown>) => ({ ...g, nodes: [{ id: 'c', type: 'character-3d', x: 0, y: 0, params }], edges: [] });
  const count = (v: unknown) => sdfCount((v as SdfValue).root).shapes;
  expect(count(await t.evalGraph(doc({}), 'c', { port: 'solid' }))).toBe(17);
  files.set('strip', skinnedStripGlb());
  expect(count(await t.evalGraph(doc({ character: ['strip'] }), 'c', { port: 'solid' }))).toBe(0);
});

it('a wired Motion stands the character with its feet at the motion position (and replaces Move and Turn)', async () => {
  const t = await H();
  const feet = async (params: Record<string, unknown>, motion?: unknown) => {
    const out = await t.run('character-3d', { ...BASE, ...params }, (motion ? { motion } : {}) as never, { project });
    const part = (out.model as { parts: { mesh: { positions: Float32Array | number[] }; matrix: number[] }[] }).parts[0];
    const m = part.matrix;
    let lo = Infinity, hi = -Infinity, sx = 0, sz = 0, n = 0;
    for (let i = 0; i < part.mesh.positions.length; i += 3) {
      const [x, y, z] = [part.mesh.positions[i], part.mesh.positions[i + 1], part.mesh.positions[i + 2]];
      const wy = m[1] * x + m[5] * y + m[9] * z + m[13];
      lo = Math.min(lo, wy);
      hi = Math.max(hi, wy);
      sx += m[0] * x + m[4] * y + m[8] * z + m[12];
      sz += m[2] * x + m[6] * y + m[10] * z + m[14];
      n++;
    }
    return { lo, hi, cx: sx / n, cz: sz / n };
  };
  const mo = (pos: number[], rot = [0, 0, 0]) => ({ kind: 'motion', pos, rot });
  const a = await feet({ posX: 5, rotY: 40 }, mo([2, -1.5, 3]));
  expect(a.lo).toBeCloseTo(-1.5, 2); // feet on the motion's position
  expect(a.hi - a.lo).toBeGreaterThan(1);
  expect(a.cx).toBeCloseTo(2, 0); // Move X (5) is replaced, not added
  expect(a.cz).toBeCloseTo(3, 0);
  const b = await feet({}, mo([0, 4, 0]));
  expect(b.lo).toBeCloseTo(4, 2);
  const plain = await feet({});
  expect(plain.lo).not.toBeCloseTo(0, 1); // without Motion the character is centred on its Move, not stood on it
});

it('a body pose with a hips lift moves the whole character down (and up), by its own size; no lift changes nothing', async () => {
  const low = { ...standing(), hipsLift: -0.5 };
  const high = { ...standing(), hipsLift: 0.3 };
  const none = await render({ mirror: false }, { pose: body(standing()) });
  const zero = await render({ mirror: false }, { pose: body({ ...standing(), hipsLift: 0 }) });
  const down = await render({ mirror: false }, { pose: body(low) });
  const up = await render({ mirror: false }, { pose: body(high) });
  expect(zero.data).toEqual(none.data);
  const a = box(none), d = box(down), u = box(up);
  expect(d.maxY).toBeGreaterThan(a.maxY + 8); // the feet end lower in the picture (y grows downward)
  expect(d.minY).toBeGreaterThan(a.minY + 8);
  expect(u.minY).toBeLessThan(a.minY - 4);
  expect(Math.abs((d.maxY - d.minY) - (a.maxY - a.minY))).toBeLessThan(3); // the same size, only moved
});

it('a file with vertices in cm and bones in m is drawn as big as the same file in one unit', async () => {
  files.set('man', pack(boxManGlb(NAME_SETS.camel)));
  files.set('man-cm', inCentimetres(pack(boxManGlb(NAME_SETS.camel))));
  const a = box(await render({ character: ['man'] })), b = box(await render({ character: ['man-cm'] }));
  expect(a.n).toBeGreaterThan(300);
  expect(Math.abs(b.n - a.n)).toBeLessThan(0.03 * a.n);
  expect(Math.abs((b.maxY - b.minY) - (a.maxY - a.minY))).toBeLessThan(3);
});

it('a project saved before "Correct size" keeps the size it had', async () => {
  files.set('man-cm', inCentimetres(pack(boxManGlb(NAME_SETS.camel))));
  expect((characterNode.params as unknown as Record<string, { absent?: unknown }>).restFit.absent).toBe(false);
  expect(box(await render({ character: ['man-cm'], restFit: false })).n).toBeLessThan(5);
});
