/** Disc Gallery drawn (needs the headless graphics device). */
import { uvFit } from './draw';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { traceShaders } from '../../../live/trace';
import { loadTranslator } from '../../../live/translate';
import { Registry } from '../../define';
import { createHeadlessDevice } from '../../gpu/gpu';
import { addNode, createGraph } from '../../graph';
import { registerBuiltins } from '../../nodes';
import { harness } from '../../testing';
import type { Host, ImageValue } from '../../types';

const project = { width: 320, height: 200, fps: 25, duration: 4, loop: true };
const run = async (params: Record<string, unknown>) => {
  const t = await harness();
  const out = (await t.run('disc-gallery', params, {}, { project })).image as ImageValue;
  return { t, out, px: await t.pixels(out) };
};

describe('Disc Gallery', () => {
  it('shows made-up pictures at once, with a clickable spot for each, in every layout', async () => {
    for (const layout of ['river', 'wall', 'ring']) {
      const { out, px } = await run({ layout });
      expect(out.spots!.length, layout).toBeGreaterThan(3);
      expect(new Set(px.data).size, layout).toBeGreaterThan(50);
    }
  });

  it('open 1 is the chosen picture, exact, in the large place, in every layout', async () => {
    const place = { openAt: [0.5, 0.5], openSize: [0.8, 0.8], openItem: 0, open: 1, room: false, shadow: 0 };
    const [a, b, c] = [await run({ ...place, layout: 'river' }), await run({ ...place, layout: 'wall' }), await run({ ...place, layout: 'ring' })];
    // the middle of the frame, inside the large picture: the same pixels whatever the layout
    for (const [x, y] of [[160, 100], [80, 60], [240, 150]]) {
      for (const other of [b, c]) for (let k = 0; k < 3; k++) expect(Math.abs(a.px.at(x, y)[k] - other.px.at(x, y)[k])).toBeLessThanOrEqual(3);
    }
    expect(a.out.spots).toHaveLength(1);
  });

  it('moving fast differs from rest and repeats with the loop', async () => {
    const rest = await run({ position: 0.4 });
    const fast = await run({ position: 0.4, speed: 9 });
    let changed = 0;
    for (let i = 0; i < rest.px.data.length; i++) if (Math.abs(rest.px.data[i] - fast.px.data[i]) > 8) changed++;
    expect(changed).toBeGreaterThan(rest.px.data.length * 0.1);
    const r = await rest.t.loopCheck('disc-gallery', { speed: 6, position: 0.4 }, {}, { frames: 12, size: { width: 320, height: 200 }, exact: true });
    expect(r.exactDiff, r.text).toBe(0);
  }, 60000);

  it('runs on a live page: no compute, no storage, every shader translates', async () => {
    const registry = new Registry();
    registerBuiltins(registry);
    const made = addNode({ ...createGraph(), project: { ...createGraph().project, width: 160, height: 100 } }, registry, 'disc-gallery');
    const host: Host = { assetInfo: () => null, assetFrame: async () => null };
    const traced = await traceShaders({ device: await createHeadlessDevice(), registry, host, graph: made.graph, output: made.node.id, translate: await loadTranslator(readFileSync('public/live/rsmps-shaders.wasm')), samples: [{ seconds: 0, input: {}, canvas: { width: 160, height: 100 }, light: false }] });
    expect(traced.problems).toEqual([]);
    expect(Object.keys(traced.book).length).toBeGreaterThan(5);
  }, 60000);
});

describe('uvFit', () => {
  it('crops round the subject, and never past the edge of the picture', () => {
    expect(uvFit(1, 2, true)).toEqual([1, 0.5, 0, 0]);
    expect(uvFit(1, 2, true, [0.5, 0.4])[3]).toBeCloseTo(-0.1);
    expect(uvFit(1, 2, true, [0.5, 0])[3]).toBeCloseTo(-0.25);
    expect(uvFit(2, 1, true, [1, 0.5])[2]).toBeCloseTo(0.25);
    expect(uvFit(1, 2, false, [0, 0])).toEqual([2, 1, 0, 0]);
  });
});
