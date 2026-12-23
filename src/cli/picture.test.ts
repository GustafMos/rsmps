import { describe, expect, it } from 'vitest';
import type { GraphDoc } from '../engine/types';
import { createRegistry } from './nodes';
import { createPictureRenderer, toneLine, toneShares } from './picture';

const graph = (nodes: [string, string, Record<string, unknown>?][], wires: string[]): GraphDoc =>
  ({
    version: 2,
    project: { width: 128, height: 128, fps: 30, duration: 2, loop: true },
    nodes: nodes.map(([id, type, params]) => ({ id, type, params: params ?? {}, x: 0, y: 0 })),
    edges: wires.map((w, i) => {
      const [a, b] = w.split(' -> ').map((s) => s.split('.'));
      return { id: `e${i}`, from: { node: a[0], port: a[1] }, to: { node: b[0], port: b[1] } };
    }),
  }) as unknown as GraphDoc;

const scene = (params: Record<string, unknown>) =>
  graph(
    [['o', 'modeler-3d'], ['sky', 'sky', { sky: 'sunset' }], ['s', 'scene-3d', params], ['out', 'image-out']],
    ['o.model -> s.models', 'sky.sky -> s.sky', 's.image -> out.image'],
  );

describe('headless pictures', () => {
  const registry = createRegistry();

  it('says so when much of a picture is blown out or nearly black, and nothing when it is fine', () => {
    const rgb = (white: number, black: number) => Uint8Array.from({ length: 300 }, (_, i) => (i < white * 3 ? 255 : i < (white + black) * 3 ? 3 : 128));
    expect(toneLine([toneShares(rgb(2, 30))])).toBeUndefined();
    expect(toneLine([toneShares(rgb(0, 0)), toneShares(rgb(14, 0))])).toContain('! 14% of the picture is blown out to white');
    expect(toneLine([toneShares(rgb(0, 55))])).toContain('! 55% of the picture is nearly black: raise');
    // a title card has no sky or sun to change
    expect(toneLine([toneShares(rgb(0, 100))], false)).toBe('! 100% of the picture is nearly black (fine if that is meant)');
  });

  it('reads the built-in skies from disk', async () => {
    const r = await createPictureRenderer(registry)(scene({}), { size: 128 });
    expect(r.warnings).toEqual([]);
  }, 60000);

  it('a raytraced picture past its time comes back with the samples it has', async () => {
    const render = createPictureRenderer(registry, { limitMs: 20000 });
    await render(scene({}), { size: 64 }); // the device
    // far too much for the time given, yet one sample (which cannot be cut short) is quick even on a busy build machine
    const r = await render(scene({ raytraced: true }), { size: 512, quality: 'good', times: [0, 1] });
    expect(r.png.length).toBeGreaterThan(1000);
    expect(r.warnings.join('\n')).toMatch(/stopped at \d+ of 64 samples|no time for|were drawn in time/);
  }, 60000);

  it('a best picture asked for again goes on with the samples it has', async () => {
    const render = createPictureRenderer(registry);
    // the device and the tracer's shaders: on a busy build machine they alone can take the 8 s below
    await render(scene({ raytraced: true }), { size: 64, quality: 'quick', limitMs: 60000 });
    const ask = { size: 96, quality: 'best' as const, byMs: 8000, limitMs: 60000 };
    const first = await render(scene({ raytraced: true }), ask);
    const second = await render(scene({ raytraced: true }), ask);
    expect(first.samples?.asked).toBe(256);
    expect(first.samples!.done).toBeGreaterThan(0);
    expect(second.samples!.done).toBeGreaterThan(Math.min(255, first.samples!.done));
  }, 180000);
});
