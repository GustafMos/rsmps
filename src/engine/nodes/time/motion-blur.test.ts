import { describe, expect, it, vi } from 'vitest';
import { defineNode } from '../../define';
import { scrollingTextureSource, stillSource } from '../../lib/video-art-testutil';
import { sourceChain } from '../../lib/util-testsource';
import { harness } from '../../testing';
import type { ImageValue } from '../../types';

const project = { loop: false, duration: 10, width: 64, height: 64 };
type H = Awaited<ReturnType<typeof harness>>;
const bytes = async (t: H, v: unknown) => new Uint8ClampedArray(await t.gpu.read(v as ImageValue, false));

/** Left half: a fixed texture. Right half: the same kind of texture scrolling right by `v` texels per (possibly fractional) frame. */
function halfMoving(id: string, v = 6) {
  return defineNode({
    id,
    title: id,
    category: 'input',
    description: 'test half moving',
    inputs: {},
    outputs: { image: { type: 'image' } },
    params: {},
    render(ctx) {
      return {
        image: ctx.gpu.pass({
          size: { width: 64, height: 64, unit: 1 },
          uniforms: { off: ctx.time.frame * v },
          wgsl: /* wgsl */ `
fn tex(x: f32, y: f32) -> f32 { return 0.5 + 0.2 * sin(x * 0.9 + 0.3) + 0.2 * sin(y * 0.5 + 1.0) + 0.08 * sin(y * 1.3 + x * 0.4); }
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let g = select(tex(px.x, px.y), tex(px.x - u.off, px.y), px.x >= 32.0);
  return vec4f(g, g, g, 1.0);
}`,
        }),
      };
    },
  });
}

/** Mean absolute difference between neighbouring pixels, horizontally and vertically, over a window. */
function roughness(px: Uint8ClampedArray, x0: number, x1: number): { h: number; v: number } {
  let h = 0;
  let v = 0;
  let n = 0;
  for (let y = 8; y < 56; y++)
    for (let x = x0; x < x1; x++) {
      const i = (y * 64 + x) * 4;
      h += Math.abs(px[i] - px[i + 4]);
      v += Math.abs(px[i] - px[i + 64 * 4]);
      n++;
    }
  return { h: h / n, v: v / n };
}

describe('motion-blur (measured motion)', () => {
  it('blurs the moving half along its motion only, keeps the still half identical, and a bigger shutter blurs more', async () => {
    const t = await harness([halfMoving('mb-half')]);
    const run = async (params: Record<string, unknown>) => {
      const { graph, node } = sourceChain(t, 'mb-half', 'motion-blur', { method: 'vectors', ...params }, project);
      return bytes(t, await t.evalGraph(graph, node, { seconds: 0.5 }));
    };
    const raw = sourceChain(t, 'mb-half', 'retime', {}, { ...project, loop: false });
    const orig = await bytes(t, await t.evalGraph(raw.graph, raw.node, { seconds: 0.5 }));
    const half = await run({ shutter: 180 });
    const full = await run({ shutter: 360 });
    // still half: unchanged well away from the seam (optical flow is a little uncertain next to a hard motion edge, so the right-hand 20 px of that half are left out)
    let still = 0;
    for (let y = 8; y < 56; y++) for (let x = 2; x < 9; x++) still = Math.max(still, Math.abs(half[(y * 64 + x) * 4] - orig[(y * 64 + x) * 4]));
    expect(still).toBeLessThanOrEqual(2);
    // moving half: smoother horizontally, vertical detail kept
    const o = roughness(orig, 40, 60);
    const a = roughness(half, 40, 60);
    const b = roughness(full, 40, 60);
    expect(a.h).toBeLessThan(o.h * 0.8);
    expect(b.h).toBeLessThan(a.h);
    expect(a.v).toBeGreaterThan(o.v * 0.7);
  });

  it('shutter 0 and a still picture return the input unchanged', async () => {
    const t = await harness([halfMoving('mb-half'), stillSource('mb-still')]);
    const off = sourceChain(t, 'mb-half', 'motion-blur', { shutter: 0 }, project);
    const rawOff = sourceChain(t, 'mb-half', 'retime', {}, { ...project, loop: false });
    const a = await bytes(t, await t.evalGraph(off.graph, off.node, { seconds: 0.5 }));
    const b = await bytes(t, await t.evalGraph(rawOff.graph, rawOff.node, { seconds: 0.5 }));
    expect(a).toEqual(b);
    const still = sourceChain(t, 'mb-still', 'motion-blur', {}, project);
    const rawStill = sourceChain(t, 'mb-still', 'retime', {}, project);
    const s1 = (await t.evalGraph(still.graph, still.node, { seconds: 0.5 })) as ImageValue;
    const s2 = (await t.evalGraph(rawStill.graph, rawStill.node, { seconds: 0.5 })) as ImageValue;
    expect(await bytes(t, s1)).toEqual(await bytes(t, s2));
  });

  it('automatic picks measured motion for input that only changes per whole frame', async () => {
    const t = await harness([scrollingTextureSource('mb-scroll', [6, 0])]); // driven by time.frame: quantised like footage
    const run = async (method: string) => {
      const { graph, node } = sourceChain(t, 'mb-scroll', 'motion-blur', { method, shutter: 360 }, project);
      return bytes(t, await t.evalGraph(graph, node, { seconds: 0.5 }));
    };
    const auto = await run('auto');
    expect(auto).toEqual(await run('vectors'));
    expect(auto).not.toEqual(await run('exact')); // exact would find nothing between the frames and leave it sharp
  });
});

