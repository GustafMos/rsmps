/**
 * AI Mask node contract, on the real GPU with a RAM library and a FAKE segmentation service (no model, no ort): the sentences when the
 * runtime or the model is missing, the live cutout of a still from the taps (and only the decoder per tap), keep / remove, the viewer's
 * picture-with-mask output, tracking through a clip (hints from the previous frame, lost subject, staleness) and the stored result.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { defineNode } from '../engine/define';
import { addNode, connect, createGraph, setParam } from '../engine/graph';
import { withProcessResult } from '../engine/process';
import { AI_MASK_MESSAGES, setAiMaskService, type AiMaskService, type PromptPoint } from '../engine/lib/ai-mask-bridge';
import { workSize } from '../engine/lib/ai-mask-math';
import aiMask from '../engine/nodes/mask/ai-mask.node';
import { harness } from '../engine/testing';
import type { GraphDoc, Host, ImageValue, ProcessLive } from '../engine/types';
import { EvalGate } from './gate';
import { MemoryProcessLibrary, ProcessRuntime } from './processes';

const FPS = 12;
const FRAMES = 12;
const W = 32;
const H = 16;

interface Fake {
  ready: boolean;
  calls: { points: PromptPoint[]; width: number; height: number }[];
}

/**
 * The "model": the bright square of the test picture is the only thing it can segment. A keep point on it gives the square, a remove
 * point on it takes it away again, a keep point anywhere else gives nothing.
 */
function fakeService(f: Fake): AiMaskService {
  return {
    modelReady: async () => f.ready,
    open: async () => ({
      provider: 'fake',
      async segment(rgba, width, height, points) {
        f.calls.push({ points: points.map((p) => ({ ...p })), width, height });
        const ws = workSize(width, height);
        const mask = new Uint8Array(ws.w * ws.h);
        const bright = (x: number, y: number) => rgba[(Math.min(height - 1, Math.floor(y * height)) * width + Math.min(width - 1, Math.floor(x * width))) * 4] > 128;
        const onSquare = (p: PromptPoint) => bright(p.x, p.y);
        const wanted = points.some((p) => p.keep && onSquare(p)) && !points.some((p) => !p.keep && onSquare(p));
        if (wanted) for (let y = 0; y < ws.h; y++) for (let x = 0; x < ws.w; x++) if (bright((x + 0.5) / ws.w, (y + 0.5) / ws.h)) mask[y * ws.w + x] = 255;
        return { mask, width: ws.w, height: ws.h, score: wanted ? 0.9 : 0 };
      },
    }),
  };
}

