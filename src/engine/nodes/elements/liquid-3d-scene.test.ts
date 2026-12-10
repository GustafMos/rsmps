import { expect, it } from 'vitest';
import { createGraph } from '../../graph';
import { harness } from '../../testing';
import { canPutInScene } from '../../lib/scene-setup';
import type { Edge, GraphDoc, ImageValue, ModelValue, NodeInstance } from '../../types';
import liquid from './liquid-3d.node';

const T = { timeout: 240_000 };
let shared: ReturnType<typeof harness> | null = null;
const H = () => (shared ??= harness());
const base = createGraph('t');
const proj = { ...base.project, fps: 24, width: 96, height: 72, loop: false };
const node = (id: string, type: string, params: Record<string, unknown> = {}): NodeInstance => ({ id, type, x: 0, y: 0, params });
const wire = (n: number, from: string, fp: string, to: string, tp: string): Edge => ({ id: `e${n}`, from: { node: from, port: fp }, to: { node: to, port: tp } });
const doc = (nodes: NodeInstance[], edges: Edge[]): GraphDoc => ({ ...base, project: proj, nodes, edges });
function half(h: number): number {
  const e = (h >> 10) & 31;
  const m = h & 1023;
  const v = e === 0 ? m * 2 ** -24 : 2 ** (e - 15) * (1 + m / 1024);
  return h & 0x8000 ? -v : v;
}
const SEC = 1.2;
const liq = (extra: Record<string, unknown> = {}) => node('l', 'liquid-3d', extra);
const scene = (extra: Record<string, unknown> = {}) => node('s', 'scene-3d', extra);
const justLiquid = (extra: Record<string, unknown> = {}) => doc([liq(extra), scene(), cam], [wire(1, 'l', 'model', 's', 'models'), wire(9, 'cam', 'camera', 's', 'camera')]);
// a big flat-faced cube between the camera (it looks from -z) and the liquid
const cam = node('cam', 'camera', { elevation: 10, distance: 9 });
const cube = node('c', 'object-3d', { shape: 'cube', posZ: -2.5, posY: -0.4, objectScale: 1.6, colorMode: 'override', baseColor: [0.9, 0.2, 0.1, 1], ambient: 1, specular: 0 });
const withCube = (extra: Record<string, unknown> = {}) => doc([liq(extra), cube, scene(), cam], [wire(1, 'l', 'model', 's', 'models'), wire(2, 'c', 'model', 's', 'models'), wire(9, 'cam', 'camera', 's', 'camera')]);

async function pic(g: GraphDoc, id: string, port = 'image') {
  const t = await H();
  return t.pixels((await t.evalGraph(g, id, { port, seconds: SEC })) as ImageValue);
}
/** A pixel in the liquid pool (found from the picture, so it does not depend on the framing). */
async function poolPixel(g: GraphDoc): Promise<[number, number]> {
  const img = await pic(g, 's');
  for (let y = img.height - 1; y >= 0; y--) for (let x = Math.floor(img.width / 2); x < img.width; x++) if (img.data[(y * img.width + x) * 4 + 3] > 200) return [x - 4, y - 2];
  throw new Error('no liquid in the picture');
}
async function depthAt(g: GraphDoc, pts: [number, number][]) {
  const t = await H();
  const d = (await t.evalGraph(g, 's', { port: 'depth', seconds: SEC })) as ImageValue;
  const raw = await t.gpu.readFloat(d);
  return pts.map(([x, y]) => {
    const i = (y * d.width + x) * 4;
    return { d: half(raw[i]), a: half(raw[i + 3]) };
  });
}

it('Liquid 3D has an optional 3D Model output, Place in a scene numbers at 0, and can be put in a 3D Scene', () => {
  expect(liquid.outputs.model).toMatchObject({ type: 'model' });
  expect(liquid.optionalOutputs).toContain('model');
  for (const k of ['posX', 'posY', 'posZ'] as const) expect(liquid.params[k]).toMatchObject({ default: 0, group: 'Place in a scene' });
  expect(canPutInScene(node('l', 'liquid-3d'))).toBe(true);
  expect(liquid.guide!.steps.join(' ')).toMatch(/Put in a 3D Scene/);
});

