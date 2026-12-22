import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Registry } from '../../define';
import { createGraph } from '../../graph';
import { LIGHT_FLOATS, LIGHT_VEC4, lampsKey, lampsOf, MAX_LIGHTS, packLamps, shadowLamps } from '../../lib/lights';
import { addLight } from '../../lib/light-setup';
import { renderModelPartsFull } from '../../lib/model-render';
import { rtLimits, rtResetForTests } from '../../lib/raytrace/rt-render';
import { harness } from '../../testing';
import type { Edge, GraphDoc, ImageValue, ModelPart, NodeInstance } from '../../types';
import { registerBuiltins } from '..';
import node3d, { flickerAt, lightModel, type LightParams } from './light-3d.node';

const T = 300_000;
const slow = rtLimits.tooSlowTileMs;
beforeEach(() => { rtLimits.tooSlowTileMs = Infinity; });
afterEach(() => { rtLimits.tooSlowTileMs = slow; rtResetForTests(); });
let shared: ReturnType<typeof harness> | null = null;
const H = () => (shared ??= harness());

const params = (p: Partial<LightParams> = {}): LightParams => ({
  kind: 'point', color: [1, 1, 1, 1], brightness: 2, reach: 8, posX: 0, posY: 1, posZ: 0, aimX: 0, aimY: 0, aimZ: 0,
  cone: 60, coneSoftness: 0.35, width: 0.8, height: 0.5, size: 0.05, shadows: true, flicker: 0, ...p,
});
const near = (a: readonly number[], b: readonly number[]) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i], 5));

describe('3D Light: the list', () => {
  it('a lamp has no triangles and does not change the framing', () => {
    const part = lightModel(params({ posX: 50 }), null, 1);
    expect(part.mesh.triangleCount).toBe(0);
    expect(part.name).toBe('Light');
    const [l] = lampsOf([part]);
    near(l.pos, [50, 1, 0]);
    near(l.dir, [-50 / Math.hypot(50, 1), -1 / Math.hypot(50, 1), 0]);
  });

  it('the part matrix moves, turns and scales the lamp', () => {
    const part = lightModel(params({ kind: 'spot' }), null, 1);
    // turn 90 degrees about z (down becomes +x), twice the size, moved
    const moved: ModelPart = { ...part, matrix: [0, 2, 0, 0, -2, 0, 0, 0, 0, 0, 2, 0, 1, 2, 3, 1] };
    const [l] = lampsOf([moved]);
    near(l.pos, [-1, 2, 3]);
    near(l.dir, [1, 0, 0]);
    expect(l.reach).toBeCloseTo(16);
    expect(l.size).toBeCloseTo(0.1);
  });

  it('a Motion moves it and turns it about itself', () => {
    const [l] = lampsOf([lightModel(params(), { kind: 'motion', pos: [1, 0, 0], rot: [0, 0, 90] }, 1)]);
    near(l.pos, [1, 1, 0]);
    near(l.dir, [1, 0, 0]);
  });

  it('keeps the brightest, drops the dark ones, gives shadows to the first four', () => {
    const many = Array.from({ length: 40 }, (_, i) => lightModel(params({ brightness: i }), null, 1));
    const lamps = lampsOf(many);
    expect(lamps.length).toBe(MAX_LIGHTS);
    expect(lamps[0].color[0]).toBeCloseTo(39);
    expect(lampsOf(many, 3).length).toBe(3);
    expect(lampsOf([lightModel(params({ brightness: 0 }), null, 1)])).toEqual([]);
    // one Brightness default suits every kind: a Sun has no falloff, so 2.5 is a white face fully lit
    expect(lightModel(params({ kind: 'sun', brightness: 2.5 }), null, 1).light!.color).toEqual([1, 1, 1]);
    expect(lightModel(params({ kind: 'point', brightness: 2.5 }), null, 1).light!.color).toEqual([2.5, 2.5, 2.5]);
    expect(shadowLamps(lamps)).toEqual([0, 1, 2, 3]);
    const buf = new Float32Array(LIGHT_FLOATS);
    packLamps(buf, lamps.slice(0, 5), 2, 6);
    expect([buf[0], buf[3]]).toEqual([7, 5]);
    const at = (k: number) => 4 * (1 + LIGHT_VEC4 * k);
    expect(buf[at(0)]).toBe(0); // a fire's slot is left for the graphics card
    expect(buf[at(2) + 7]).toBe(1);
    expect([2, 3, 4, 5, 6].map((k) => buf[at(k) + 19])).toEqual([6, 12, 18, 24, -2]);
    expect(lampsKey(lamps)).not.toBe(lampsKey(lampsOf([lightModel(params(), null, 1)])));
  });

  it('flicker is the same every time, comes round, and never brightens', () => {
    expect(flickerAt(0, 0.3, 4)).toBe(1);
    expect(flickerAt(0.5, 0.3, 4)).toBe(flickerAt(0.5, 0.3, 4));
    expect(flickerAt(0.5, 0, 4)).toBeCloseTo(flickerAt(0.5, 1, 4), 6);
    for (let i = 0; i < 20; i++) expect(flickerAt(0.8, i / 20, 4)).toBeLessThanOrEqual(1);
  });

  it('Add a light wires a 3D Light into the scene', () => {
    const registry = new Registry();
    registerBuiltins(registry);
    const g: GraphDoc = { ...createGraph('t'), nodes: [{ id: 's', type: 'scene-3d', x: 0, y: 0, params: {} }] };
    const r = addLight(g, registry, 's');
    expect(r.graph.nodes.map((n) => n.type)).toContain('light-3d');
    expect(r.graph.edges).toHaveLength(1);
    expect(r.graph.edges[0].to).toEqual({ node: 's', port: 'models' });
    expect(node3d.guide!.steps.length).toBeLessThanOrEqual(4);
  });
});