async function setup(opts: { until?: number } = {}) {
  const src = defineNode({
    id: 'mm-src',
    title: 'src',
    category: 'generate',
    description: 'a bright square that moves right by 2 pixels a frame (animated) or sits still',
    inputs: {},
    outputs: { image: { type: 'image' } },
    params: { animated: { type: 'bool', default: true }, until: { type: 'number', default: opts.until ?? 1000 } },
    render(ctx) {
      const f = ctx.params.animated ? ctx.time.frame % FRAMES : 4;
      const x0 = f * 2;
      const gone = f >= ctx.params.until;
      return { image: ctx.gpu.pass({ size: { width: W, height: H, unit: 1 }, uniforms: { x0, gone }, wgsl: 'fn fx(uv: vec2f, px: vec2f) -> vec4f { let on = px.x >= u.x0 && px.x < u.x0 + 8.0 && px.y >= 4.0 && px.y < 12.0 && u.gone < 0.5; return select(vec4f(0.1, 0.1, 0.1, 1.0), vec4f(1.0), on); }' }) };
    },
  });
  const lib = new MemoryProcessLibrary();
  const host: Host = { assetInfo: (id) => lib.assetInfo(id), assetFrame: (id, s) => lib.assetFrame(id, s), assetBytes: (id) => lib.assetBytes(id), processLive: (n): ProcessLive | null => rt.live(n) };
  const t = await harness([src, aiMask], host);
  lib.gpu = t.gpu;
  lib.onChange = () => t.engine.clear();
  const rt: ProcessRuntime = new ProcessRuntime({ engine: t.engine, gpu: t.gpu, registry: t.registry, gate: new EvalGate(t.engine), library: lib, host, encode: async (img) => new Blob([(await t.gpu.readRaw(img)) as BlobPart]) });
  let g: GraphDoc = createGraph('mm');
  g = { ...g, project: { ...g.project, width: W, height: H, fps: FPS, duration: 1, loop: false } };
  const a = addNode(g, t.registry, 'mm-src');
  const m = addNode(a.graph, t.registry, 'ai-mask');
  g = connect(m.graph, t.registry, { node: a.node.id, port: 'image' }, { node: m.node.id, port: 'image' });
  g = setParam(setParam(g, m.node.id, 'edgeSnap', 0), m.node.id, 'softness', 0);
  const ids = { src: a.node.id, mm: m.node.id };
  const evalAt = (graph: GraphDoc, frame: number, port?: string) => t.engine.evaluate({ graph, node: ids.mm, port, seconds: frame / FPS });
  /** The mask value (0..255) at a picture position. */
  const maskAt = async (graph: GraphDoc, frame: number, x: number, y: number) => {
    const r = await evalAt(graph, frame, 'mask');
    expect(r.errors.size, [...r.errors.values()].join('; ')).toBe(0);
    return (await t.pixels(r.value as ImageValue)).at(x, y)[0];
  };
  const process = async (graph: GraphDoc) => withProcessResult(graph, t.registry, ids.mm, await rt.run(graph, ids.mm));
  return { t, rt, g, ids, evalAt, maskAt, process };
}

const tapOn = (x: number, y: number, keep = true, frame?: number) => ({ x: x / W, y: y / H, keep, ...(frame === undefined ? {} : { frame }) });

afterEach(() => setAiMaskService(null));

describe('AI Mask first use', () => {
  it('says plainly when there is no runtime or no model, never falling back to another method', async () => {
    const { evalAt, g, ids } = await setup();
    setAiMaskService(null);
    let r = await evalAt(g, 0);
    expect([...r.errors.values()].join(' ')).toContain(AI_MASK_MESSAGES.noRuntime);
    setAiMaskService(fakeService({ ready: false, calls: [] }));
    r = await evalAt(setParam(g, ids.mm, 'points', [tapOn(4, 8)]), 0);
    expect([...r.errors.values()].join(' ')).toContain('Needs the AI Mask model (21 MB, downloaded once)');
  });

  it('with the model and no taps the mask is empty and the picture shows through in the viewer output', async () => {
    const fake: Fake = { ready: true, calls: [] };
    setAiMaskService(fakeService(fake));
    const { maskAt, evalAt, g, t } = await setup();
    expect(await maskAt(g, 4, 10, 8)).toBe(0);
    expect(fake.calls).toHaveLength(0); // nothing to segment: the model is not asked
    const v = await evalAt(g, 4, 'preview');
    expect(v.errors.size).toBe(0);
    const px = await t.pixels(v.value as ImageValue);
    expect(px.at(10, 8)[0]).toBeGreaterThan(240); // the bright square, untinted
  });

  it('the summary says what is missing or what it holds', () => {
    expect(aiMask.summary!({ points: [] } as never, new Set())).toBe('Wire a picture or clip into Picture');
    expect(aiMask.summary!({ points: [] } as never, new Set(['image']))).toBe('Tap the thing you want to cut out');
    expect(aiMask.summary!({ points: [tapOn(1, 1), tapOn(2, 2), tapOn(3, 3, false)] } as never, new Set(['image']))).toBe('2 keep, 1 remove');
  });
});

