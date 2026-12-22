import { describe, expect, it } from 'vitest';
import { addNode, connect, createGraph } from '../../graph';
import { movingSquareSource } from '../../lib/video-art-testutil';
import { harness } from '../../testing';
import type { GraphDoc, ImageValue } from '../../types';

type H = Awaited<ReturnType<typeof harness>>;
const P = { width: 48, height: 64 };

/** [paint source →] fluid-2d graph, 10 fps. */
function build(t: H, params: Record<string, unknown>, project: Partial<GraphDoc['project']> = {}, paintSource?: string): { graph: GraphDoc; node: string } {
  let g = createGraph('fluid-test');
  g.project = { ...g.project, fps: 10, duration: 3.6, loop: true, ...P, ...project };
  const n = addNode(g, t.registry, 'fluid-2d', { x: 0, y: 0 }, { quality: 'phone', ...params });
  g = n.graph;
  if (paintSource) {
    const s = addNode(g, t.registry, paintSource);
    g = connect(s.graph, t.registry, { node: s.node.id, port: 'image' }, { node: n.node.id, port: 'paint' });
  }
  return { graph: g, node: n.node.id };
}
const bytes = async (t: H, v: unknown) => new Uint8ClampedArray(await t.gpu.read(v as ImageValue, false));

describe('fluid-2d', () => {
  it('offers Color only when the fluid uses it (or a wire drives it)', async () => {
    const t = await harness();
    const color = t.registry.get('fluid-2d')!.params.color as { visibleIf: (p: Record<string, unknown>) => boolean };
    expect(color.visibleIf({ look: 'smoke', dyeRamp: 'off' })).toBe(true);
    expect(color.visibleIf({ look: 'smoke', dyeRamp: 'green' })).toBe(false);
    expect(color.visibleIf({ look: 'fire', dyeRamp: 'off' })).toBe(false);
    expect(color.visibleIf({ look: 'custom', flame: true })).toBe(false);
    expect(color.visibleIf({ look: 'fire', __wired: ['color'] })).toBe(true);
  });

  it('shows smoke at the bottom middle with nothing wired, and nothing far above it', async () => {
    const t = await harness();
    const { graph, node } = build(t, { seamless: false }, { loop: false, duration: 6 });
    const px = await t.pixels((await t.evalGraph(graph, node, { seconds: 2 })) as ImageValue);
    let bottom = 0;
    for (let y = 44; y < 64; y++) for (let x = 18; x < 30; x++) bottom += px.at(x, y)[3];
    expect(bottom / (20 * 12)).toBeGreaterThan(40);
    expect(px.at(2, 2)[3]).toBeLessThan(3);
    expect(px.at(45, 30)[3]).toBeLessThan(3);
    // white, soft smoke
    const c = px.at(24, 60);
    expect(c[0]).toBeGreaterThan(150);
    expect(Math.abs(c[0] - c[2])).toBeLessThan(25);
  });

  it('seamless on: the first frame is already full (warm-up), off: it starts empty', async () => {
    const t = await harness();
    const on = build(t, { seamless: true });
    const off = build(t, { seamless: false });
    const a = await t.pixels((await t.evalGraph(on.graph, on.node, { seconds: 0 })) as ImageValue);
    const b = await t.pixels((await t.evalGraph(off.graph, off.node, { seconds: 0 })) as ImageValue);
    let sa = 0;
    let sb = 0;
    for (let i = 3; i < a.data.length; i += 4) {
      sa += a.data[i];
      sb += b.data[i];
    }
    expect(sb).toBe(0);
    expect(sa).toBeGreaterThan(20000);
  });

  async function sameWhenPlayedAndCold(params: Record<string, unknown>, paintSource: string | undefined, frames: number[], upTo: number) {
    const play = await harness(paintSource ? [movingSquareSource(paintSource)] : []);
    const a = build(play, params, {}, paintSource);
    const played: Uint8ClampedArray[] = [];
    for (let f = 0; f <= upTo; f++) played.push(await bytes(play, await play.evalGraph(a.graph, a.node, { seconds: f / 10 })));
    for (const f of frames) {
      const cold = await harness(paintSource ? [movingSquareSource(paintSource)] : []);
      const b = build(cold, params, {}, paintSource);
      const px = await bytes(cold, await cold.evalGraph(b.graph, b.node, { seconds: f / 10 }));
      expect(Buffer.from(px).equals(Buffer.from(played[f])), `frame ${f}`).toBe(true);
    }
    // it does move
    expect(Buffer.from(played[2]).equals(Buffer.from(played[upTo - 1]))).toBe(false);
  }

  it('playing forward from the cache gives the very same pixels as rebuilding the frame from scratch (incl. the wrap and the crossfade)', async () => {
    // 36 frames: warm-up 30, so window B starts at frame 6 and the crossfade covers the last 14
    await sameWhenPlayedAndCold({}, undefined, [1, 5, 8, 21, 22, 35], 38);
  }, 240000);

  it('the same with a moving picture in Paint with', async () => {
    await sameWhenPlayedAndCold({ look: 'paint' }, 'fluid-sq', [3, 20, 34], 37);
  }, 240000);

  it('playing forward costs one simulation step per frame (two in the crossfade window), a jump rebuilds', async () => {
    const t = await harness();
    const { graph, node } = build(t, {});
    const gpu = t.gpu as unknown as { pass: (o: { label?: string }) => unknown };
    const orig = gpu.pass.bind(t.gpu);
    let steps = 0;
    gpu.pass = (o) => {
      if (o.label === 'fluid-advect-v') steps++;
      return orig(o as never);
    };
    const count = async (f: number) => {
      steps = 0;
      await t.evalGraph(graph, node, { seconds: f / 10 });
      return steps;
    };
    expect(await count(0)).toBe(30); // cold: the warm-up
    expect(await count(1)).toBe(1);
    expect(await count(2)).toBe(1);
    for (let f = 3; f < 6; f++) await count(f);
    expect(await count(6)).toBe(1); // B is still empty at its first frame
    expect(await count(7)).toBe(2); // A and B
    for (let f = 8; f < 35; f++) await count(f);
    expect(await count(35)).toBe(2);
    expect(await count(0)).toBe(1); // wrap: A continues from B
    expect(await count(20)).toBeGreaterThan(30); // a jump rebuilds
    gpu.pass = orig;
  }, 120000);

  it('a skipped frame catches up from the newest kept frame with the same pixels, not by replaying the warm-up', async () => {
    for (const [upTo, jump] of [[10, 13], [19, 22]] as const) {
      const t = await harness();
      const { graph, node } = build(t, {});
      for (let f = 0; f <= upTo; f++) await t.evalGraph(graph, node, { seconds: f / 10 });
      const gpu = t.gpu as unknown as { pass: (o: { label?: string }) => unknown };
      const orig = gpu.pass.bind(t.gpu);
      let steps = 0;
      gpu.pass = (o) => {
        if (o.label === 'fluid-advect-v') steps++;
        return orig(o as never);
      };
      const got = await bytes(t, await t.evalGraph(graph, node, { seconds: jump / 10 }));
      gpu.pass = orig;
      expect(steps, `jump to ${jump}`).toBeLessThanOrEqual(2 * (jump - upTo));
      const cold = await harness();
      const b = build(cold, {});
      const want = await bytes(cold, await cold.evalGraph(b.graph, b.node, { seconds: jump / 10 }));
      expect(Buffer.from(got).equals(Buffer.from(want)), `frame ${jump}`).toBe(true);
    }
  }, 240000);

  it('is phone-friendly by default and warns when set higher', async () => {
    const t = await harness();
    const def = t.registry.get('fluid-2d')!;
    expect((def.params as Record<string, { default: unknown }>).quality.default).toBe('phone');
    expect(def.heavy!.liveWarning!({ quality: 'phone' } as never, { cached: false })).toBeNull();
    expect(def.heavy!.liveWarning!({ quality: 'normal' } as never, { cached: false })).toMatch(/Phone-friendly/);
    expect(def.heavy!.liveWarning!({ quality: 'high' } as never, { cached: false })).toMatch(/Phone-friendly/);
  });

  it('the first frame continues the last one: the loop seam is no bigger than the other steps', async () => {
    const t = await harness();
    const { graph, node } = build(t, {});
    const frames: Uint8ClampedArray[] = [];
    for (let f = 0; f < 36; f++) frames.push(await bytes(t, await t.evalGraph(graph, node, { seconds: f / 10 })));
    const d = (a: Uint8ClampedArray, b: Uint8ClampedArray) => {
      let s = 0;
      for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]);
      return s / a.length;
    };
    const steps = frames.slice(0, -1).map((f, i) => d(f, frames[i + 1]));
    const wrap = d(frames[35], frames[0]);
    expect(wrap).toBeLessThan(Math.max(...steps) * 1.25 + 0.05);
  }, 240000);

  it('a picture wired into Paint with colors the fluid where the picture is', async () => {
    const t = await harness();
    const pic = t.fromFn(48, 64, (x, y) => (x >= 6 && x < 16 && y >= 40 && y < 56 ? [255, 0, 0, 255] : [0, 0, 0, 0]));
    const r = await t.run('fluid-2d', { quality: 'phone', seamless: false, look: 'smoke' }, { paint: pic, size: t.solid(48, 64, [0, 0, 0, 0]) }, { seconds: 1, project: { fps: 10, duration: 6, loop: false } });
    const px = await t.pixels(r.image as ImageValue);
    const c = px.at(10, 48);
    expect(c[3]).toBeGreaterThan(60);
    expect(c[0]).toBeGreaterThan(c[2] * 2 + 40);
    expect(px.at(40, 48)[3]).toBeLessThan(4); // nothing comes from the empty side
  });

  it('Fire is hot colored: red and orange, not blue', async () => {
    const t = await harness();
    const { graph, node } = build(t, { look: 'fire', seamless: false }, { loop: false, duration: 6 });
    const px = await t.pixels((await t.evalGraph(graph, node, { seconds: 1.5 })) as ImageValue);
    let r = 0;
    let b = 0;
    let n = 0;
    for (let y = 40; y < 64; y++)
      for (let x = 16; x < 32; x++) {
        const p = px.at(x, y);
        if (p[3] > 100) {
          r += p[0];
          b += p[2];
          n++;
        }
      }
    expect(n).toBeGreaterThan(10);
    expect(r / n).toBeGreaterThan(200);
    expect(b / n).toBeLessThan(r / n - 80);
  });

  it('Color ramp dyes a smoke fluid in the picked colors and keeps it swirling smoke (same shape, only the color changes)', async () => {
    const t = await harness();
    const run = async (extra: Record<string, unknown>) => {
      const { graph, node } = build(t, { look: 'smoke', seamless: false, ...extra }, { loop: false, duration: 6 });
      return t.pixels((await t.evalGraph(graph, node, { seconds: 1.5 })) as ImageValue);
    };
    const plain = await run({});
    const ramp = await run({ dyeRamp: 'custom', flameInner: [0.6, 1, 0.5, 1], flameOuter: [0.05, 0.55, 0.6, 1] });
    let r = 0;
    let g = 0;
    let n = 0;
    let da = 0;
    for (let y = 0; y < 64; y++)
      for (let x = 0; x < 48; x++) {
        const a = plain.at(x, y);
        const b = ramp.at(x, y);
        da = Math.max(da, Math.abs(a[3] - b[3]));
        if (b[3] > 60) {
          r += b[0] / b[3];
          g += b[1] / b[3];
          n++;
        }
      }
    expect(n).toBeGreaterThan(10);
    expect(g / n).toBeGreaterThan((r / n) * 1.5); // green and teal, not orange
    expect(da).toBeLessThan(4); // the dye's opacity is the one smoke has: not a flame mask
  });

  it('Walls: fluid flows around a white shape instead of through it', async () => {
    const t = await harness();
    const wall = t.maskFn(48, 64, (x, y) => (y >= 30 && y < 34 && x >= 8 && x < 40 ? 1 : 0));
    const free = await t.run('fluid-2d', { quality: 'phone', seamless: false }, { size: t.solid(48, 64, [0, 0, 0, 0]) }, { seconds: 6, project: { fps: 10, duration: 8, loop: false } });
    const blocked = await t.run('fluid-2d', { quality: 'phone', seamless: false, walls: true }, { obstacles: wall, size: t.solid(48, 64, [0, 0, 0, 0]) }, { seconds: 6, project: { fps: 10, duration: 8, loop: false } });
    const above = async (v: unknown) => {
      const px = await t.pixels(v as ImageValue);
      let s = 0;
      for (let y = 4; y < 26; y++) for (let x = 12; x < 36; x++) s += px.at(x, y)[3];
      return s;
    };
    expect(await above(free.image)).toBeGreaterThan(300);
    expect(await above(blocked.image)).toBeLessThan((await above(free.image)) * 0.5);
  }, 120000);
});
