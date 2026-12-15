import { describe, expect, it } from 'vitest';
import { createGraph } from '../../graph';
import { harness } from '../../testing';
import type { Edge, GraphDoc, ImageValue, NodeInstance } from '../../types';
import scene from './scene-3d.node';

/**
 * Shadows with a fire in a 3D Scene: the smoke darkens the floor behind it, models throw shadow shafts into the smoke, and things near a fire
 * throw shadows away from it (Fire shadows). The fire sits in a box from (-1,-1,-1) to (1,2,1); the floor is at y = -1.
 */
const T = 300_000;
let shared: ReturnType<typeof harness> | null = null;
const H = () => (shared ??= harness());
const base = createGraph('t');
const proj = { ...base.project, width: 160, height: 110, loop: false };
const node = (id: string, type: string, params: Record<string, unknown> = {}): NodeInstance => ({ id, type, x: 0, y: 0, params });
const wire = (n: number, from: string, fp: string, to: string, tp: string): Edge => ({ id: `e${n}`, from: { node: from, port: fp }, to: { node: to, port: tp } });

const floor = node('fl', 'object-3d', { shape: 'plane', objectScale: 8, posY: -1, colorMode: 'override', baseColor: [0.8, 0.8, 0.8, 1] });
const cam = node('k', 'camera', { rig: 'orbit', elevation: 40, azimuth: 0, distance: 9, targetY: 0 });
const box = (p: Record<string, unknown> = {}) => node('bx', 'object-3d', { shape: 'cube', objectScale: 0.8, posX: 1.2, posY: -0.6, posZ: 0, colorMode: 'override', baseColor: [0.9, 0.9, 0.9, 1], ...p });

interface Opts { cam?: NodeInstance; floor?: boolean; box?: NodeInstance | null; fire?: boolean; fireP?: Record<string, unknown>; scene?: Record<string, unknown> }
function doc(o: Opts): GraphDoc {
  const nodes: NodeInstance[] = [o.cam ?? cam, node('s', 'scene-3d', { lightElevation: 55, lightAzimuth: 90, ambient: 0.25, ...o.scene })];
  const edges: Edge[] = [wire(1, 'k', 'camera', 's', 'camera')];
  if (o.floor !== false) { nodes.push(floor); edges.push(wire(2, 'fl', 'model', 's', 'models')); }
  if (o.box) { nodes.push(o.box); edges.push(wire(3, o.box.id, 'model', 's', 'models')); }
  if (o.fire !== false) { nodes.push(node('f', 'smoke-fire-3d', { look: 'campfire', ...o.fireP })); edges.push(wire(4, 'f', 'model', 's', 'models')); }
  return { ...base, project: proj, nodes, edges };
}
type Pix = { width: number; height: number; data: Uint8ClampedArray | Uint8Array; at: (x: number, y: number) => number[] };
async function pic(g: GraphDoc): Promise<Pix> {
  const t = await H();
  return t.pixels((await t.evalGraph(g, 's', { port: 'image', seconds: 1.2 })) as ImageValue) as Promise<Pix>;
}
const lum = (p: Pix, x: number, y: number) => {
  const c = p.at(x, y);
  return c[0] + c[1] + c[2];
};
/** Pixels where `a` is darker than `b` by more than `by` (sum of r, g, b), and the count where it is brighter. */
function compare(a: Pix, b: Pix, by: number) {
  const darker: [number, number][] = [];
  let brighter = 0;
  for (let y = 0; y < a.height; y++) for (let x = 0; x < a.width; x++) {
    const d = lum(b, x, y) - lum(a, x, y);
    if (d > by) darker.push([x, y]);
    else if (d < -by) brighter++;
  }
  return { darker, brighter };
}
/** Mean x of the orange flame pixels. */
function fireX(p: Pix) {
  let sx = 0, n = 0;
  for (let y = 0; y < p.height; y++) for (let x = 0; x < p.width; x++) {
    const c = p.at(x, y);
    if (c[3] > 200 && c[0] > c[2] + 90 && c[0] > 150) { sx += x; n++; }
  }
  return { x: n ? sx / n : -1, n };
}

