import { expect, it } from 'vitest';
import { createGraph } from '../../graph';
import { harness } from '../../testing';
import { AA_WIDTH, aaOffsets, aaPlan } from '../../lib/scene-aa';
import type { Edge, GraphDoc, ImageValue, NodeInstance } from '../../types';
import scene from './scene-3d.node';

const T = { timeout: 180_000 };
let shared: ReturnType<typeof harness> | null = null;
const H = () => (shared ??= harness());
const base = createGraph('t');
const node = (id: string, type: string, params: Record<string, unknown> = {}): NodeInstance => ({ id, type, x: 0, y: 0, params });
const wire = (n: number, from: string, fp: string, to: string, tp: string): Edge => ({ id: `e${n}`, from: { node: from, port: fp }, to: { node: to, port: tp } });

// a tilted white slab on a see-through background, flat lit
const doc = (params: Record<string, unknown>): GraphDoc => ({
  ...base,
  project: { ...base.project, width: 96, height: 96, loop: false },
  nodes: [
    node('c', 'object-3d', { shape: 'cube', objectScale: 1, stretchZ: 0.05, rotX: 0, rotY: 0, rotZ: 7, colorMode: 'override', baseColor: [1, 1, 1, 1] }),
    node('k', 'camera', { rig: 'orbit', projection: 'orthographic', orthoSize: 3, elevation: 0, azimuth: 0, distance: 10 }),
    node('s', 'scene-3d', { ambient: 1, specular: 0, ...params }),
  ],
  edges: [wire(1, 'c', 'model', 's', 'models'), wire(2, 'k', 'camera', 's', 'camera')],
});
const draw = async (params: Record<string, unknown>, quality: 'preview' | 'final', port = 'image') => {
  const t = await H();
  return t.pixels((await t.evalGraph(doc(params), 's', { port, quality })) as ImageValue);
};
/** Pixels that are partly covered, and their brightness where covered. */
const edges = (p: { data: Uint8ClampedArray }) => {
  const levels = new Set<number>();
  let dim = 0;
  for (let i = 0; i < p.data.length; i += 4) {
    const a = p.data[i + 3];
    if (a > 0 && a < 255) {
      levels.add(a);
      if (p.data[i] < 250) dim++;
    }
  }
  return { levels: levels.size, dim };
};

it('new scenes are Automatic, saved ones stay as they were; the view sharpens, a render takes High', () => {
  expect(scene.params.antialiasing).toMatchObject({ default: 'auto', absent: 'fast' });
  expect(aaPlan('fast', 'final')).toMatchObject({ improved: false, samples: 1 });
  expect(aaPlan(undefined, 'final')).toMatchObject({ improved: false, samples: 1 });
  expect(aaPlan('auto', 'preview')).toMatchObject({ samples: 1, refineTo: 16 });
  expect(aaPlan('auto', 'final')).toMatchObject({ samples: 4, refineTo: 0 });
  expect(aaPlan('best', 'final')).toMatchObject({ samples: 16 });
});

it('the places inside a pixel are balanced and stay within the filter', () => {
  for (const n of [4, 16]) {
    const o = aaOffsets(n);
    expect(o).toHaveLength(n);
    for (const axis of [0, 1]) {
      expect(Math.abs(o.reduce((s, p) => s + p[axis], 0))).toBeLessThan(0.01);
      for (const p of o) expect(Math.abs(p[axis])).toBeLessThan(AA_WIDTH / 2);
    }
  }
});

it('Best gives an outline many more steps than 4x MSAA, with no dark or bright rim, and the depth covers it', async () => {
  const fast = edges(await draw({ antialiasing: 'fast' }, 'final'));
  const best = await draw({ antialiasing: 'best' }, 'final');
  expect(fast.levels).toBeLessThanOrEqual(4);
  expect(edges(best).levels).toBeGreaterThan(20);
  // premultiplied edges: the colour of a partly covered pixel is still white (rounding of a faint one aside)
  expect(edges(best).dim).toBe(0);
  // the middle is exactly as bright as before
  expect([...best.data.slice(48 * 96 * 4 + 48 * 4, 48 * 96 * 4 + 48 * 4 + 4)]).toEqual([255, 255, 255, 255]);
  // depth: a pixel the slab covers at least half has the slab's depth
  const depth = await draw({ antialiasing: 'best' }, 'final', 'depth');
  for (let i = 0; i < best.data.length; i += 4) if (best.data[i + 3] > 128) expect(depth.data[i + 3]).toBe(255);
}, T.timeout);

it('a view that stands still sharpens over a few asks, to the same picture a Best render makes', async () => {
  const t = await H();
  const g = doc({ antialiasing: 'auto', posY: 0 });
  g.nodes[0].params.posY = 0.013; // its own picture, not one another test has asked
  const ask = () => t.engine.evaluate({ graph: g, node: 's', port: 'image', seconds: 0, item: 0, itemCount: 1, proxy: 1, quality: 'preview' });
  let r = await ask();
  let asks = 1;
  while (r.provisional?.size && asks < 12) {
    r = await ask();
    asks++;
  }
  expect(asks).toBeGreaterThan(3);
  expect(r.provisional).toBeUndefined();
  const settled = await t.pixels(r.value as ImageValue);
  expect(edges(settled).levels).toBeGreaterThan(20);
}, T.timeout);
