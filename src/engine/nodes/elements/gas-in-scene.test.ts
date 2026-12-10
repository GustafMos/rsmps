import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createGraph } from '../../graph';
import { harness } from '../../testing';
import { Registry } from '../../define';
import { registerBuiltins } from '..';
import { canPutInScene, putInScene } from '../../lib/scene-setup';
import type { Edge, GraphDoc, ImageValue, ModelValue, NodeInstance } from '../../types';

/** Smoke & Fire 3D, Explosion 3D and Fog 3D inside a 3D Scene (ModelPart.volume): hidden behind nearer objects, hiding what is behind them. */
const T = 240_000;
let shared: ReturnType<typeof harness> | null = null;
const H = () => (shared ??= harness());
const base = createGraph('t');
const proj = { ...base.project, width: 96, height: 72, loop: false };
const node = (id: string, type: string, params: Record<string, unknown> = {}): NodeInstance => ({ id, type, x: 0, y: 0, params });
const wire = (n: number, from: string, fp: string, to: string, tp: string): Edge => ({ id: `e${n}`, from: { node: from, port: fp }, to: { node: to, port: tp } });
const doc = (nodes: NodeInstance[], edges: Edge[]): GraphDoc => ({ ...base, project: proj, nodes, edges });
const SEC = 1.2;
const cam = node('cam', 'camera', { elevation: 10, distance: 9 });
const fire = node('f', 'smoke-fire-3d', { look: 'campfire' });
const scene = node('s', 'scene-3d');
// a flat-lit blue cube; posZ negative = between the camera (it looks from -z) and the fire
const cube = (posZ: number) => node('c', 'object-3d', { shape: 'cube', posZ, posY: 0, objectScale: 1.6, colorMode: 'override', baseColor: [0.1, 0.3, 0.9, 1], ambient: 1, specular: 0 });
const wired = (nodes: NodeInstance[], extra: Edge[] = []) => doc([...nodes, scene, cam], [wire(1, nodes[0].id, 'model', 's', 'models'), wire(9, 'cam', 'camera', 's', 'camera'), ...extra]);
const justFire = () => wired([fire]);
const withCube = (posZ: number) => wired([fire, cube(posZ)], [wire(2, 'c', 'model', 's', 'models')]);

async function pic(g: GraphDoc, id = 's', port = 'image') {
  const t = await H();
  return t.pixels((await t.evalGraph(g, id, { port, seconds: SEC })) as ImageValue);
}
/** A bright orange pixel of the fire (found from the picture, so it does not depend on the framing). */
async function firePixel(): Promise<[number, number]> {
  const img = await pic(justFire());
  let best = -1;
  let at: [number, number] = [0, 0];
  for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) {
    const i = (y * img.width + x) * 4;
    if (img.data[i + 3] < 200 || img.data[i] < img.data[i + 2] + 80) continue;
    const v = img.data[i] + img.data[i + 1];
    if (v > best) {
      best = v;
      at = [x, y];
    }
  }
  if (best < 0) throw new Error('no fire in the picture');
  return at;
}
const px = (img: Awaited<ReturnType<typeof pic>>, [x, y]: [number, number]) => [0, 1, 2, 3].map((k) => img.data[(y * img.width + x) * 4 + k]);