/* ------------------------------ pictures ------------------------------ */

const W = 120;
const HT = 90;
const base = createGraph('t');
const node = (id: string, type: string, p: Record<string, unknown> = {}): NodeInstance => ({ id, type, x: 0, y: 0, params: p });
// a floor seen from straight above, sun off
const floor = node('fl', 'object-3d', { shape: 'plane', objectScale: 2, rotX: 0, rotY: 0, rotZ: 0, colorMode: 'override', baseColor: [0.8, 0.8, 0.8, 1] });
const box = node('bx', 'object-3d', { shape: 'cube', objectScale: 0.4, rotX: 0, rotY: 0, rotZ: 0, posX: 0, posY: 0.5, posZ: 0, colorMode: 'override', baseColor: [0.8, 0.8, 0.8, 1] });
const cam = node('k', 'camera', { rig: 'orbit', azimuth: 0, elevation: 89, distance: 9, targetY: 0 });

function doc(lamps: Record<string, unknown>[], o: { box?: boolean; scene?: Record<string, unknown> } = {}): GraphDoc {
  const nodes = [floor, cam, node('s', 'scene-3d', { ambient: 0, sun: 0, specular: 0, ...o.scene }), ...(o.box ? [box] : []), ...lamps.map((p, i) => node(`l${i}`, 'light-3d', p))];
  const from = ['fl', ...(o.box ? ['bx'] : []), ...lamps.map((_, i) => `l${i}`)];
  const edges: Edge[] = from.map((id, i) => ({ id: `e${i}`, from: { node: id, port: 'model' }, to: { node: 's', port: 'models' } }));
  edges.push({ id: 'ec', from: { node: 'k', port: 'camera' }, to: { node: 's', port: 'camera' } });
  return { ...base, project: { ...base.project, width: W, height: HT, loop: false }, nodes, edges };
}
async function pic(g: GraphDoc, quality: 'preview' | 'final' = 'preview') {
  const t = await H();
  const r = await t.engine.evaluate({ graph: g, node: 's', port: 'image', quality });
  expect([...r.errors.values()]).toEqual([]);
  const px = await t.pixels(r.value as ImageValue);
  return new Uint8ClampedArray(px.data);
}
/** Mean red over a square around (x, y), in shares of the picture. */
const at = (d: Uint8ClampedArray, x: number, y: number, r = 3) => {
  let s = 0, n = 0;
  for (let j = Math.round(y * HT) - r; j <= Math.round(y * HT) + r; j++) for (let i = Math.round(x * W) - r; i <= Math.round(x * W) + r; i++) { s += d[(j * W + i) * 4]; n++; }
  return s / n;
};

