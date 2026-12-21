/**
 * Raytraced 3D Scene: Viewport samples vs Render samples, the small "moving" picture while the view changes, a camera move that only traces,
 * and a finished still scene that does nothing more.
 */
import { expect, it } from 'vitest';
import { createGraph } from '../../graph';
import { harness } from '../../testing';
import { RT_MOVE_SCALE, rtClock, rtLimits, rtStats, rtStatsReset } from '../../lib/raytrace/rt-render';
import { rtPipeline } from '../../lib/raytrace/rt-trace';
import type { Edge, GraphDoc, Host, ImageValue, NodeInstance } from '../../types';
import scene, { rtRenderSamples, rtViewSamples } from './scene-3d.node';

const T = { timeout: 300_000 };
const noHost: Host = { assetInfo: () => null, assetFrame: async () => null };
let shared: ReturnType<typeof harness> | null = null;
const H = () => (shared ??= harness([], noHost));
const base = createGraph('t');
const W = 96;
const HT = 64;
const proj = { ...base.project, width: W, height: HT, loop: false };
const node = (id: string, type: string, params: Record<string, unknown> = {}): NodeInstance => ({ id, type, x: 0, y: 0, params });
const wire = (n: number, from: string, fp: string, to: string, tp: string): Edge => ({ id: `e${n}`, from: { node: from, port: fp }, to: { node: to, port: tp } });
const floor = node('f', 'object-3d', { shape: 'plane', objectScale: 4, rotX: 0, colorMode: 'override', baseColor: [0.8, 0.8, 0.8, 1], posY: -0.5 });
const ball = node('b', 'object-3d', { shape: 'sphere', objectScale: 0.8, posX: -0.4, posY: 0, colorMode: 'override', baseColor: [0.9, 0.3, 0.2, 1] });
const doc = (sceneParams: Record<string, unknown>, azimuth = 30): GraphDoc => ({
  ...base,
  project: proj,
  nodes: [floor, ball, node('s', 'scene-3d', { lightElevation: 50, lightAzimuth: 40, raytraced: true, ...sceneParams }), node('k', 'camera', { rig: 'orbit', elevation: 25, azimuth, distance: 7 })],
  edges: [wire(1, 'f', 'model', 's', 'models'), wire(2, 'b', 'model', 's', 'models'), wire(3, 'k', 'camera', 's', 'camera')],
});

async function ask(g: GraphDoc, quality?: 'preview' | 'final') {
  const h = await H();
  const res = await h.engine.evaluate({ graph: g, node: 's', port: 'image', quality });
  const img = res.value as ImageValue;
  return { res, note: res.provisional?.get('s'), done: res.notes?.get('s'), w: img.width, h: img.height, rendered: res.timings.has('s') };
}

/** Runs the player's loop for one picture: asks again while it is provisional. */
async function settle(g: GraphDoc, max = 200) {
  let last = await ask(g);
  for (let i = 0; i < max && last.note; i++) last = await ask(g);
  return last;
}

async function ready() {
  const h = await H();
  rtLimits.tooSlowTileMs = Infinity; // a software card's speed varies; this test is not about the slow-card refusal
  await rtPipeline(h.gpu.facade());
}

it('the legacy Raytrace quality still gives its old sample count to a node that never stored the new settings', () => {
  expect(rtViewSamples({ rtQuality: 'quick' })).toBe(16);
  expect(rtViewSamples({ rtQuality: 'good' })).toBe(64);
  expect(rtViewSamples({ rtQuality: 'best' })).toBe(256);
  expect(rtRenderSamples({ rtQuality: 'best' })).toBe(256);
  expect(rtRenderSamples({ rtQuality: 'quick' })).toBe(16);
  // a node that has the new settings uses them
  expect(rtViewSamples({ rtQuality: 'best', rtViewSamples: 16, rtRenderSamples: 256 })).toBe(16);
  expect(rtRenderSamples({ rtQuality: 'quick', rtViewSamples: 16, rtRenderSamples: 256 })).toBe(256);
  // new nodes: 16 to look at, 256 to render
  expect(scene.params.rtViewSamples.default).toBe(16);
  expect(scene.params.rtRenderSamples.default).toBe(256);
  // a High quality render raises what the picture sharpens to
  expect(scene.heavy!.best!({ raytraced: true, rtViewSamples: 16, rtRenderSamples: 256 } as never)).toEqual({ rtViewSamples: 256 });
  expect(scene.heavy!.best!({ raytraced: true, rtQuality: 'quick' } as never)).toEqual({ rtViewSamples: 16 });
});

it('an old project (Quick, no new settings) sharpens to 16 samples; a new one to its Viewport samples; an export takes the Render samples', async () => {
  await ready();
  const old = await settle(doc({ rtQuality: 'quick' }));
  expect(old.done).toMatch(/^Raytraced · done · 16 samples · \d+ ms each · \d+ px tiles$/);
  const view = await settle(doc({ rtViewSamples: 4, rtRenderSamples: 8 }));
  expect(view.done).toMatch(/^Raytraced · done · 4 samples/);
  const before = rtStats.passes;
  const fin = await ask(doc({ rtViewSamples: 4, rtRenderSamples: 8 }), 'final');
  expect(fin.note).toBeUndefined();
  expect(rtStats.passes - before).toBe(8);
}, T.timeout);

