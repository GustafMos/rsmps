import { describe, expect, it, vi } from 'vitest';
import { addNode, connect, createGraph, setParam } from '../../graph';
import { BUILTIN_PALETTES } from '../../lib/pixel-palettes';
import { RenderTally, harness, renderedNodes as renderedNodesOf } from '../../testing';
import { defineNode } from '../../define';
import type { PaletteValue } from '../../types';

describe('palette', () => {
  it('built-in palettes: all of them load with their colours', async () => {
    const t = await harness();
    expect(BUILTIN_PALETTES.length).toBeGreaterThanOrEqual(8);
    const problems: string[] = [];
    for (const p of BUILTIN_PALETTES) {
      const out = (await t.run('palette', { source: 'builtin', builtin: p.id })).palette as PaletteValue;
      if (out.colors.length !== p.colors.length) problems.push(`${p.id}: ${out.colors.length} colours`);
    }
    expect(problems).toEqual([]);
    const pico = (await t.run('palette', { source: 'builtin', builtin: 'pico-8' })).palette as PaletteValue;
    expect(pico.colors[0]).toEqual([0, 0, 0]);
    expect(pico.colors[8].map((v) => Math.round(v * 255))).toEqual([255, 0, 77]);
  });

  it('custom colours pass through in order, and lightness sorting works', async () => {
    const t = await harness();
    const custom = [
      [1, 1, 1],
      [0, 0, 0],
      [0.5, 0.5, 0.5],
    ];
    const as = (await t.run('palette', { source: 'custom', custom })).palette as PaletteValue;
    expect(as.colors).toEqual(custom);
    const sorted = (await t.run('palette', { source: 'custom', custom, sort: 'lightness' })).palette as PaletteValue;
    expect(sorted.colors.map((c) => c[0])).toEqual([0, 0.5, 1]);
  });

  it('extracts the dominant colours of an image, deterministically (median cut and k-means)', async () => {
    const t = await harness();
    // Left third red, middle green, right blue (with a little noise-free variation).
    const img = t.fromFn(60, 20, (x) => (x < 20 ? [220, 30, 30, 255] : x < 40 ? [30, 200, 40, 255] : [30, 40, 210, 255]));
    for (const method of ['median-cut', 'kmeans']) {
      const a = (await t.run('palette', { source: 'extract', count: 3, method }, { image: img })).palette as PaletteValue;
      const b = (await t.run('palette', { source: 'extract', count: 3, method, follow: true }, { image: img })).palette as PaletteValue;
      expect(a.colors.length).toBe(3);
      expect(b.colors).toEqual(a.colors);
      const rgb = a.colors.map((c) => c.map((v) => Math.round(v * 255)));
      const near = (want: number[]) => rgb.some((c) => Math.abs(c[0] - want[0]) < 8 && Math.abs(c[1] - want[1]) < 8 && Math.abs(c[2] - want[2]) < 8);
      expect(near([220, 30, 30]) && near([30, 200, 40]) && near([30, 40, 210])).toBe(true);
    }
  });

  it('count larger than the number of colours returns only the distinct ones', async () => {
    const t = await harness();
    const img = t.fromFn(8, 8, (x) => (x < 4 ? [255, 0, 0, 255] : [0, 0, 255, 255]));
    const p = (await t.run('palette', { source: 'extract', count: 16 }, { image: img })).palette as PaletteValue;
    expect(p.colors.length).toBe(2);
  });

  it('extracts once from the chosen frame and stays cached across frames; "follow" re-extracts per frame', async () => {
    const t = await harness();
    const red = t.solid(16, 16, [250, 20, 20, 255]);
    const blue = t.solid(16, 16, [20, 20, 250, 255]);
    let renders = 0;
    t.registry.register(
      defineNode({
        id: 'test-timed-source',
        title: 'timed',
        category: 'input',
        description: 'red before 0.5s, blue later',
        inputs: {},
        outputs: { image: { type: 'image' } },
        params: {},
        render: (ctx) => {
          renders++;
          return { image: ctx.time.seconds < 0.5 ? red : blue };
        },
      }),
    );
    const build = (params: Record<string, unknown>) => {
      const src = addNode(createGraph('x'), t.registry, 'test-timed-source');
      const pal = addNode(src.graph, t.registry, 'palette', { x: 0, y: 0 }, { source: 'extract', count: 2, ...params });
      return { g: connect(pal.graph, t.registry, { node: src.node.id, port: 'image' }, { node: pal.node.id, port: 'image' }), id: pal.node.id };
    };
    const fixed = build({ frame: 0 });
    const seen: number[] = [];
    for (const s of [0, 0.25, 1, 2, 3]) seen.push(((await t.evalGraph(fixed.g, fixed.id, { seconds: s, port: 'palette' })) as PaletteValue).colors[0][0]);
    expect(seen.every((v) => v > 0.9)).toBe(true); // always the red of second 0
    expect(renders).toBe(1); // upstream and extraction ran once for 5 frames
    const later = build({ frame: 2 });
    expect(((await t.evalGraph(later.g, later.id, { seconds: 0, port: 'palette' })) as PaletteValue).colors[0][2]).toBeGreaterThan(0.9);
    const follow = build({ follow: true });
    expect(((await t.evalGraph(follow.g, follow.id, { seconds: 2, port: 'palette' })) as PaletteValue).colors[0][2]).toBeGreaterThan(0.9);
  });

  it('with "Every frame" off a live source (stamped with a new tick each frame) does not make it re-extract', async () => {
    const t = await harness();
    const red = t.solid(16, 16, [250, 20, 20, 255]);
    t.registry.register(
      defineNode({
        id: 'test-live-source',
        title: 'live',
        category: 'input',
        description: 'live picture, stamped by the player on every frame',
        inputs: {},
        outputs: { image: { type: 'image' } },
        params: { liveTick: { type: 'string', default: '', label: 'Live tick', visibleIf: () => false } },
        render: (ctx) => ({ image: ctx.time.frame >= 0 ? red : red }),
      }),
    );
    const src = addNode(createGraph('x'), t.registry, 'test-live-source');
    const pal = addNode(src.graph, t.registry, 'palette', { x: 0, y: 0 }, { source: 'extract', count: 2 });
    let g = connect(pal.graph, t.registry, { node: src.node.id, port: 'image' }, { node: pal.node.id, port: 'image' });
    const reads = vi.spyOn(t.gpu, 'read');
    const tally = new RenderTally();
    for (let f = 0; f < 6; f++) {
      g = setParam(g, src.node.id, 'liveTick', String(f)); // what the player's stampLive does
      tally.add(await t.engine.evaluate({ graph: g, node: pal.node.id, port: 'palette', seconds: f / 30 }));
    }
    expect(tally.get(pal.node.id)).toBe(1);
    expect(reads).toHaveBeenCalledTimes(1);
    // changing a palette setting extracts again
    g = setParam(g, pal.node.id, 'count', 3);
    expect(renderedNodesOf(await t.engine.evaluate({ graph: g, node: pal.node.id, port: 'palette', seconds: 0.5 }))).toContain(pal.node.id);
  });
  it('with "Every frame" on a live source still re-extracts on each new live frame (even paused)', async () => {
    const t = await harness();
    const red = t.solid(16, 16, [250, 20, 20, 255]);
    t.registry.register(
      defineNode({
        id: 'test-live-source-2',
        title: 'live',
        category: 'input',
        description: 'live picture',
        inputs: {},
        outputs: { image: { type: 'image' } },
        params: { liveTick: { type: 'string', default: '', label: 'Live tick', visibleIf: () => false } },
        render: () => ({ image: red }),
      }),
    );
    const src = addNode(createGraph('x'), t.registry, 'test-live-source-2');
    const pal = addNode(src.graph, t.registry, 'palette', { x: 0, y: 0 }, { source: 'extract', count: 2, follow: true });
    let g = connect(pal.graph, t.registry, { node: src.node.id, port: 'image' }, { node: pal.node.id, port: 'image' });
    const tally = new RenderTally();
    for (let f = 0; f < 3; f++) {
      g = setParam(g, src.node.id, 'liveTick', String(f));
      tally.add(await t.engine.evaluate({ graph: g, node: pal.node.id, port: 'palette', seconds: 0 }));
    }
    expect(tally.get(pal.node.id)).toBe(3);
  });
});