describe('Fire shadows and smoke shadows in a 3D Scene', () => {
  it('Fire shadows is an on-by-default switch in the Lighting group', () => {
    expect(scene.params.fireShadows).toMatchObject({ type: 'bool', default: true, label: 'Fire shadows', group: 'Lighting' });
    expect(scene.summary!({ shadows: false, fireShadows: true } as never, new Set(['models']))).toContain('fire shadows');
    expect(scene.summary!({ shadows: false, fireShadows: false } as never, new Set(['models']))).not.toContain('fire shadows');
    expect(scene.guide!.steps.length).toBeLessThanOrEqual(4);
  });

  it('smoke darkens the floor behind it with Shadows on, only on the side away from the sun, and nothing changes with Shadows off', async () => {
    const off = await pic(doc({ scene: { shadows: false }, fireP: { lightsScene: false } }));
    const on = await pic(doc({ scene: { shadows: true }, fireP: { lightsScene: false } }));
    const { darker, brighter } = compare(on, off, 12);
    expect(darker.length).toBeGreaterThan(12);
    expect(brighter).toBe(0);
    // the sun is on the right: the smoke's shadow falls to the left of the fire, and a floor pixel to the sun side of it is unchanged
    const fx = fireX(off);
    expect(fx.n).toBeGreaterThan(5);
    expect(Math.max(...darker.map((d) => d[0]))).toBeLessThanOrEqual(fx.x + 14);
    expect(lum(on, 150, 100)).toBe(lum(off, 150, 100));
    // the same scene with the Shadows switch off twice is the same picture
    const off2 = await pic(doc({ scene: { shadows: false }, fireP: { lightsScene: false } }));
    expect(compare(off2, off, 1).darker.length).toBe(0);
  }, T);

  it('a box between the sun and the smoke darkens the smoke behind it', async () => {
    const sun = { shadows: true, lightElevation: 30, ambient: 0.1 };
    const tall = box({ objectScale: 1.6, posY: -0.2, posX: 1.4 });
    const without = await pic(doc({ floor: false, scene: sun, fireP: { lightsScene: false } }));
    const withBox = await pic(doc({ floor: false, box: tall, scene: sun, fireP: { lightsScene: false } }));
    // smoke pixels well left of the box (the box itself covers the right side of the picture)
    let a = 0, b = 0, n = 0;
    const fx = fireX(without).x;
    for (let y = 0; y < without.height; y++) for (let x = 0; x < fx + 4; x++) {
      if (without.at(x, y)[3] > 40) {
        n++;
        a += lum(without, x, y);
        b += lum(withBox, x, y);
      }
    }
    expect(n).toBeGreaterThan(40);
    expect(b).toBeLessThan(a * 0.97);
  }, T);

  it('with a fire and a box, the floor behind the box seen from the fire is darker with Fire shadows on, and the same without the box when it is off', async () => {
    const dark = { shadows: false, lightElevation: -30, ambient: 0.05 };
    const b = box({ objectScale: 1.0, posY: -0.5, posX: 1.0 });
    const off = await pic(doc({ box: b, scene: { ...dark, fireShadows: false } }));
    const on = await pic(doc({ box: b, scene: { ...dark, fireShadows: true } }));
    const noBox = await pic(doc({ scene: { ...dark, fireShadows: false } }));
    const { darker, brighter } = compare(on, off, 4);
    expect(darker.length).toBeGreaterThan(20);
    expect(brighter).toBe(0);
    // away from the fire: every darkened pixel is to the right of the fire (the box stands on its right)
    expect(Math.min(...darker.map((d) => d[0]))).toBeGreaterThan(fireX(off).x);
    // with Fire shadows off the floor there is lit as if the box were not there (the box is not what darkens it)
    let differ = 0;
    for (const [x, y] of darker) if (Math.abs(lum(off, x, y) - lum(noBox, x, y)) > 6) differ++;
    expect(differ).toBeLessThan(darker.length * 0.3);
  }, T);

  it('a box in front of the fire hides it; a box inside the smoke is only partly covered by it', async () => {
    const sun = { shadows: false, lightElevation: 55, ambient: 1 };
    const low = node('k', 'camera', { elevation: 10, distance: 9 });
    const lit = (z: number) => box({ posX: 0, posY: 0, posZ: z, objectScale: 1.6, baseColor: [0.1, 0.3, 0.9, 1] });
    const alone = await pic(doc({ cam: low, floor: false, fire: false, box: lit(0), scene: sun }));
    const front = await pic(doc({ cam: low, floor: false, box: lit(-2.5), scene: sun, fireP: { lightsScene: false } }));
    const frontAlone = await pic(doc({ cam: low, floor: false, fire: false, box: lit(-2.5), scene: sun }));
    const inside = await pic(doc({ cam: low, floor: false, box: lit(0), scene: sun, fireP: { lightsScene: false } }));
    const fireOnly = await pic(doc({ cam: low, floor: false, scene: sun, fireP: { lightsScene: false } }));
    const [cx, cy] = [Math.round(alone.width / 2), Math.round(alone.height / 2)];
    const P = [cx, cy];
    // in front: the same as the box on its own (the march stops at the box)
    const f = front.at(P[0], P[1]);
    const fa = frontAlone.at(P[0], P[1]);
    expect(Math.abs(f[2] - fa[2])).toBeLessThan(6);
    // inside: some smoke over the box somewhere (not equal to the box alone), but not the fire alone either
    let changed = 0, blueLeft = 0;
    for (let y = 0; y < alone.height; y++) for (let x = 0; x < alone.width; x++) {
      const a = alone.at(x, y), i = inside.at(x, y);
      if (a[3] > 200) {
        if (Math.abs(a[0] - i[0]) + Math.abs(a[1] - i[1]) + Math.abs(a[2] - i[2]) > 30) changed++;
        if (i[2] > i[0] + 60) blueLeft++;
      }
    }
    expect(changed).toBeGreaterThan(5);
    expect(blueLeft).toBeGreaterThan(30);
    expect(fireOnly.at(P[0], P[1])[3]).toBeGreaterThan(0);
  }, T);

  it('a scene with no fire is the same picture with Fire shadows on or off, and with the smoke pass unused', async () => {
    const g = (fs: boolean) => doc({ fire: false, box: box({ posY: -0.5 }), scene: { shadows: true, fireShadows: fs } });
    const a = await pic(g(true));
    const b = await pic(g(false));
    expect(compare(a, b, 0).darker.length).toBe(0);
    expect(compare(a, b, 0).brighter).toBe(0);
    // and the cast shadow of the box on the floor is still there
    expect(lum(a, 60, 80)).toBeGreaterThan(0);
  }, T);
});
