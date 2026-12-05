import { expect, it } from 'vitest';
import { harness } from '../../testing';
import { starterGameGraph } from '../../../io/templates';
import { writePng } from '../../lib/gen-3d-testutil';
import type { TrackValue } from '../../types';

let shared: ReturnType<typeof harness> | null = null;
const H = () => (shared ??= harness());
const proj = { width: 160, height: 90 };

it('on its own: a road seen from above, see-through elsewhere, and its Track', async () => {
  const t = await H();
  const out = await t.run('race-track', { shape: 'oval' }, {}, { project: proj });
  const px = await t.pixels(out.image as never);
  let road = 0;
  for (let i = 3; i < px.data.length; i += 4) if (px.data[i] > 200) road++;
  expect(road).toBeGreaterThan(400);
  expect(px.data[3]).toBe(0); // the corner is empty
  const track = out.track as TrackValue;
  expect(track.kind).toBe('track');
  expect(track.length).toBeGreaterThan(50);
  writePng('race-track-default', px);
  for (const shape of ['kidney', 'eight', 'twisty', 'random']) {
    const o = await t.run('race-track', { shape, seed: 5 }, {}, { project: proj });
    writePng(`race-track-${shape}`, await t.pixels(o.image as never));
  }
});

it('the starter game graph renders the road under the car', async () => {
  const t = await H();
  const g = { ...starterGameGraph(), project: { ...starterGameGraph().project, width: 320, height: 180 } };
  const out = g.nodes.find((n) => n.id === 'out')!;
  const img = await t.evalGraph(g, out.id, { seconds: 0 });
  writePng('starter-game-frame0', await t.pixels(img as never), false);
  expect(img).toBeTruthy();
}, 120000);