describe('AI Mask on a still picture is live', () => {
  it('a keep tap cuts out the thing, a remove tap on it takes it away, a tap elsewhere cuts out nothing', async () => {
    const fake: Fake = { ready: true, calls: [] };
    setAiMaskService(fakeService(fake));
    const { maskAt, g, ids } = await setup();
    const still = setParam(g, ids.src, 'animated', false); // the square sits at x 8..15
    const on = setParam(still, ids.mm, 'points', [tapOn(10, 8)]);
    expect(await maskAt(on, 0, 10, 8)).toBe(255);
    expect(await maskAt(on, 0, 25, 8)).toBe(0);
    expect(fake.calls.at(-1)!.points).toEqual([{ x: 10 / W, y: 8 / H, keep: true }]);
    expect(await maskAt(setParam(still, ids.mm, 'points', [tapOn(10, 8), tapOn(12, 9, false)]), 0, 10, 8)).toBe(0);
    expect(await maskAt(setParam(still, ids.mm, 'points', [tapOn(25, 8)]), 0, 10, 8)).toBe(0);
  });

  it('Invert flips it, and display settings do not ask the model again for another picture', async () => {
    const fake: Fake = { ready: true, calls: [] };
    setAiMaskService(fakeService(fake));
    const { maskAt, g, ids } = await setup();
    const on = setParam(setParam(g, ids.src, 'animated', false), ids.mm, 'points', [tapOn(10, 8)]);
    expect(await maskAt(setParam(on, ids.mm, 'invert', true), 0, 10, 8)).toBe(0);
    expect(await maskAt(setParam(on, ids.mm, 'invert', true), 0, 25, 8)).toBe(255);
  });

  it('the picture-with-mask output tints the chosen thing and leaves the rest alone', async () => {
    setAiMaskService(fakeService({ ready: true, calls: [] }));
    const { evalAt, g, ids, t } = await setup();
    const on = setParam(setParam(g, ids.src, 'animated', false), ids.mm, 'points', [tapOn(10, 8)]);
    const v = await evalAt(on, 0, 'preview');
    expect(v.errors.size).toBe(0);
    const px = await t.pixels(v.value as ImageValue);
    const inside = px.at(12, 8);
    const outside = px.at(25, 8);
    expect(inside[2]).toBeGreaterThan(inside[0]); // bluish
    expect(Math.abs(outside[0] - 26)).toBeLessThan(3); // the dark grey background (0.1)
  });
});

