/** One lamp list for the 3D Scene (both renderers) and Relight: the sun, "Show lamp", "Light in the air" and their parity. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createGraph } from '../../graph';
import { rtLimits, rtResetForTests } from '../../lib/raytrace/rt-render';
import { harness } from '../../testing';
import type { Edge, GraphDoc, ImageValue, ModelValue, NodeInstance } from '../../types';

const T = 300_000;
const slow = rtLimits.tooSlowTileMs;
beforeEach(() => { rtLimits.tooSlowTileMs = Infinity; });
afterEach(() => { rtLimits.tooSlowTileMs = slow; rtResetForTests(); });
let shared: ReturnType<typeof harness> | null = null;
const H = () => (shared ??= harness());

const W = 120;
const HT = 90;
const base = createGraph('t');
const node = (id: string, type: string, p: Record<string, unknown> = {}): NodeInstance => ({ id, type, x: 0, y: 0, params: p });
const floor = node('fl', 'object-3d', { shape: 'plane', objectScale: 2, rotX: 0, rotY: 0, rotZ: 0, colorMode: 'override', baseColor: [0.8, 0.8, 0.8, 1] });
const box = node('bx', 'object-3d', { shape: 'cube', objectScale: 0.4, rotX: 0, rotY: 0, rotZ: 0, posX: 0, posY: 0.5, posZ: 0, colorMode: 'override', baseColor: [0.8, 0.8, 0.8, 1] });
const above = node('k', 'camera', { rig: 'orbit', azimuth: 0, elevation: 89, distance: 9, targetY: 0 });

/** Floor (and box) seen from above, the scene's sun off. */
function doc(lamps: Record<string, unknown>[], o: { box?: boolean; scene?: Record<string, unknown> } = {}): GraphDoc {
  const nodes = [floor, above, node('s', 'scene-3d', { ambient: 0, sun: 0, specular: 0, ...o.scene }), ...(o.box ? [box] : []), ...lamps.map((p, i) => node(`l${i}`, 'light-3d', p))];
  const from = ['fl', ...(o.box ? ['bx'] : []), ...lamps.map((_, i) => `l${i}`)];
  const edges: Edge[] = from.map((id, i) => ({ id: `e${i}`, from: { node: id, port: 'model' }, to: { node: 's', port: 'models' } }));
  edges.push({ id: 'ec', from: { node: 'k', port: 'camera' }, to: { node: 's', port: 'camera' } });
  return { ...base, project: { ...base.project, width: W, height: HT, loop: false }, nodes, edges };
}
async function pic(g: GraphDoc, quality: 'preview' | 'final' = 'preview') {
  const t = await H();
  const r = await t.engine.evaluate({ graph: g, node: 's', port: 'image', quality });
  expect([...r.errors.values()]).toEqual([]);
  return new Uint8ClampedArray((await t.pixels(r.value as ImageValue)).data);
}
const at = (d: Uint8ClampedArray, x: number, y: number, c = 0, r = 3) => {
  let s = 0, n = 0;
  for (let j = Math.round(y * HT) - r; j <= Math.round(y * HT) + r; j++) for (let i = Math.round(x * W) - r; i <= Math.round(x * W) + r; i++) { s += d[(j * W + i) * 4 + c]; n++; }
  return s / n;
};
const rt = { raytraced: true, rtViewSamples: 64, rtRenderSamples: 64 };
const white = [1, 1, 1, 1];

