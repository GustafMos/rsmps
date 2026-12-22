/**
 * The look of the rain: what a new node draws, what one saved before these settings keeps, rings in the camera drawing, and that thin rain
 * does not vanish in a small preview or in the dark.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { orbitBy, withWorkCamera } from '../../../ui/viewer/orbitView';
import { addNode, connect, createGraph, setParam } from '../../graph';
import { liveViews, reaim } from '../../lib/live-view';
import { clearRainRuns } from '../../lib/rain-depth/sim';
import { harness, type Harness } from '../../testing';
import type { GraphDoc, ImageValue } from '../../types';

const T = { timeout: 300_000 };
const W = 320;
const H = 180;
/** A far wall, a near block and a floor coming toward you. */
const depthAt = (u: number, v: number) => (u > 0.38 && u < 0.62 && v > 0.3 && v < 0.75 ? 0.8 : v > 0.7 ? 0.1 + ((v - 0.7) / 0.3) * 0.75 : 0.1);

/** The settings of the look as they were before they changed. */
const OLD = { size: 2.4, streak: 1, opacity: 0.85, splashDetail: 0, lit: 0 };

let t: Harness;
afterAll(() => t && clearRainRuns(t.gpu.device));

/** A Rain node over a depth map and a flat picture of one grey. `preview`: as in a scaled-down preview, where a unit pixel is that much of a texel. `saved`: these are ALL its stored settings, as in an old project. */
async function rig(o: { preview?: number; grey?: number; params?: Record<string, unknown>; saved?: Record<string, unknown> } = {}) {
  t ??= await harness();
  clearRainRuns(t.gpu.device);
  liveViews.clear();
  let g: GraphDoc = createGraph('t');
  g.project = { ...g.project, width: W, height: H, referenceSide: H, fps: 30, duration: 20, loop: false };
  const node = addNode(g, t.registry, 'rain-on-depth', { x: 300, y: 0 }, { amount: 3000, ...o.params });
  const id = node.node.id;
  g = node.graph;
  if (o.saved) g = { ...g, nodes: g.nodes.map((n) => (n.id === id ? { ...n, params: o.saved! } : n)) };
  const grey = o.grey ?? 60;
  for (const [port, make] of [
    ['depth', (x: number, y: number) => { const d = Math.round(depthAt((x + 0.5) / W, (y + 0.5) / H) * 255); return [d, d, d, 255]; }],
    ['image', () => [grey, grey, grey, 255]],
  ] as const) {
    const src = addNode(g, t.registry, t.source(t.fromFn(W, H, make as never, o.preview ?? 1)), { x: 0, y: 0 });
    g = connect(src.graph, t.registry, { node: src.node.id, port: 'out' }, { node: id, port });
  }
  const px = async (graph: GraphDoc = g, port: 'image' | 'rain' = 'rain', seconds = 1) => t.pixels((await t.evalGraph(graph, id, { port, seconds })) as ImageValue);
  const camera = async (graph: GraphDoc = g) => {
    await px(graph);
    const live = liveViews.get(id)!;
    return reaim(live.camera!, live.centre);
  };
  return { g, id, px, camera };
}

type Pix = Awaited<ReturnType<Harness['pixels']>>;
const same = (a: Pix, b: Pix) => Buffer.from(a.data).equals(Buffer.from(b.data));
const alphaSum = (p: Pix) => {
  let s = 0;
  for (let i = 3; i < p.data.length; i += 4) s += p.data[i];
  return s;
};
const alphaMax = (p: Pix) => {
  let s = 0;
  for (let i = 3; i < p.data.length; i += 4) s = Math.max(s, p.data[i]);
  return s;
};
/** How much two rain pictures differ, as a share of the rain in the first. */
const apart = (a: Pix, b: Pix) => {
  let s = 0;
  for (let i = 3; i < a.data.length; i += 4) s += Math.abs(a.data[i] - b.data[i]);
  return s / alphaSum(a);
};

