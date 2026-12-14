import { expect, it } from 'vitest';
import { createGraph } from '../../graph';
import { harness } from '../../testing';
import type { Edge, GraphDoc, ImageValue, NodeInstance } from '../../types';
import object3d from './object-3d.node';

const T = 240_000;
let shared: ReturnType<typeof harness> | null = null;
const H = () => (shared ??= harness());
const base = createGraph('t');
const proj = { ...base.project, width: 120, height: 120, loop: false };
const node = (id: string, type: string, params: Record<string, unknown> = {}): NodeInstance => ({ id, type, x: 0, y: 0, params });
const wire = (n: number, from: string, fp: string, to: string, tp: string): Edge => ({ id: `e${n}`, from: { node: from, port: fp }, to: { node: to, port: tp } });

const floor = (catcher: boolean) => node('f', 'object-3d', { shape: 'plane', objectScale: 4, rotX: 0, colorMode: 'override', baseColor: [1, 1, 1, 1], posY: -1, catcher });
const cube = node('c', 'object-3d', { shape: 'cube', objectScale: 0.6, posY: 0.2, colorMode: 'override', baseColor: [1, 1, 1, 1] });
const cam = node('k', 'camera', { rig: 'orbit', projection: 'orthographic', orthoSize: 6, elevation: 89, azimuth: 0, distance: 10, targetY: -1 });
const scene = node('s', 'scene-3d', { lightElevation: 50, lightAzimuth: 90, ambient: 0.2, groundShadow: false });
const doc = (extra: NodeInstance[], catcher = true): GraphDoc => ({
  ...base,
  project: proj,
  nodes: [floor(catcher), cube, cam, scene, ...extra],
  edges: [wire(1, 'f', 'model', 's', 'models'), wire(2, 'c', 'model', 's', 'models'), wire(3, 'k', 'camera', 's', 'camera'), ...extra.map((n, i) => wire(10 + i, n.id, 'model', 's', 'models'))],
});
async function px(g: GraphDoc) {
  const t = await H();
  return t.pixels((await t.evalGraph(g, 's', { port: 'image', seconds: 1.2 })) as ImageValue);
}

it('Catch light and shadows is an off-by-default switch on the object', () => {
  expect(object3d.params.catcher).toMatchObject({ type: 'bool', default: false });
});

it('a catcher plane under a cube is transparent except where the shadow falls (the Scene Shadows switch stays off)', async () => {
  const a = await px(doc([]));
  // far corner of the floor: nothing drawn at all
  expect(a.at(10, 10)).toEqual([0, 0, 0, 0]);
  // where the cube's shadow lands (same spot as the Shadows test): a dark, partly see-through layer, no colour of its own
  const s = a.at(39, 62);
  expect(s[3]).toBeGreaterThan(60);
  expect(s[0] + s[1] + s[2]).toBeLessThan(30);
  // the cube itself is still drawn
  expect(a.at(60, 60)[3]).toBe(255);
  // without the switch the floor is a plain white floor
  const plain = await px(doc([], false));
  expect(plain.at(10, 10)[3]).toBe(255);
}, T);

it('fire light brightens a catcher plane, only as added light', async () => {
  const noCube = (fire: NodeInstance[]) => {
    const g = doc(fire);
    return { ...g, nodes: g.nodes.filter((n) => n.id !== 'c'), edges: g.edges.filter((e) => e.from.node !== 'c') };
  };
  const fire = node('x', 'smoke-fire-3d', { look: 'campfire', sourceY: -0.8 });
  const withFire = await px(noCube([fire]));
  // the plane gets warm added light near the fire; transparent (alpha 0) pixels would stay black, so look for any lit pixel
  let lit = 0;
  for (let i = 0; i < withFire.data.length; i += 4) if (withFire.data[i] > 20 && withFire.data[i + 3] < 255 && withFire.data[i] >= withFire.data[i + 2]) lit++;
  expect(lit).toBeGreaterThan(20);
  const without = await px(noCube([node('x', 'smoke-fire-3d', { look: 'campfire', sourceY: -0.8, lightsScene: false })]));
  const warm = (d: { data: Uint8Array | Uint8ClampedArray }) => {
    let r = 0;
    for (let i = 0; i < d.data.length; i += 4) r += d.data[i];
    return r;
  };
  expect(warm(withFire)).toBeGreaterThan(warm(without));
}, T);