it('a pass cut between two groups of tiles gives the same bytes as one traced in a piece (preview with a tiny budget = export)', async () => {
  await ready();
  const h = await H();
  const g = doc({ rtViewSamples: 6, rtRenderSamples: 6 });
  const budget = rtLimits.askBudgetMs;
  rtLimits.askBudgetMs = 1e-6; // every ask ends after its first group of tiles
  rtLimits.tile = 16; // several groups per pass: on a fast card the tiles would grow past this small picture and no pass would be cut
  const before = rtStats.traceCalls;
  const small = await settle(g, 2000);
  rtLimits.askBudgetMs = budget;
  rtLimits.tile = undefined;
  expect(rtStats.traceCalls - before).toBeGreaterThan(12); // several asks per pass, cut part way
  expect(small.done).toMatch(/done · 6 samples/);
  const a = new Uint8ClampedArray((await h.pixels((await h.engine.evaluate({ graph: g, node: 's', port: 'image' })).value as ImageValue)).data);
  h.engine.clear();
  const fin = await h.engine.evaluate({ graph: g, node: 's', port: 'image', quality: 'final' });
  const b = new Uint8ClampedArray((await h.pixels(fin.value as ImageValue)).data);
  expect(a.length).toBe(b.length);
  expect(a.every((v, i) => v === b[i])).toBe(true);
}, T.timeout);

it('orbiting: a picture that keeps changing is a small one-sample picture enlarged to full size, the scene is not packed or uploaded again, and it sharpens once still', async () => {
  await ready();
  const real = rtClock.now;
  const budget = rtLimits.askBudgetMs;
  let t = real() + 100_000; // a still moment after whatever the earlier tests asked
  rtClock.now = () => t;
  try {
    const first = await settle(doc({ rtViewSamples: 4, rtRenderSamples: 4 }, 0));
    expect(first.done).toMatch(/done · 4 samples/);
    const s0 = { packs: rtStats.packs, uploads: rtStats.uploads, reuse: rtStats.sceneReuse, accums: rtStats.accums, moving: rtStats.moving };
    for (const az of [5, 10, 15, 20, 25]) {
      t += 50;
      const r = await ask(doc({ rtViewSamples: 4, rtRenderSamples: 4 }, az));
      expect(r.note).toBe('Raytraced · moving');
      expect([r.w, r.h]).toEqual([W, HT]); // full size, not the small picture
    }
    expect(rtStats.moving - s0.moving).toBe(5);
    expect(RT_MOVE_SCALE).toBe(4);
    // a camera move reuses the packed scene on the card: nothing packed, nothing uploaded, no full size buffer made
    expect(rtStats.packs).toBe(s0.packs);
    expect(rtStats.uploads).toBe(s0.uploads);
    expect(rtStats.accums).toBe(s0.accums);
    expect(rtStats.sceneReuse).toBeGreaterThan(s0.reuse);
    // the same picture asked again at once is still "moving" (nothing traced again)
    t += 50;
    const calls = rtStats.traceCalls;
    expect((await ask(doc({ rtViewSamples: 4, rtRenderSamples: 4 }, 25))).note).toBe('Raytraced · moving');
    expect(rtStats.traceCalls).toBe(calls);
    // still for a moment: it sharpens at full size, from the first sample (no "starting" flash of the normal picture)
    t += 300;
    rtLimits.askBudgetMs = 1; // each ask goes on only a little, so the steps show
    const notes: (string | undefined)[] = [];
    let last = await ask(doc({ rtViewSamples: 4, rtRenderSamples: 4 }, 25));
    notes.push(last.note);
    for (let i = 0; i < 200 && last.note; i++) { last = await ask(doc({ rtViewSamples: 4, rtRenderSamples: 4 }, 25)); notes.push(last.note); }
    expect(notes[0]).toMatch(/^Raytraced · \d+ of 4$/);
    expect(last.done).toMatch(/done · 4 samples/);
    expect(rtStats.packs).toBe(s0.packs);
    expect(rtStats.uploads).toBe(s0.uploads);
  } finally {
    rtLimits.askBudgetMs = budget;
    rtClock.now = real;
  }
}, T.timeout);

it('a still scene that is done does nothing more, however often the player asks', async () => {
  await ready();
  const g = doc({ rtViewSamples: 4, rtRenderSamples: 4 }, 40);
  const done = await settle(g);
  expect(done.done).toMatch(/done · 4 samples/);
  rtStatsReset();
  for (let i = 0; i < 60; i++) {
    const r = await ask(g);
    expect(r.note).toBeUndefined();
    expect(r.rendered).toBe(false); // served from the cache
  }
  expect(rtStats).toMatchObject({ asks: 0, traceCalls: 0, passes: 0, packs: 0, uploads: 0, accums: 0, resolves: 0, skyTables: 0, moving: 0 });
}, T.timeout);
