/**
 * The "Raytraced smoke and fire" try (0.90.0-beta.27) as the owner uses it: not playing, Orbit view. Where does an ask go, does a done
 * still scene stop, and does an orbit step re-do only the camera?
 */
import { expect, it } from 'vitest';
import { buildTryProject } from '../../../io/whats-new/index';
import { Registry } from '../../define';
import { registerBuiltins } from '../../nodes';
import { harness } from '../../testing';
import type { ImageValue } from '../../types';
import { rtClock, rtLimits, rtStats, rtStatsReset } from './rt-render';
import { rtPipeline } from './rt-trace';

it('smoke try: phases of an ask, then nothing once done, and an orbit step re-traces only', { timeout: 600_000 }, async () => {
  const registry = new Registry();
  registerBuiltins(registry);
  const g = buildTryProject('0.90.0-beta.27', 'b90-27-raytraced-smoke', registry);
  g.project = { ...g.project, width: 480, height: 270 };
  const sc = g.nodes.find((n) => n.type === 'scene-3d')!;
  const cam = g.nodes.find((n) => n.type === 'camera')!;
  sc.params = { ...sc.params, rtViewSamples: 3, rtRenderSamples: 3 };
  const h = await harness();
  rtLimits.tooSlowTileMs = Infinity;
  await rtPipeline(h.gpu.facade());
  const ask = async () => {
    const t0 = performance.now();
    const res = await h.engine.evaluate({ graph: g, node: sc.id, port: 'image', seconds: 0, quality: 'preview' });
    const ms = performance.now() - t0;
    await h.pixels(res.value as ImageValue);
    return { res, ms, note: res.provisional?.get(sc.id), others: [...res.timings.keys()].filter((k) => k !== sc.id && k !== cam.id) };
  };
  rtStatsReset();
  const asks: number[] = [];
  let last = await ask();
  asks.push(last.ms);
  for (let i = 0; i < 100 && last.note; i++) { last = await ask(); asks.push(last.ms); if (i > 0) expect(last.others).toEqual([]); } // the smoke, floor, ball and sky are made once
  console.log('SMOKE phases ms', JSON.stringify(Object.fromEntries(Object.entries(rtStats.ms).map(([k, v]) => [k, Math.round(v)]))), 'asks', asks.map(Math.round).join(','), 'counters', JSON.stringify({ ...rtStats, ms: undefined }));
  expect(last.note).toBeUndefined();
  expect(rtStats.packs).toBe(1);
  expect(rtStats.uploads).toBe(1);
  expect(rtStats.accums).toBe(1);
  expect(rtStats.skyTables).toBeLessThanOrEqual(rtStats.asks); // asked per ask, but the table itself is made once per sky picture (see rt-trace skyTable)
  // done: a still, paused scene does zero work however many ticks come
  rtStatsReset();
  for (let i = 0; i < 100; i++) {
    const r = await ask();
    expect(r.note).toBeUndefined();
    expect(r.res.timings.size).toBe(0);
  }
  expect(rtStats).toMatchObject({ asks: 0, traceCalls: 0, passes: 0, packs: 0, uploads: 0, accums: 0, resolves: 0, skyTables: 0, moving: 0 });
  // an orbit step: only the camera is re-made, the scene on the card is reused
  const real = rtClock.now;
  let t = real() + 100_000;
  rtClock.now = () => t;
  try {
    t += 5000;
    cam.params = { ...cam.params, azimuth: 3 };
    expect((await ask()).note).toBe('Raytraced · starting'); // the first step after a still moment: the normal picture, at once
    for (const az of [6, 9, 12]) {
      t += 40;
      cam.params = { ...cam.params, azimuth: az };
      rtStatsReset();
      const r = await ask();
      expect(r.note).toBe('Raytraced · moving');
      expect(r.others).toEqual([]); // nothing upstream re-ran
      expect(rtStats.packs).toBe(0);
      expect(rtStats.uploads).toBe(0);
      expect(rtStats.accums).toBe(0);
      expect(rtStats.sceneReuse).toBe(1);
    }
  } finally {
    rtClock.now = real;
  }
});
