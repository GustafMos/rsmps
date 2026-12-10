import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createGraph } from '../../graph';
import { harness } from '../../testing';
import type { Edge, GraphDoc, ImageValue, NodeInstance } from '../../types';

/** Fire lights a 3D Scene: a Smoke & Fire 3D / Explosion 3D part is one warm light for the objects around it. */
const T = 240_000;
let shared: ReturnType<typeof harness> | null = null;
const H = () => (shared ??= harness());
const base = createGraph('t');
const proj = { ...base.project, width: 96, height: 72, loop: false };
const node = (id: string, type: string, params: Record<string, unknown> = {}): NodeInstance => ({ id, type, x: 0, y: 0, params });
const wire = (n: number, from: string, fp: string, to: string, tp: string): Edge => ({ id: `e${n}`, from: { node: from, port: fp }, to: { node: to, port: tp } });
const doc = (nodes: NodeInstance[], edges: Edge[]): GraphDoc => ({ ...base, project: proj, nodes, edges });
const cam = node('cam', 'camera', { elevation: 10, distance: 9 });
const scene = node('s', 'scene-3d');
// a white cube standing to the left of the fire (the camera looks along +z, so -x is on the left)
const cube = node('c', 'object-3d', { shape: 'cube', posX: -1.6, posY: 0, posZ: 0, objectScale: 1.4, colorMode: 'override', baseColor: [0.4, 0.4, 0.4, 1] });
const plainCube = node('c', 'object-3d', { shape: 'cube', posX: -1.6, posY: 0, posZ: 0, objectScale: 1.4, colorMode: 'override', baseColor: [0.85, 0.85, 0.85, 1] });
const fire = (p: Record<string, unknown> = {}) => node('f', 'smoke-fire-3d', { look: 'campfire', ...p });
const graph = (nodes: NodeInstance[]) =>
  doc([...nodes, scene, cam], [...nodes.map((n, i) => wire(i + 1, n.id, 'model', 's', 'models')), wire(90, 'cam', 'camera', 's', 'camera')]);
async function pic(g: GraphDoc) {
  const t = await H();
  return t.pixels((await t.evalGraph(g, 's', { port: 'image', seconds: 1.2 })) as ImageValue);
}
const hash = (d: Uint8Array | Uint8ClampedArray) => createHash('sha1').update(Buffer.from(d.buffer, d.byteOffset, d.byteLength)).digest('hex');

const GOLDEN_NO_VOLUMES = '41ca7638f945058f41887bb4add8553c4e5bc7af';
/** Mean colour of the left (fire-facing is the right) face region of the cube: the pixels that differ most between two pictures. */
function sum(img: Awaited<ReturnType<typeof pic>>) {
  let r = 0, g = 0, b = 0;
  for (let i = 0; i < img.data.length; i += 4) {
    r += img.data[i]; g += img.data[i + 1]; b += img.data[i + 2];
  }
  return [r, g, b];
}
const lit = (on: boolean) => graph([cube, fire({ lightsScene: on })]);

describe('fire lights the scene', () => {
  it('a scene with no volumes renders exactly as before', async () => {
    expect(hash((await pic(graph([plainCube]))).data)).toBe(GOLDEN_NO_VOLUMES);
  }, T);

  it('a cube next to the fire is brighter and warmer than with "Lights the scene" off', async () => {
    const on = await pic(lit(true));
    const off = await pic(lit(false));
    // where the cube is (its white-ish pixels in the unlit picture), compare red and blue
    let rOn = 0, bOn = 0, rOff = 0, bOff = 0, n = 0;
    for (let i = 0; i < off.data.length; i += 4) {
      if (off.data[i] > 30 && off.data[i + 3] > 200 && Math.abs(off.data[i] - off.data[i + 2]) < 12) {
        n++;
        rOn += on.data[i]; bOn += on.data[i + 2]; rOff += off.data[i]; bOff += off.data[i + 2];
      }
    }
    expect(n).toBeGreaterThan(40);
    expect(rOn / n).toBeGreaterThan(rOff / n + 8);
    // warmer: red gained more than blue
    expect(rOn - rOff).toBeGreaterThan((bOn - bOff) * 1.3);
    console.log('LIGHT', n, rOff / n, bOff / n, rOn / n, bOn / n);
  }, T);

  it('light is capped at 8 fires: a 9th and 10th add nothing', async () => {
    const make = (offFrom: number) => Array.from({ length: 10 }, (_, i) => node(`f${i}`, 'smoke-fire-3d', { look: 'campfire', sourceX: (i - 5) * 0.15, lightsScene: i < offFrom }));
    const all = await pic(graph([cube, ...make(10)]));
    const eight = await pic(graph([cube, ...make(8)]));
    const six = await pic(graph([cube, ...make(6)]));
    expect(hash(all.data)).toBe(hash(eight.data));
    expect(hash(all.data)).not.toBe(hash(six.data));
  }, T);
});