describe('Rain look', () => {
  it('a new node has the thin look; one saved without these settings draws as it did, flat and through a camera', T, async () => {
    const fresh = await rig();
    expect(fresh.g.nodes.find((n) => n.id === fresh.id)!.params).toMatchObject({ size: 1.4, streak: 1.6, opacity: 0.6, splashDetail: 1, lit: 0.7 });
    const newLook = await fresh.px();

    const pictures = async (r: Awaited<ReturnType<typeof rig>>) => {
      const out: Pix[] = [];
      for (const s of [0, 0.3, 1]) out.push(await r.px(r.g, 'image', s));
      out.push(await r.px(withWorkCamera(r.g, r.id, orbitBy(await r.camera(), 30, 0), t.registry), 'image'));
      return out;
    };
    const saved = await pictures(await rig({ saved: { amount: 3000 } }));
    const spelled = await pictures(await rig({ params: OLD }));
    saved.forEach((p, i) => expect(same(p, spelled[i]), `picture ${i}`).toBe(true));
    expect(same(await (await rig({ params: OLD })).px(), newLook)).toBe(false);
  });

  it('through the own camera the new look and the rings are the flat picture', T, async () => {
    for (const rings of [0, 1]) {
      const r = await rig({ params: { rings } });
      const front = withWorkCamera(r.g, r.id, await r.camera(), t.registry);
      for (const s of [0.5, 1]) {
        const d = apart(await r.px(r.g, 'rain', s), await r.px(front, 'rain', s));
        console.log(`front, rings ${rings}, at ${s} s: ${(d * 100).toFixed(2)}% of the rain differs`);
        expect(d).toBeLessThan(0.06);
      }
    }
  });

  it('rings lie on the ground when the camera turns', T, async () => {
    const r = await rig({ params: { rings: 1 } });
    const start = await r.camera();
    for (const [az, el] of [[25, 0], [0, 20]]) {
      const cam = orbitBy(start, az, el);
      const off = await r.px(withWorkCamera(setParam(r.g, r.id, 'rings', 0), r.id, cam, t.registry));
      const on = await r.px(withWorkCamera(r.g, r.id, cam, t.registry));
      let ground = 0;
      let air = 0;
      for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++) {
          if (on.at(x, y)[3] - off.at(x, y)[3] < 12) continue;
          if (y > H * 0.55) ground++;
          else if (y < H * 0.2) air++;
        }
      expect(ground).toBeGreaterThan(150);
      expect(air).toBeLessThan(ground * 0.05);
    }
  });

  it('thin rain is still there in a small preview', T, async () => {
    for (const preview of [0.3, 0.18]) {
      // far rain only, the thinnest and faintest there is; looked at above the block, where drops only fall
      const r = await rig({ preview, params: { zFar: 0.2, zNear: 0.2, amount: 1500 } });
      const p = await r.px();
      let max = 0;
      let lit = 0;
      const rows = Math.floor(p.height * 0.25);
      for (let y = 0; y < rows; y++)
        for (let x = 0; x < p.width; x++) {
          max = Math.max(max, p.at(x, y)[3]);
          if (p.at(x, y)[3] > 12) lit++;
        }
      process.stderr.write(`small preview ${preview}: strongest ${max}, ${((lit / (rows * p.width)) * 100).toFixed(1)}% of pixels\n`);
      // without the least alpha these drops stay under 12 of 255
      expect(lit, `preview ${preview}`).toBeGreaterThan(rows * p.width * 0.02);
    }
  });

  it('Catch light dims rain in the dark but does not lose it', T, async () => {
    const grey = 6;
    const added = async (lit: number) => {
      const r = await rig({ grey, params: { lit } });
      const p = await r.px(r.g, 'image');
      let sum = 0;
      let seen = 0;
      for (let i = 0; i < p.data.length; i += 4) {
        const d = Math.max(0, p.data[i + 1] - grey);
        sum += d;
        if (d > 20) seen++;
      }
      return { sum, seen };
    };
    const plain = await added(0);
    const lit = await added(0.7);
    console.log(`dark scene: Catch light keeps ${((lit.sum / plain.sum) * 100).toFixed(0)}% of the rain's light, ${lit.seen} pixels clearly lit`);
    expect(lit.sum).toBeGreaterThan(plain.sum * 0.6);
    expect(lit.sum).toBeLessThan(plain.sum);
    expect(lit.seen).toBeGreaterThan(300);
  });
});
