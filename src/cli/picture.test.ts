import { describe, expect, it } from 'vitest';
import type { GraphDoc } from '../engine/types';
import { createRegistry } from './nodes';
import { createPictureRenderer } from './picture';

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

  it('reads the built-in skies from disk', async () => {
    const r = await createPictureRenderer(registry)(scene({}), { size: 128 });
    expect(r.warnings).toEqual([]);
  }, 60000);

  it('a raytraced picture past its time comes back with the samples it has', async () => {
    const render = createPictureRenderer(registry, { limitMs: 20000 });
    await render(scene({}), { size: 64 }); // the device
    const r = await render(scene({ raytraced: true }), { size: 1024, quality: 'good', times: [0, 1] });
    expect(r.png.length).toBeGreaterThan(1000);
    expect(r.warnings.join('\n')).toMatch(/stopped at \d+ of 64 samples|no time for|were drawn in time/);
  }, 60000);
});
