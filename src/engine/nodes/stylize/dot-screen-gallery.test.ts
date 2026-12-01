/**
 * Looks at the Dot Screen and Glow Blobs templates: renders each with a synthetic face-like picture and writes PNGs.
 *
 *   DOT_SCREEN_GALLERY=1 RSMPS_PREVIEW_DIR=/some/folder npx vitest run src/engine/nodes/stylize/dot-screen-gallery.test.ts
 *
 * Skipped otherwise.
 */
import { expect, it } from 'vitest';
import { harness } from '../../testing';
import { defineNode } from '../../define';
import { writePng } from '../../lib/gen-3d-testutil';
import { TEMPLATES, templateGraph } from '../../../io/templates';
import type { ImageValue } from '../../types';

const ON = !!process.env.DOT_SCREEN_GALLERY;

function face(x: number, y: number, w: number, h: number): [number, number, number, number] {
  const nx = (x - w * 0.5) / (w * 0.5);
  const ny = (y - h * 0.42) / (h * 0.5);
  let v = 0.08 + 0.06 * Math.sin(x * 0.03) * Math.cos(y * 0.02);
  const head = Math.hypot(nx / 0.62, ny / 0.5);
  if (head < 1) v = 0.35 + 0.55 * (1 - head * head) + 0.1 * Math.sin(y * 0.09);
  // side shadow
  if (head < 1 && nx > 0.1) v *= 1 - 0.7 * Math.min(1, (nx - 0.1) * 1.8);
  const eye = (cx: number) => Math.hypot((nx - cx) / 0.12, (ny + 0.1) / 0.05);
  if (eye(-0.25) < 1 || eye(0.22) < 1) v = 0.05;
  if (Math.hypot((nx + 0.02) / 0.22, (ny - 0.3) / 0.07) < 1) v = 0.04;
  if (Math.hypot((nx + 0.03) / 0.07, (ny - 0.05) / 0.16) < 1) v = Math.max(v, 0.75);
  // shoulders
  if (ny > 0.62 && Math.abs(nx) < 0.95) v = Math.max(v, 0.3 + 0.2 * Math.sin(x * 0.05));
  const b = Math.max(0, Math.min(255, Math.round(v * 255)));
  return [b, b, b, 255];
}

it.skipIf(!ON)('renders the templates over a synthetic face', async () => {
  for (const id of ['dot-screen', 'glow-blobs']) {
    const t = TEMPLATES.find((x) => x.id === id)!;
    const holder: { image: ImageValue | null } = { image: null };
    const h = await harness([
      defineNode({ id: 'template-test-source', title: 'Test source', category: 'input', description: 'test', inputs: {}, outputs: { image: { type: 'image' } }, params: { assets: { type: 'assets', default: [], accept: 'any' } }, render: () => ({ image: holder.image }) }),
    ]);
    const g = templateGraph(t);
    const out = g.nodes.find((n) => h.registry.get(n.type)?.category === 'output')!;
    for (const [name, W, H] of [['portrait', 540, 720], ['landscape', 960, 540]] as const) {
      holder.image = h.fromFn(W, H, (x, y) => face(x, y, W, H), 0.5);
      const run = { ...g, project: { ...g.project, width: W, height: H }, nodes: g.nodes.map((n) => (n.type === 'media-in' ? { ...n, type: 'template-test-source' } : n)) };
      const img = (await h.evalGraph(run, out.id, { seconds: 0 })) as ImageValue;
      writePng(`${id}-${name}`, await h.pixels(img), false);
    }
    // placeholder: nothing wired into the source
    holder.image = null;
    const empty = { ...g, project: { ...g.project, width: 540, height: 720 }, nodes: g.nodes.map((n) => (n.type === 'media-in' ? { ...n, type: 'template-test-source' } : n)) };
    const img = (await h.evalGraph(empty, out.id, { seconds: 0 })) as ImageValue | null;
    if (img) writePng(`${id}-placeholder`, await h.pixels(img), true);
    holder.image = h.fromFn(540, 720, (x, y) => face(x, y, 540, 720), 0.5);
    writePng(`face-source`, await h.pixels(holder.image), false);
  }
  expect(true).toBe(true);
}, 180000);