describe('lights: the sun', () => {
  const sun = { kind: 'sun', posX: -2, posY: 2, posZ: 0, aimX: 0, aimY: 0, aimZ: 0, brightness: 2.5, color: white };

  it('lights the whole floor alike, casts a shadow, and Shadows off removes it (normal and raytraced)', async () => {
    const open = await pic(doc([sun]));
    // parallel light: no falloff across the floor; 0.8 grey lit at 45 degrees
    expect(Math.abs(at(open, 0.32, 0.5) - at(open, 0.68, 0.5))).toBeLessThan(4);
    expect(at(open, 0.32, 0.5)).toBeGreaterThan(120);
    // the box at x = 0, 0.5 up: from 45 degrees its shadow falls to the right of it
    const shaded = await pic(doc([sun], { box: true }));
    const off = await pic(doc([{ ...sun, shadows: false }], { box: true }));
    expect(at(shaded, 0.57, 0.5)).toBeLessThan(at(open, 0.57, 0.5) * 0.3);
    expect(at(off, 0.57, 0.5)).toBeGreaterThan(at(open, 0.57, 0.5) * 0.9);
    expect(at(shaded, 0.32, 0.5)).toBeGreaterThan(at(open, 0.32, 0.5) * 0.95);
    // the distance of Position does not matter
    const far = await pic(doc([{ ...sun, posX: -8, posY: 8 }]));
    expect(Math.abs(at(far, 0.5, 0.5) - at(open, 0.5, 0.5))).toBeLessThan(2);
    const traced = await pic(doc([sun], { box: true, scene: rt }), 'final');
    expect(at(traced, 0.57, 0.5)).toBeLessThan(at(traced, 0.32, 0.5) * 0.5);
    expect(at(traced, 0.32, 0.5) / at(shaded, 0.32, 0.5)).toBeGreaterThan(1 / 1.6);
    expect(at(traced, 0.32, 0.5) / at(shaded, 0.32, 0.5)).toBeLessThan(1.6);
  }, T);

  it('keeps its shadow layer apart from the cube shadows of the lamps beside it', async () => {
    const point = { posX: 1, posY: 1.2, posZ: 0, brightness: 1, color: white };
    const both = await pic(doc([{ ...sun, brightness: 1.25 }, point], { box: true }));
    const unshadowed = await pic(doc([{ ...sun, brightness: 1.25, shadows: false }, { ...point, shadows: false }], { box: true }));
    // the sun's shadow to the right of the box, the lamp's to the left: each darkens its own side only partly
    for (const x of [0.4, 0.57]) {
      expect(at(both, x, 0.5)).toBeLessThan(at(unshadowed, x, 0.5) * 0.9);
      expect(at(both, x, 0.5)).toBeGreaterThan(30);
    }
    for (const x of [0.3, 0.7]) expect(Math.abs(at(both, x, 0.3) - at(unshadowed, x, 0.3))).toBeLessThan(6);
  }, T);
});

describe('lights: Show lamp', () => {
  it('draws the lamp without darkening the scene or moving the view (normal and raytraced)', async () => {
    for (const lamp of [{ kind: 'point', size: 0.25 }, { kind: 'area', width: 0.6, height: 0.6, aimX: -0.6, aimY: 0, aimZ: 0 }]) {
      const l = { ...lamp, posX: -0.6, posY: 1.2, posZ: 0, brightness: 1.5, color: [1, 0.2, 0.2, 1] };
      for (const scene of [{}, rt]) {
        const q = scene === rt ? 'final' : 'preview';
        const hidden = await pic(doc([l], { box: true, scene }), q);
        const shown = await pic(doc([{ ...l, showLamp: true }], { box: true, scene }), q);
        // away from the lamp's body nothing changed (the floor lit by it, and the far side)
        for (const [x, y] of [[0.62, 0.3], [0.8, 0.5], [0.45, 0.8]]) expect(Math.abs(at(shown, x, y) - at(hidden, x, y))).toBeLessThan(6);
        let brighter = 0, darker = 0;
        for (let i = 0; i < shown.length; i += 4) {
          if (shown[i] > hidden[i] + 40) brighter++;
          if (shown[i] < hidden[i] - 40) darker++;
        }
        expect(brighter).toBeGreaterThan(20);
        // (the traced soft shadow edges are noisy: a few pixels)
        expect(darker, `${lamp.kind} ${q}`).toBeLessThan(30);
      }
    }
  }, T);

  it('a sun has no body', async () => {
    const t = await H();
    expect(((await t.run('light-3d', { kind: 'sun', showLamp: true }, {})).model as ModelValue).parts).toHaveLength(1);
    expect(((await t.run('light-3d', { showLamp: true }, {})).model as ModelValue).parts).toHaveLength(2);
  }, T);
});

describe('lights: Light in the air', () => {
  const spot = { kind: 'spot', posX: -1.5, posY: 1, posZ: 0, aimX: 1.5, aimY: 1, aimZ: 0, cone: 24, brightness: 6, color: white };
  const front = node('k', 'camera', { rig: 'orbit', azimuth: 0, elevation: 0, distance: 6, targetY: 0.5 });
  const scene = (air: number, extra: Record<string, unknown> = {}) => {
    const g = doc([spot], { scene: { air, ...extra } });
    return { ...g, nodes: g.nodes.map((n) => (n.id === 'k' ? front : n)) };
  };

  it('air 0 is byte for byte the picture without it, normal and raytraced', async () => {
    for (const extra of [{}, rt]) {
      const q = extra === rt ? 'final' : 'preview';
      const g = scene(0, extra);
      const none = { ...g, nodes: g.nodes.map((n) => (n.id === 's' ? node('s', 'scene-3d', { ambient: 0, sun: 0, specular: 0, ...extra }) : n)) };
      expect(await pic(g, q)).toEqual(await pic(none, q));
    }
  }, T);

  it('a spot brightens the empty air inside its cone only, over an empty background too', async () => {
    const off = await pic(scene(0));
    const on = await pic(scene(0.5));
    const alpha = (d: Uint8ClampedArray, x: number, y: number) => at(d, x, y, 3, 1);
    // the beam runs level at the lamp's height; above it the air stays dark
    expect(alpha(off, 0.5, 0.36)).toBe(0);
    expect(alpha(on, 0.5, 0.36)).toBeGreaterThan(8);
    expect(alpha(on, 0.5, 0.06)).toBe(0);
    // behind the lamp there is no beam
    expect(alpha(on, 0.03, 0.36)).toBeLessThan(alpha(on, 0.5, 0.36) * 0.2);
  }, T);
});