describe('AI Mask tracking through a clip', () => {
  it('until tracked the live cutout of the current frame is shown with all taps; the button tracks forwards from the tapped frame', async () => {
    const fake: Fake = { ready: true, calls: [] };
    setAiMaskService(fakeService(fake));
    const { rt, maskAt, g, ids, process } = await setup();
    const tapped = setParam(g, ids.mm, 'points', [tapOn(2, 8, true, 0), tapOn(1, 1, false, 0)]); // on the square at frame 0 (x 0..7)
    expect(rt.status(tapped, ids.mm)?.state).toBe('none');
    // stand-in at frame 6: all taps, whatever their frame: the square is at 12..19 now, the tap at x = 2 is not on it, so nothing yet
    expect(await maskAt(tapped, 6, 14, 8)).toBe(0);
    fake.calls.length = 0;
    const done = await process(tapped);
    expect(rt.status(done, ids.mm)?.state).toBe('done');
    const meta = rt.status(done, ids.mm)?.result?.meta as Record<string, unknown>;
    expect(meta).toMatchObject({ frames: FRAMES, tracked: FRAMES, still: false, provider: 'fake', lost: [] });
    // the square moves 2 px a frame: the stored cutout follows it
    for (const f of [0, 3, 6, 11]) {
      expect(await maskAt(done, f, f * 2 + 3, 8)).toBe(255);
      expect(await maskAt(done, f, f * 2 + 12, 8)).toBe(0);
    }
    // the first call used the user's taps of frame 0, the next ones hints taken from the previous cutout
    expect(fake.calls[0].points).toHaveLength(2);
    expect(fake.calls[1].points.filter((p) => p.keep).length).toBeGreaterThanOrEqual(2); // well-inside points of the previous cutout, and the user's keep tap while it is still near
    expect(fake.calls[1].points).toContainEqual({ x: 1 / W, y: 1 / H, keep: false }); // the user's remove tap, outside the cutout
    // serving the stored result never asks the model again
    const n = fake.calls.length;
    await maskAt(done, 5, 13, 8);
    expect(fake.calls).toHaveLength(n);
  });

  it('walks backwards from a later frame too', async () => {
    setAiMaskService(fakeService({ ready: true, calls: [] }));
    const { rt, maskAt, g, ids, process } = await setup();
    const done = await process(setParam(g, ids.mm, 'points', [tapOn(14, 8, true, 6)])); // the square is at 12..19 on frame 6
    expect(rt.status(done, ids.mm)?.result?.meta).toMatchObject({ tracked: FRAMES, seeds: [6] });
    expect(await maskAt(done, 0, 3, 8)).toBe(255);
    expect(await maskAt(done, 11, 25, 8)).toBe(255);
  });

  it('leaves the frames empty once the subject is gone and says so', async () => {
    setAiMaskService(fakeService({ ready: true, calls: [] }));
    const { rt, maskAt, g, ids, process } = await setup({ until: 6 });
    const done = await process(setParam(g, ids.mm, 'points', [tapOn(2, 8, true, 0)]));
    const meta = rt.status(done, ids.mm)?.result?.meta as Record<string, unknown>;
    expect(meta.tracked).toBe(6);
    expect(meta.lost).toEqual([[6, 11]]);
    expect(String(meta.note)).toContain('frames 7 to 12');
    expect(await maskAt(done, 5, 13, 8)).toBe(255);
    expect(await maskAt(done, 8, 18, 8)).toBe(0);
  });

  it('is stale after the points or the picture change, not after display settings', async () => {
    setAiMaskService(fakeService({ ready: true, calls: [] }));
    const { rt, g, ids, process } = await setup();
    const done = await process(setParam(g, ids.mm, 'points', [tapOn(2, 8, true, 0)]));
    expect(rt.status(setParam(done, ids.mm, 'invert', true), ids.mm)?.state).toBe('done');
    expect(rt.status(setParam(done, ids.mm, 'softness', 3), ids.mm)?.state).toBe('done');
    expect(rt.status(setParam(done, ids.mm, 'tapMode', 'remove'), ids.mm)?.state).toBe('done');
    expect(rt.status(setParam(done, ids.mm, 'points', [tapOn(2, 8, true, 0), tapOn(3, 8, true, 4)]), ids.mm)?.state).toBe('stale');
    expect(rt.status(setParam(done, ids.src, 'until', 3), ids.mm)?.state).toBe('stale');
  });

  it('refuses with a sentence when there is nothing to follow, no runtime or no model; a still needs one frame', async () => {
    const { rt, g, ids, process } = await setup();
    setAiMaskService(fakeService({ ready: true, calls: [] }));
    await expect(rt.run(g, ids.mm)).rejects.toThrow(/Tap the thing you want to follow first/);
    setAiMaskService(null);
    await expect(rt.run(setParam(g, ids.mm, 'points', [tapOn(2, 8)]), ids.mm)).rejects.toThrow(AI_MASK_MESSAGES.noRuntime);
    setAiMaskService(fakeService({ ready: false, calls: [] }));
    await expect(rt.run(setParam(g, ids.mm, 'points', [tapOn(2, 8)]), ids.mm)).rejects.toThrow(AI_MASK_MESSAGES.needsModel);
    const fake: Fake = { ready: true, calls: [] };
    setAiMaskService(fakeService(fake));
    const still = setParam(setParam(g, ids.src, 'animated', false), ids.mm, 'points', [tapOn(10, 8)]);
    const done = await process(still);
    expect(rt.status(done, ids.mm)?.result?.meta).toMatchObject({ still: true, tracked: 1 });
  });
});
