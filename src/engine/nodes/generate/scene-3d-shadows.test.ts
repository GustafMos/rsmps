import { expect, it } from 'vitest';
import { createGraph } from '../../graph';
import { harness } from '../../testing';
import type { Edge, GraphDoc, ImageValue, NodeInstance } from '../../types';
import scene from './scene-3d.node';

const T = { timeout: 180_000 };
let shared: ReturnType<typeof harness> | null = null;
const H = () => (shared ??= harness());
const base = createGraph('t');
const proj = { ...base.project, width: 120, height: 120, loop: false };
const node = (id: string, type: string, params: Record<string, unknown> = {}): NodeInstance => ({ id, type, x: 0, y: 0, params });
const wire = (n: number, from: string, fp: string, to: string, tp: string): Edge => ({ id: `e${n}`, from: { node: from, port: fp }, to: { node: to, port: tp } });

// a big floor, a cube floating above it, the sun straight above (a little tilted) and a camera looking down at the floor
const floor = node('f', 'object-3d', { shape: 'plane', objectScale: 4, rotX: 0, colorMode: 'override', baseColor: [1, 1, 1, 1], posY: -1 });
const cube = node('c', 'object-3d', { shape: 'cube', objectScale: 0.6, posY: 0.2, colorMode: 'override', baseColor: [1, 1, 1, 1] });
const cam = node('k', 'camera', { rig: 'orbit', projection: 'orthographic', orthoSize: 6, elevation: 89, azimuth: 0, distance: 10, targetY: -1 });
const doc = (sceneParams: Record<string, unknown>): GraphDoc => ({
  ...base,
  project: proj,
  nodes: [floor, cube, cam, node('s', 'scene-3d', { lightElevation: 50, lightAzimuth: 90, ambient: 0.2, ...sceneParams })],
  edges: [wire(1, 'f', 'model', 's', 'models'), wire(2, 'c', 'model', 's', 'models'), wire(3, 'k', 'camera', 's', 'camera')],
});
async function px(g: GraphDoc) {
  const t = await H();
  return t.pixels((await t.evalGraph(g, 's', { port: 'image' })) as ImageValue);
}

it('Shadows is an off-by-default switch with a softness next to it', () => {
  expect(scene.params.shadows).toMatchObject({ type: 'bool', default: false });
  expect(scene.params.shadowSoftness).toMatchObject({ advanced: true });
});

it('with Shadows on, a cube above the floor darkens the floor under it; with Shadows off it does not', async () => {
  const off = await px(doc({ shadows: false }));
  const on = await px(doc({ shadows: true }));
  const lum = (p: { at: (x: number, y: number) => number[] }, x: number, y: number) => p.at(x, y)[0] + p.at(x, y)[1] + p.at(x, y)[2];
  // far corner of the floor stays lit either way
  const corner = lum(on, 10, 10);
  expect(corner).toBeGreaterThan(300);
  expect(Math.abs(lum(off, 10, 10) - corner)).toBeLessThan(15);
  expect(on.at(10, 10)[3]).toBe(255);
  // the sun is low on one side, so the shadow lands beside the cube, on the floor (not hidden under it)
  expect(lum(off, 39, 62)).toBeGreaterThan(300);
  expect(lum(on, 39, 62)).toBeLessThan(lum(off, 39, 62) * 0.6);
}, T.timeout);

// a small cube resting on a floor far wider than what the camera looks at: the case the sharp maps are for
const desk = (sceneParams: Record<string, unknown>): GraphDoc => ({
  ...base,
  project: proj,
  nodes: [
    node('f', 'object-3d', { shape: 'plane', objectScale: 30, rotX: 0, colorMode: 'override', baseColor: [1, 1, 1, 1], posY: -1 }),
    node('c', 'object-3d', { shape: 'cube', objectScale: 0.4, posY: -0.8, colorMode: 'override', baseColor: [1, 1, 1, 1] }),
    node('k', 'camera', { rig: 'orbit', projection: 'orthographic', orthoSize: 2, elevation: 89, azimuth: 0, distance: 10, targetY: -1 }),
    node('s', 'scene-3d', { lightElevation: 40, lightAzimuth: 90, ambient: 0.2, shadows: true, ...sceneParams }),
  ],
  edges: [wire(1, 'f', 'model', 's', 'models'), wire(2, 'c', 'model', 's', 'models'), wire(3, 'k', 'camera', 's', 'camera')],
});
const dark = (p: { at: (x: number, y: number) => number[] }, lit: number) => {
  let n = 0;
  for (let y = 0; y < 120; y++) for (let x = 0; x < 120; x++) if (p.at(x, y)[0] < lit * 0.6) n++;
  return n;
};

it('Shadow detail: new scenes are Sharp, saved ones stay Classic', () => {
  expect(scene.params.shadowDetail).toMatchObject({ default: 'sharp', absent: 'classic' });
});

it('Sharp gives a small thing on a wide floor its shadow, with a harder edge than Classic', async () => {
  const classic = await px(desk({ shadowSoftness: 0.5 }));
  const sharp = await px(desk({ shadowSoftness: 0.5, shadowDetail: 'sharp' }));
  const lit = sharp.at(5, 5)[0];
  expect(Math.abs(classic.at(5, 5)[0] - lit)).toBeLessThan(10); // no acne on the lit floor
  expect(dark(sharp, lit)).toBeGreaterThan(dark(classic, lit) * 1.1);
}, T.timeout);

it('Contact shading darkens the floor where the cube stands, not the open floor and not the empty background', async () => {
  // seen from the side: the screen-space pass knows only what the camera sees
  const low = (p: Record<string, unknown>): GraphDoc => {
    const g = desk(p);
    return { ...g, nodes: g.nodes.map((n) => (n.id === 'k' ? { ...n, params: { ...n.params, elevation: 30, azimuth: 30 } } : n)) };
  };
  const off = await px(low({ shadows: false }));
  const on = await px(low({ shadows: false, contactShading: 1 }));
  expect(Math.abs(on.at(5, 5)[0] - off.at(5, 5)[0])).toBeLessThan(3);
  let darkened = 0;
  for (let y = 0; y < 120; y++) for (let x = 0; x < 120; x++) if (off.at(x, y)[0] - on.at(x, y)[0] > 15) darkened++;
  expect(darkened).toBeGreaterThan(30);
  const lone = (contactShading: number): GraphDoc => ({ ...desk({ contactShading }), edges: [wire(2, 'c', 'model', 's', 'models'), wire(3, 'k', 'camera', 's', 'camera')] });
  expect((await px(lone(1))).at(5, 5)).toEqual([0, 0, 0, 0]);
}, T.timeout);
