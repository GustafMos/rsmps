import { describe, expect, it } from 'vitest';
import { addNode, connect, createGraph } from '../graph';
import { harness } from '../testing';

const pic = (t: Awaited<ReturnType<typeof harness>>) =>
  t.fromFn(16, 16, (x, y) => [x * 16, 255 - y * 16, (x * 7 + y * 11) % 256, x < 8 ? 255 : 160]);

async function roundTrip(mode: 'rgb' | 'ycc') {
  const t = await harness();
  const src = pic(t);
  let g = createGraph('rt');
  const s = addNode(g, t.registry, t.source(src), { x: 0, y: 0 });
  const sp = addNode(s.graph, t.registry, 'split-channels', { x: 0, y: 0 }, { mode });
  const jn = addNode(sp.graph, t.registry, 'join-channels', { x: 0, y: 0 }, { mode });
  g = connect(jn.graph, t.registry, { node: s.node.id, port: 'out' }, { node: sp.node.id, port: 'image' });
  for (const ch of ['red', 'green', 'blue', 'alpha']) g = connect(g, t.registry, { node: sp.node.id, port: ch }, { node: jn.node.id, port: ch });
  const out = await t.pixels((await t.evalGraph(g, jn.node.id)) as never);
  const was = await t.pixels(src);
  return { out, was, t, g, sp, jn };
}

describe('Split Channels and Join Channels', () => {
  for (const mode of ['rgb', 'ycc'] as const) {
    it(`a round trip gives the picture back (${mode})`, async () => {
      const { out, was } = await roundTrip(mode);
      let worst = 0;
      for (let i = 0; i < out.data.length; i++) worst = Math.max(worst, Math.abs(out.data[i] - was.data[i]));
      expect(worst, `largest difference ${worst}`).toBeLessThanOrEqual(mode === 'rgb' ? 2 : 4);
    });
  }

  it('Split gives gray pictures: red, and brightness / blue difference in the other mode', async () => {
    const t = await harness();
    const src = t.solid(4, 4, [200, 100, 50, 255]);
    const rgb = await t.run('split-channels', {}, { image: src });
    expect((await t.pixels(rgb.red as never)).at(1, 1).slice(0, 3)).toEqual([200, 200, 200]);
    expect((await t.pixels(rgb.green as never)).at(1, 1)[0]).toBe(100);
    expect((await t.pixels(rgb.alpha as never)).at(1, 1)).toEqual([255, 255, 255, 255]);
    const ycc = await t.run('split-channels', { mode: 'ycc' }, { image: src });
    const y = (await t.pixels(ycc.red as never)).at(1, 1)[0];
    expect(Math.abs(y - (0.2126 * 200 + 0.7152 * 100 + 0.0722 * 50))).toBeLessThanOrEqual(2);
    expect((await t.pixels(ycc.green as never)).at(1, 1)[0]).toBeLessThan(128); // less blue than brightness
    expect((await t.pixels(ycc.blue as never)).at(1, 1)[0]).toBeGreaterThan(128); // more red than brightness
  });

  it('Join: an empty channel comes from Base, and with no Base it is 0 (alpha 1)', async () => {
    const t = await harness();
    const gray = t.solid(4, 4, [90, 90, 90, 255]);
    const base = t.solid(4, 4, [10, 20, 30, 255]);
    const withBase = await t.pixels((await t.run('join-channels', {}, { red: gray, base })).image as never);
    expect(withBase.at(1, 1)).toEqual([90, 20, 30, 255]);
    const noBase = await t.pixels((await t.run('join-channels', {}, { green: gray })).image as never);
    expect(noBase.at(1, 1)).toEqual([0, 90, 0, 255]);
  });

  it('Join with nothing wired says what is missing and gives no picture', async () => {
    const t = await harness();
    const def = t.registry.get('join-channels')!;
    expect(def.summary!({ mode: 'rgb' } as never, new Set())).toBe('Wire at least one channel or a Base picture');
    expect((await t.run('join-channels', {}, {})).image ?? null).toBeNull();
  });

  it('the sockets are named for the mode', () => {
    return harness().then((t) => {
      const sp = t.registry.get('split-channels')!;
      expect(sp.portLabel!('out', 'red', { mode: 'ycc' })).toBe('Brightness');
      expect(sp.portLabel!('out', 'red', { mode: 'rgb' })).toBe('Red');
      expect(t.registry.get('join-channels')!.portLabel!('in', 'blue', { mode: 'ycc' })).toBe('Red difference');
    });
  });
});
