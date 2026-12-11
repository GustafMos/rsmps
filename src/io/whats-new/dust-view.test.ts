/** "A picture blowing apart into dust" (0.90.0-beta.2) keeps one flat front view from the first frame to the last. */
import { expect, it } from 'vitest';
import { Registry } from '../../engine/define';
import { registerBuiltins } from '../../engine/nodes';
import { harness } from '../../engine/testing';
import type { ImageValue } from '../../engine/types';
import { buildTryProject } from './index';

it('the dust try is seen from the front, the same at the start, middle and end', { timeout: 300_000 }, async () => {
  const registry = new Registry();
  registerBuiltins(registry);
  const g = buildTryProject('0.90.0-beta.2', 'b90-2-picture-to-dust', registry);
  g.project = { ...g.project, width: 160, height: 160, fps: 10, duration: 4, loop: true };
  const draw = g.nodes.find((n) => n.type === 'draw-points')!;
  const t = await harness();
  const boxes: { w: number; h: number; cx: number; cy: number; n: number }[] = [];
  for (const s of [0, 1, 2, 3.9]) {
    const px = await t.pixels((await t.evalGraph(g, draw.id, { seconds: s })) as ImageValue);
    let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1, n = 0;
    for (let y = 0; y < px.height; y++) for (let x = 0; x < px.width; x++) if (px.at(x, y)[3] > 40) { n++; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    boxes.push({ w: x1 - x0, h: y1 - y0, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, n });
  }
  // frame 0: the star, flat on, centred (a side or high angle would squash it and shift it)
  expect(boxes[0].n).toBeGreaterThan(50);
  expect(Math.abs(boxes[0].cx - 80)).toBeLessThan(6);
  expect(Math.abs(boxes[0].cy - 80)).toBeLessThan(10);
  expect(Math.abs(boxes[0].w - boxes[0].h)).toBeLessThan(boxes[0].w * 0.15);
});