describe('gas in a 3D Scene', () => {
  it('the three nodes have an optional 3D Model output and can be put in a scene', () => {
    const reg = new Registry();
    registerBuiltins(reg);
    for (const type of ['smoke-fire-3d', 'explosion-3d', 'fog-3d']) {
      const def = reg.get(type)!;
      expect(def.outputs.model).toMatchObject({ type: 'model' });
      expect(def.optionalOutputs).toContain('model');
      expect(canPutInScene(node('x', type))).toBe(true);
    }
  });

  it('putInScene wires the model into a new scene and moves the Output, the camera and the size', () => {
    const reg = new Registry();
    registerBuiltins(reg);
    for (const [type, sizePort] of [['smoke-fire-3d', 'sizeFrom'], ['explosion-3d', 'sizeFrom'], ['fog-3d', null]] as const) {
      const nodes = [node('c', 'camera'), node('n', type, { lightAzimuth: 77 }), node('out', 'image-out'), ...(sizePort ? [node('sz', 'solid')] : [])];
      const edges = [wire(1, 'c', 'camera', 'n', 'camera'), wire(2, 'n', 'image', 'out', 'image'), ...(sizePort ? [wire(3, 'sz', 'image', 'n', sizePort)] : [])];
      const { graph, sceneId, created } = putInScene(doc(nodes, edges), reg, 'n');
      const has = (f: string, fp: string, t: string, tp: string) => graph.edges.some((e) => e.from.node === f && e.from.port === fp && e.to.node === t && e.to.port === tp);
      expect(created).toBe(true);
      expect(has('n', 'model', sceneId, 'models')).toBe(true);
      expect(has('c', 'camera', sceneId, 'camera')).toBe(true);
      expect(has(sceneId, 'image', 'out', 'image')).toBe(true);
      if (sizePort) expect(has('sz', 'image', sceneId, 'size')).toBe(true);
      // a fire sets the scene's sun; a fog keeps its own light
      expect(graph.nodes.find((n) => n.id === sceneId)!.params.lightAzimuth).toBe(type === 'fog-3d' ? -35 : 77);
    }
  });

  it('the model output carries a gas part with no triangles whose box frames the scene', async () => {
    const t = await H();
    const m = (await t.evalGraph(justFire(), 'f', { port: 'model', seconds: SEC })) as ModelValue;
    expect(m.parts).toHaveLength(1);
    const v = m.parts[0].volume!.gas!;
    expect(m.parts[0].mesh.triangleCount).toBe(0);
    expect(v.nx * v.ny * v.nz).toBeGreaterThan(1000);
    expect(v.atlas.width).toBeGreaterThanOrEqual(v.nx);
    expect(m.parts[0].mesh.bounds.max[1]).toBeGreaterThan(m.parts[0].mesh.bounds.min[1]);
  }, T);

  it('a fire alone in a scene renders: orange flame pixels', async () => {
    const img = await pic(justFire());
    let orange = 0;
    for (let i = 0; i < img.data.length; i += 4) if (img.data[i + 3] > 100 && img.data[i] > 200 && img.data[i] > img.data[i + 2] + 60) orange++;
    expect(orange).toBeGreaterThan(10);
    expect(img.data[3]).toBe(0); // a corner is clear
  }, T);

  it('a cube in front hides the fire there, and the depth is the cube\'s; a cube behind is covered by the fire', async () => {
    const t = await H();
    const P = await firePixel();
    const front = await pic(withCube(-2.5));
    const c = px(front, P);
    expect(c[2]).toBeGreaterThan(c[0] + 80); // blue cube, not orange fire
    const behind = await pic(withCube(2.5));
    const b = px(behind, P);
    expect(b[0]).toBeGreaterThan(b[2]); // the fire is in front of the cube
    // depth: with the cube in front the depth at the pixel is nearer than with the fire alone
    const d = async (g: GraphDoc) => {
      const v = (await t.evalGraph(g, 's', { port: 'depth', seconds: SEC })) as ImageValue;
      const raw = await t.gpu.readFloat(v);
      const i = (P[1] * v.width + P[0]) * 4;
      return { d: raw[i], a: raw[i + 3] };
    };
    const alone = await d(justFire());
    const withFront = await d(withCube(-2.5));
    expect(alone.a).toBeGreaterThan(0.5);
    expect(withFront.d).toBeLessThan(alone.d - 0.3);
  }, T);

  it('a fog in a scene fogs the objects by distance', async () => {
    const fog = node('g', 'fog-3d', { look: 'thick', density: 2 });
    const plain = await pic(doc([cube(2.5), scene, cam], [wire(2, 'c', 'model', 's', 'models'), wire(9, 'cam', 'camera', 's', 'camera')]));
    const foggy = await pic(doc([cube(2.5), fog, scene, cam], [wire(2, 'c', 'model', 's', 'models'), wire(3, 'g', 'model', 's', 'models'), wire(9, 'cam', 'camera', 's', 'camera')]));
    let diff = 0;
    for (let i = 0; i < plain.data.length; i += 4) diff += Math.abs(plain.data[i] - foggy.data[i]) + Math.abs(plain.data[i + 2] - foggy.data[i + 2]);
    expect(diff).toBeGreaterThan(2000);
  }, T);

  it('an explosion in a scene renders', async () => {
    const g = wired([node('f', 'explosion-3d', { goOffAt: 0.2 })]);
    const img = await pic(g);
    let a = 0;
    for (let i = 3; i < img.data.length; i += 4) a += img.data[i];
    expect(a).toBeGreaterThan(5000);
  }, T);

  it('the picture output of Smoke & Fire 3D is unchanged by the new model output', async () => {
    const t = await H();
    const out = await t.run('smoke-fire-3d', { look: 'campfire' }, {}, { project: { ...proj, fps: 30, duration: 2 }, seconds: 1 });
    const data = (await t.pixels(out.image as never)).data;
    const hash = createHash('sha1').update(Buffer.from(data.buffer, data.byteOffset, data.byteLength)).digest('hex');
    expect(hash).toBe(GOLDEN_FIRE_PICTURE);
  }, T);
});

// sha1 of the 96x72 picture of Smoke & Fire 3D (campfire, 1 s, 30 fps), taken from the code before the model output was added
const GOLDEN_FIRE_PICTURE = '25454a3b48c936c1b515fb2fd4491daf65e82c2c';