describe('3D Light: pictures', () => {
  it('lights the floor more on its own side, and a spot is black outside its cone', async () => {
    const left = await pic(doc([{ posX: -1, posY: 0.8, posZ: 0, color: [1, 1, 1, 1], brightness: 1 }]));
    expect(at(left, 0.38, 0.5)).toBeGreaterThan(at(left, 0.62, 0.5) * 1.5);
    const spot = await pic(doc([{ kind: 'spot', posX: 0, posY: 1.5, posZ: 0, aimX: 0, aimY: 0, aimZ: 0, cone: 30, brightness: 2 }]));
    expect(at(spot, 0.5, 0.5)).toBeGreaterThan(100);
    expect(at(spot, 0.34, 0.5)).toBe(0);
    expect(at(spot, 0.66, 0.5)).toBe(0);
  }, T);

  it('an area light lights only what is in front of it', async () => {
    const down = await pic(doc([{ kind: 'area', posX: 0, posY: 1, posZ: 0, aimX: 0, aimY: 0, aimZ: 0, brightness: 2 }]));
    expect(at(down, 0.5, 0.5)).toBeGreaterThan(80);
    const up = await pic(doc([{ kind: 'area', posX: 0, posY: 1, posZ: 0, aimX: 0, aimY: 2, aimZ: 0, brightness: 2 }]));
    expect(at(up, 0.5, 0.5)).toBe(0);
  }, T);

  it('a box between a lamp and the floor throws a shadow; Shadows off removes it', async () => {
    const lamp = { posX: -1, posY: 1.2, posZ: 0, brightness: 2 };
    const open = await pic(doc([lamp]));
    const shaded = await pic(doc([lamp], { box: true }));
    const off = await pic(doc([{ ...lamp, shadows: false }], { box: true }));
    // the box is at x = 0, half way down from the lamp: its shadow falls to the right of the middle
    expect(at(shaded, 0.64, 0.5)).toBeLessThan(at(open, 0.64, 0.5) * 0.3);
    expect(at(off, 0.64, 0.5)).toBeGreaterThan(at(open, 0.64, 0.5) * 0.9);
    // lit floor next to it: no acne
    expect(at(shaded, 0.64, 0.25)).toBeGreaterThan(at(open, 0.64, 0.25) * 0.95);
  }, T);

  it('raytraced agrees with the normal picture on the lit floor, with a shadow, for point, spot and area', async () => {
    for (const lamp of [{ kind: 'point' }, { kind: 'spot', cone: 90 }, { kind: 'area' }]) {
      const l = { ...lamp, posX: -1, posY: 1.2, posZ: 0, brightness: 2 };
      const raster = await pic(doc([l], { box: true }));
      const rt = await pic(doc([l], { box: true, scene: { raytraced: true, rtViewSamples: 64, rtRenderSamples: 64 } }), 'final');
      const ratio = at(rt, 0.42, 0.5) / at(raster, 0.42, 0.5);
      expect(at(raster, 0.42, 0.5)).toBeGreaterThan(40);
      expect(ratio).toBeGreaterThan(1 / 1.6);
      expect(ratio).toBeLessThan(1.6);
      expect(at(rt, 0.64, 0.5)).toBeLessThan(at(rt, 0.64, 0.25) * 0.5);
    }
  }, T);

  it('raytraced picks between many lamps', async () => {
    const lamps = Array.from({ length: 12 }, (_, i) => ({ posX: -1.1 + i * 0.2, posY: 0.8, posZ: 0, brightness: 0.2 }));
    const raster = await pic(doc(lamps.map((l) => ({ ...l, shadows: false }))));
    const rt = await pic(doc(lamps, { scene: { raytraced: true, rtViewSamples: 64, rtRenderSamples: 64 } }), 'final');
    for (const x of [0.4, 0.5, 0.6]) expect(at(rt, x, 0.5) / at(raster, x, 0.5)).toBeCloseTo(1, 0);
  }, T);

  it('a scene whose lamps give no light is bit for bit the scene without them, traced or not', async () => {
    for (const scene of [{ ambient: 0.3, sun: 1 }, { ambient: 0.3, sun: 1, raytraced: true, rtViewSamples: 8, rtRenderSamples: 8 }]) {
      const without = await pic(doc([], { box: true, scene }), 'final');
      const dark = await pic(doc([{ brightness: 0 }], { box: true, scene }), 'final');
      expect(dark.every((v, i) => v === without[i])).toBe(true);
    }
  }, T);

  it('shows a lit ball on a floor as soon as it is added, and only lights with a lamp alone', async () => {
    const t = await H();
    const out = await t.run('light-3d', {}, {}, { project: { width: W, height: HT } });
    const d = (await t.pixels(out.image as ImageValue)).data;
    let lit = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] > 100) lit++;
    expect(lit).toBeGreaterThan(300);
    const alone = await renderModelPartsFull({ gpu: t.gpu, host: t.engine.host, quality: 'preview' } as never, {} as never, { width: 8, height: 8 }, null, [lightModel(params(), null, 1)]);
    expect((await t.pixels(alone.image)).data.every((v) => v === 0)).toBe(true);
  }, T);
});
