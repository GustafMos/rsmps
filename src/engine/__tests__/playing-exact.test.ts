/**
 * Playing history, 'exact' mode (the default): a look back while playing shows the picture of exactly that frame, even when playback skipped
 * it. A frame that was never drawn is drawn once and kept; kept pictures are only served for the graph they were drawn from.
 */
import { describe, expect, it } from 'vitest';
import { defineNode } from '../define';
import { harness } from '../testing';
import { DEFAULT_PROJECT, type Edge, type GraphDoc, type ImageValue, type NodeInstance } from '../types';

const W = 8;
const H = 8;
const drawn: number[] = []; // frames the source drew

const anim = defineNode({
  id: 'px-anim',
  title: 'animated',
  category: 'generate',
  description: 'the project frame number (plus an offset) as a flat level',
  inputs: {},
  outputs: { image: { type: 'image' } },
  params: { add: { type: 'number', default: 0, label: 'Add' } },
  render: (ctx) => (drawn.push(ctx.time.frame), { image: ctx.gpu.pass({ label: 'px-anim', size: ctx.canvas, uniforms: { c: [(ctx.time.frame + ctx.params.add) / 255, 0, 0, 1] }, wgsl: `fn fx(uv: vec2f, px: vec2f) -> vec4f { return u.c; }` }) }),
});

const node = (id: string, type: string, params: Record<string, unknown> = {}): NodeInstance => ({ id, type, x: 0, y: 0, params });
const edge = (from: string, to: string): Edge => ({ id: `${from}-${to}`, from: { node: from, port: 'image' }, to: { node: to, port: 'image' } });
const graph = (add = 0): GraphDoc => ({
  schema: 'rsmps/graph',
  version: 2,
  name: 'playing exact',
  project: { ...DEFAULT_PROJECT, width: W, height: H, fps: 10, duration: 100, loop: false },
  nodes: [node('src', 'px-anim', { add }), node('fx', 'blur', { radius: 1 }), node('e', 'echo', { count: 4, spacing: 0.2, decay: 0.8 })],
  edges: [edge('src', 'fx'), edge('fx', 'e')],
});

async function setup() {
  const t = await harness([anim]);
  const shot = async (frame: number, playing: boolean, g: GraphDoc = graph()) => {
    const r = await t.engine.evaluate({ graph: { ...g }, node: 'e', seconds: frame / 10, playing });
    return (await t.pixels(r.value as ImageValue)).data;
  };
  return { t, shot };
}

const SKIPPED = [10, 13, 16, 19, 22, 25];

describe("playing history, 'exact'", () => {
  it('with skipped frames the echo is byte for byte the paused one (it is not with nearest)', async () => {
    const paused = await setup();
    const exact = await setup();
    const nearest = await setup();
    nearest.t.engine.playbackHistory = 'nearest';
    let differs = false;
    for (const f of SKIPPED) {
      const want = await paused.shot(f, false);
      expect(Array.from(await exact.shot(f, true))).toEqual(Array.from(want));
      differs ||= !Buffer.from(await nearest.shot(f, true)).equals(Buffer.from(want));
    }
    expect(differs).toBe(true);
  });

  it('playing every frame draws each frame of the looked-at chain once', async () => {
    const s = await setup();
    drawn.length = 0;
    for (let f = 0; f < 20; f++) await s.shot(f, true);
    expect([...drawn].sort((a, b) => a - b)).toEqual(Array.from({ length: 20 }, (_, i) => i));
  });

  it('a frame playback skipped is drawn once and reused', async () => {
    const s = await setup();
    drawn.length = 0;
    for (let f = 20; f < 60; f += 3) await s.shot(f, true);
    expect(new Set(drawn).size).toBe(drawn.length);
  });

  it('after a setting changes upstream the kept pictures are not served', async () => {
    const s = await setup();
    for (const f of SKIPPED) await s.shot(f, true);
    const fresh = await setup();
    for (const f of [28, 31]) expect(Array.from(await s.shot(f, true, graph(100)))).toEqual(Array.from(await fresh.shot(f, false, graph(100))));
  });

  it('a looping project stays exact across the seam', async () => {
    const loop = (): GraphDoc => ({ ...graph(), project: { ...graph().project, duration: 3, loop: true } });
    const paused = await setup();
    const exact = await setup();
    for (const f of [20, 23, 26, 29, 2, 5, 8, 11]) expect(Array.from(await exact.shot(f, true, loop()))).toEqual(Array.from(await paused.shot(f, false, loop())));
  });
});