describe('motion-blur (automatic: card waits)', () => {
  it('probes with one read per exact frame, and not at all on the next preview frames', async () => {
    const t = await harness([scrollingTextureSource('mb-scroll2', [6, 0])]);
    const { graph, node } = sourceChain(t, 'mb-scroll2', 'motion-blur', { method: 'auto', shutter: 360 }, project);
    const read = vi.spyOn(t.gpu, 'read');
    const frame = (n: number, quality: 'preview' | 'final') => t.evalGraph(graph, node, { seconds: n / 30, quality });
    await frame(10, 'preview'); // first frame: decides
    expect(read.mock.calls.filter((c) => (c[0] as ImageValue).width === 16).length).toBeLessThanOrEqual(1);
    read.mockClear();
    for (const n of [11, 12, 13, 14]) await frame(n, 'preview');
    expect(read).not.toHaveBeenCalled(); // decision kept: no probe, no wait for the card
    const kept = await bytes(t, await frame(15, 'preview'));
    read.mockClear();
    const exact = await bytes(t, await frame(15, 'final')); // an export always probes, and gives the same picture
    expect(exact).toEqual(kept);
    expect(read.mock.calls.filter((c) => (c[0] as ImageValue).width === 16).length).toBe(1); // one read for both sides
  });
});

describe('motion-blur (automatic: no wait on the re-probe in preview)', () => {
  it('a preview frame that is due for a new probe does not wait for the probe read, and takes its answer later; export still waits', async () => {
    const t = await harness([scrollingTextureSource('mb-scroll3', [6, 0])]);
    const { graph, node } = sourceChain(t, 'mb-scroll3', 'motion-blur', { method: 'auto', shutter: 360 }, project);
    const frame = (n: number, quality: 'preview' | 'final') => t.evalGraph(graph, node, { seconds: n / 30, quality });
    await frame(10, 'preview'); // first frame: nothing decided yet, so it waits and decides
    const real = t.gpu.read.bind(t.gpu);
    let release: (() => void) | null = null;
    const gate = new Promise<void>((r) => (release = r));
    const read = vi.spyOn(t.gpu, 'read').mockImplementation((async (img: ImageValue, ...rest: unknown[]) => {
      if (img.width === 16) await gate; // the probe's answer is held back
      return (real as (...a: unknown[]) => unknown)(img, ...rest);
    }) as never);
    // frame 30 is past the kept decision (12 frames): before this change the frame waited here, forever with the gate shut
    const done = await Promise.race([frame(30, 'preview').then(() => true), new Promise<boolean>((r) => setTimeout(() => r(false), 4000))]);
    expect(done).toBe(true);
    expect(read.mock.calls.filter((c) => (c[0] as ImageValue).width === 16).length).toBeGreaterThanOrEqual(1);
    release!();
    read.mockRestore();
    const kept = await bytes(t, await frame(35, 'preview'));
    const exact = await bytes(t, await frame(35, 'final'));
    expect(exact).toEqual(kept);
  }, 30_000);
});

/** An 8 px square moving 4 px per frame, positioned from the (fractional) time so it moves between frames. */
function smoothSquare(id: string) {
  return defineNode({
    id,
    title: id,
    category: 'input',
    description: 'test smooth square',
    inputs: {},
    outputs: { image: { type: 'image' } },
    params: {},
    render(ctx) {
      return {
        image: ctx.gpu.pass({
          size: { width: 64, height: 64, unit: 1 },
          uniforms: { x0: ctx.time.seconds * ctx.time.fps * 4 },
          wgsl: /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let q = px - vec2f(u.x0, 28.0);
  return select(vec4f(0.0), vec4f(1.0), q.x >= 0.0 && q.x < 8.0 && q.y >= 0.0 && q.y < 8.0);
}`,
        }),
      };
    },
  });
}

describe('motion-blur (in-between moments)', () => {
  // Needs the engine to accept `pull(..., { fractional: true })`; see the node's comment.
  it('smears a moving square along its path (pixels ahead and behind become partial), not vertically', async () => {
    const t = await harness([smoothSquare('mb-sq')]);
    const run = async (shutter: number) => {
      const { graph, node } = sourceChain(t, 'mb-sq', 'motion-blur', { method: 'exact', shutter, samples: 8 }, project);
      return t.pixels((await t.evalGraph(graph, node, { seconds: 0.5 })) as ImageValue);
    };
    const at = await run(360);
    // frame 5: square at x 20..27, y 28..35; full-frame shutter covers x 18..29 in total
    const mid = at.at(24, 32)[3];
    const lead = at.at(28, 32)[3];
    const trail = at.at(19, 32)[3];
    expect(mid).toBeGreaterThan(200);
    expect(lead).toBeGreaterThan(10);
    expect(lead).toBeLessThan(245);
    expect(trail).toBeGreaterThan(10);
    expect(at.at(24, 27)[3]).toBe(0); // no vertical smear
    expect(at.at(2, 2)[3]).toBe(0); // static background
    // automatic picks the in-between moments for smooth animation
    const { graph, node } = sourceChain(t, 'mb-sq', 'motion-blur', { method: 'auto', shutter: 360, samples: 8 }, project);
    const auto = await t.pixels((await t.evalGraph(graph, node, { seconds: 0.5 })) as ImageValue);
    expect(auto.at(28, 32)[3]).toBe(at.at(28, 32)[3]);
    const small = await run(90);
    expect(small.at(29, 32)[3]).toBeLessThanOrEqual(at.at(29, 32)[3]);
  });
});