it('the 3D Model output carries the liquid as a part with no triangles, placed by Position', async () => {
  const t = await H();
  const a = (await t.evalGraph(justLiquid(), 'l', { port: 'model', seconds: SEC })) as ModelValue;
  const b = (await t.evalGraph(justLiquid({ posX: 2, posY: 1, posZ: -3 }), 'l', { port: 'model', seconds: SEC })) as ModelValue;
  expect(a.parts).toHaveLength(1);
  const pa = a.parts[0];
  expect(pa.mesh.triangleCount).toBe(0);
  expect(pa.liquid!.positions.length).toBeGreaterThan(300);
  expect(pa.liquid!.spacing).toBeGreaterThan(0);
  expect(pa.matrix.slice(12, 15)).toEqual([0, 0, 0]);
  const pb = b.parts[0];
  expect(pb.matrix.slice(12, 15)).toEqual([2, 1, -3]);
  // moving it is only a placement: the particles are the very same numbers (no new simulation)
  expect(Buffer.from(pb.liquid!.positions.buffer, pb.liquid!.positions.byteOffset, pb.liquid!.positions.byteLength).equals(Buffer.from(pa.liquid!.positions.buffer, pa.liquid!.positions.byteOffset, pa.liquid!.positions.byteLength))).toBe(true);
}, T.timeout);

it('Position moves the picture of the liquid; the defaults draw as before', async () => {
  const t = await H();
  const shot = async (params: Record<string, unknown>) => (await t.pixels((await t.run('liquid-3d', params, {}, { project: proj, seconds: SEC })).image as never)).data;
  const sumDiff = (x: Uint8ClampedArray, y: Uint8ClampedArray) => x.reduce((n, v, i) => n + Math.abs(v - y[i]), 0);
  const a = Uint8ClampedArray.from(await shot({}));
  const same = Uint8ClampedArray.from(await shot({ posX: 0, posY: 0, posZ: 0 }));
  const moved = Uint8ClampedArray.from(await shot({ posX: 1.5 }));
  expect(sumDiff(a, same)).toBe(0);
  expect(sumDiff(a, moved)).toBeGreaterThan(5000);
}, T.timeout);

it('a 3D Scene draws the liquid, and the depth includes it', async () => {
  const img = await pic(justLiquid(), 's');
  let sum = 0;
  for (let i = 3; i < img.data.length; i += 4) sum += img.data[i];
  expect(sum).toBeGreaterThan(20000);
  const [lo] = await depthAt(justLiquid(), [await poolPixel(justLiquid())]);
  expect(lo.a).toBeGreaterThan(0.5);
  expect(lo.d).toBeGreaterThan(1);
  const [corner] = await depthAt(justLiquid(), [[2, 2]]);
  expect(corner.a).toBe(0);
}, T.timeout);

it('a cube in front hides the liquid, the liquid is nearer than a cube behind it', async () => {
  const img = await pic(withCube(), 's');
  const P = await poolPixel(justLiquid());
  const [liquidOnly] = await depthAt(justLiquid(), [P]);
  const [front] = await depthAt(withCube(), [P]);
  // the cube is nearer than the liquid there, so the depth is the cube's
  expect(front.a).toBeGreaterThan(0.5);
  expect(front.d).toBeLessThan(liquidOnly.d - 0.3);
  const c = img.at(P[0], P[1]);
  expect(c[0]).toBeGreaterThan(200); // red cube, not blue liquid
  expect(c[2]).toBeLessThan(120);
  // a cube BEHIND the liquid is hidden by it
  const behind = doc([liq(), { ...cube, params: { ...cube.params, posZ: 2.5 } }, scene(), cam], [wire(1, 'l', 'model', 's', 'models'), wire(2, 'c', 'model', 's', 'models'), wire(9, 'cam', 'camera', 's', 'camera')]);
  const [back] = await depthAt(behind, [P]);
  expect(back.d).toBeLessThan(liquidOnly.d + 0.2);
  expect(back.d).toBeGreaterThan(liquidOnly.d - 0.2);
}, T.timeout);

it('a wired Sky changes how the liquid looks in the scene', async () => {
  const plain = await pic(justLiquid(), 's');
  const g = doc([liq(), scene({ skyBehind: false }), node('k', 'sky', { sky: 'studio' })], [wire(1, 'l', 'model', 's', 'models'), wire(2, 'k', 'sky', 's', 'sky')]);
  const lit = await pic(g, 's');
  let diff = 0;
  for (let i = 0; i < plain.data.length; i += 4) diff += Math.abs(plain.data[i + 2] - lit.data[i + 2]);
  expect(diff).toBeGreaterThan(500);
}, T.timeout);