describe('lights: a 3D Scene and Relight', () => {
  it('light a white wall at the same place equally strongly (within 5%), for point, spot, area and sun', async () => {
    const t = await H();
    const cam = { id: 'k', type: 'camera', x: 0, y: 0, params: { rig: 'orbit', azimuth: 0, elevation: 0, distance: 4.5, targetY: 0, fov: 40 } };
    for (const lamp of [
      { kind: 'point', brightness: 3 },
      { kind: 'spot', cone: 80, brightness: 3 },
      { kind: 'area', brightness: 3 },
      { kind: 'sun', brightness: 1.5 },
    ]) {
      const l = { ...lamp, posX: -0.8, posY: 0.6, posZ: -1.6, color: white, shadows: false };
      const g: GraphDoc = {
        ...base,
        project: { ...base.project, width: W, height: HT, loop: false },
        nodes: [node('w', 'object-3d', { shape: 'plane', objectScale: 4, rotX: -90, rotY: 0, rotZ: 0, colorMode: 'override', baseColor: white }), cam, node('s', 'scene-3d', { ambient: 0, sun: 0, specular: 0 }), node('l0', 'light-3d', l)],
        edges: [
          { id: 'a', from: { node: 'w', port: 'model' }, to: { node: 's', port: 'models' } },
          { id: 'b', from: { node: 'l0', port: 'model' }, to: { node: 's', port: 'models' } },
          { id: 'c', from: { node: 'k', port: 'camera' }, to: { node: 's', port: 'camera' } },
        ],
      };
      const scene = await pic(g);
      const made = await t.run('light-3d', l, {});
      const out = await t.run('relight', { keep: 0, haze: 0, shininess: 0, detail: 0, smooth: 0, round: 0 }, {
        image: t.solid(W, HT, [255, 255, 255, 255]) as never,
        depth: t.solid(W, HT, [128, 128, 128, 255]) as never,
        lights: made.model as never,
      });
      const relit = new Uint8ClampedArray((await t.pixels(out.image as ImageValue)).data);
      for (const [x, y] of [[0.3, 0.35], [0.5, 0.5], [0.7, 0.65]]) {
        const a = at(scene, x, y);
        const b = at(relit, x, y);
        expect(a).toBeGreaterThan(30);
        expect(Math.abs(a - b) / a, `${lamp.kind} at ${x},${y}: scene ${a}, relight ${b}`).toBeLessThan(0.05);
      }
    }
  }, T);
});

describe('lights on a Material', () => {
  const lamp = { posX: 0, posY: 1.5, posZ: 0, brightness: 2.5, reach: 6, color: white };
  const withMat = (p: Record<string, unknown>, scene: Record<string, unknown> = {}): GraphDoc => {
    const g = doc([lamp], { scene });
    g.nodes.push(node('m', 'material', p));
    g.edges.push({ id: 'em', from: { node: 'm', port: 'material' }, to: { node: 'fl', port: 'material' } });
    return g;
  };

  it("light the Material's own colour, not the mesh's: near black stays dark, as Raytraced has it", async () => {
    const dark = { model: 'matte', baseColor: [0.12, 0.12, 0.12, 1] };
    const n = at(await pic(withMat(dark)), 0.5, 0.5);
    const r = at(await pic(withMat(dark, rt), 'final'), 0.5, 0.5);
    const light = at(await pic(withMat({ model: 'matte', baseColor: [0.8, 0.8, 0.8, 1] })), 0.5, 0.5);
    expect(n).toBeGreaterThan(3);
    expect(n).toBeLessThan(light * 0.4);
    expect(Math.abs(n - r)).toBeLessThan(20);
  }, T);
});
