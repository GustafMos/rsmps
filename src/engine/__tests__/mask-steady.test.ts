/**
 * Person Mask's steadying, fed made-up finder results: flickering edges calm down, a one-off hole in the person never shows, a small gap
 * is filled and a big one stays, and with the settings at 0 the mask is the finder's own.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { setPersonMaskService } from '../lib/person-mask-bridge';
import { steadyMask, type SteadyState } from '../lib/mask-steady';
import { addNode, connect, createGraph } from '../graph';
import personMask from '../nodes/mask/person-mask.node';
import { harness } from '../testing';

const W = 128;
const H = 72;
const ON = { steady: 0.6, fillHoles: 0.03 };

let seed = 1;
const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

/** A person as a box from x0 to x1 (bottom of the frame up to row 10), with optional holes [x, y, side] and `noise` on a soft edge. */
function person(x0 = 40, x1 = 90, holes: [number, number, number][] = [], noise = 0): Float32Array {
  const d = new Float32Array(W * H);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const inside = Math.min(x - x0, x1 - 1 - x, y - 10); // pixels inside the edge
      let v = inside >= 2 ? 1 : inside <= -2 ? 0 : 0.5 + inside * 0.15 + (rand() - 0.5) * 2 * noise;
      for (const [hx, hy, s] of holes) if (x >= hx && x < hx + s && y >= hy && y < hy + s) v = 0;
      d[y * W + x] = Math.min(1, Math.max(0, v));
    }
  return d;
}

/** What the node's last step makes of a finder value (smoothstep 0.3..0.7). */
const hard = (v: number) => {
  const t = Math.min(1, Math.max(0, (v - 0.3) / 0.4));
  return t * t * (3 - 2 * t);
};

function run(frames: Float32Array[], o = ON): Float32Array[] {
  let state: SteadyState | null = null;
  return frames.map((f) => (state = steadyMask(state, f, W, H, o)).out);
}

/** Mean change of the final mask from one picture to the next, over the pixels that ever change. */
function flicker(frames: Float32Array[]): number {
  let sum = 0;
  let n = 0;
  for (let i = 0; i < W * H; i++) {
    let c = 0;
    for (let f = 1; f < frames.length; f++) c += Math.abs(hard(frames[f][i]) - hard(frames[f - 1][i]));
    if (c > 0) (sum += c), n++;
  }
  return n ? sum / n / (frames.length - 1) : 0;
}

const area = (d: Float32Array, x: number, y: number, s: number) => {
  let v = 0;
  for (let j = 0; j < s; j++) for (let i = 0; i < s; i++) v += hard(d[(y + j) * W + x + i]);
  return v / (s * s);
};

afterEach(() => setPersonMaskService(null));

describe('mask steadying', () => {
  it('calms a flickering edge', () => {
    const raw = Array.from({ length: 60 }, () => person(40, 90, [], 0.12));
    const before = flicker(raw.slice(5));
    const after = flicker(run(raw).slice(5));
    console.log(`[steady] edge flicker ${before.toFixed(3)} -> ${after.toFixed(3)}`);
    expect(after).toBeLessThan(before * 0.55);
  });

  it('a hole that opens deep inside the person for one or two results never shows; one that stays goes through', () => {
    const hole = () => person(40, 90, [[55, 35, 16]]); // bigger than what is filled
    const raw = [person(), person(), hole(), person(), hole(), hole(), person(), hole(), hole(), hole(), hole()];
    const out = run(raw);
    const seen = out.map((f) => Number(area(f, 55, 35, 16).toFixed(2)));
    console.log(`[steady] hole: raw ${raw.map((f) => area(f, 55, 35, 16).toFixed(0)).join('')} shown ${seen.map((v) => v.toFixed(0)).join('')}`);
    expect(seen.slice(0, 9)).toEqual(seen.slice(0, 9).map(() => 1));
    expect(seen[9]).toBe(0); // the third in a row is believed
  });

  it('a change that reaches the background goes through at once', () => {
    // the person leaves; an arm-sized part moves away
    expect(area(run([person(), person(), new Float32Array(W * H)])[2], 50, 40, 20)).toBe(0);
    expect(area(run([person(40, 90), person(40, 90), person(40, 70)])[2], 76, 40, 12)).toBe(0);
  });

  it('fills a small gap and keeps a big one', () => {
    const [f] = run([person(40, 90, [[50, 30, 4], [65, 40, 18]])]);
    expect(area(f, 50, 30, 4)).toBe(1);
    expect(area(f, 65, 40, 18)).toBe(0);
  });

  it('movement is followed at once', () => {
    const out = run([person(20, 60), person(30, 70), person(40, 80)]);
    const now = person(40, 80);
    // only the soft pixels at the corners lag by a little; the sides are where this picture's own mask has them
    let off = 0;
    for (let i = 0; i < W * H; i++) if (Math.abs(hard(out[2][i]) - hard(now[i])) > 0.25) off++;
    const row = (d: Float32Array) => Array.from({ length: W }, (_, x) => hard(d[40 * W + x]));
    console.log(`[steady] moving person: ${off} of ${W * H} pixels differ from this picture's own mask by more than a quarter`);
    expect(off).toBeLessThanOrEqual(6);
    row(out[2]).forEach((v, x) => expect(Math.abs(v - row(now)[x])).toBeLessThan(0.05));
  });

  it('with both settings at 0 the mask is the finder’s own, and an export is the same every time', async () => {
    const frames = [0, 1, 2, 3].map(() => person(40, 90, [[50, 30, 4]], 0.2));
    let call = 0;
    setPersonMaskService({ open: async () => ({ provider: 'fake', segment: async () => ({ data: new Float32Array(frames[call++ % 4]), width: W, height: H }) }) } as never);
    const t = await harness([personMask]);
    const exportRange = async (params: Record<string, unknown>) => {
      call = 0;
      t.engine.clear();
      let g = createGraph('t');
      g = { ...g, project: { ...g.project, width: W, height: H, fps: 10, duration: 4 } };
      const src = addNode(g, t.registry, 'noise', { x: 0, y: 0 }, {});
      const pm = addNode(src.graph, t.registry, 'person-mask', { x: 0, y: 0 }, { edges: 0, softness: 0, ...params });
      g = connect(pm.graph, t.registry, { node: src.node.id, port: src.node.type === 'noise' ? 'image' : 'image' }, { node: pm.node.id, port: 'image' });
      const out: number[][] = [];
      for (let f = 0; f < 4; f++) {
        const v = await t.evalGraph(g, pm.node.id, { port: 'mask', seconds: f / 10, quality: 'final' });
        out.push([...(await t.pixels(v as never)).data]);
      }
      return out;
    };
    const off = await exportRange({ steady: 0, fillHoles: 0 });
    // today's picture: the finder's value through smoothstep(0.3, 0.7), nothing else
    off.forEach((px, f) => {
      for (let i = 0; i < W * H; i += 97) expect(Math.abs(px[i * 4] / 255 - hard(Math.round(frames[f][i] * 255) / 255))).toBeLessThan(0.01);
    });
    const on = await exportRange({});
    expect(on).not.toEqual(off);
    expect(await exportRange({})).toEqual(on);
  });

  it('costs well under a millisecond or two on the model-size mask', () => {
    const big = (x: number) => {
      const d = new Float32Array(256 * 144);
      for (let y = 20; y < 144; y++) for (let i = x; i < x + 110; i++) d[y * 256 + i] = 1;
      for (let y = 60; y < 70; y++) for (let i = x + 40; i < x + 50; i++) d[y * 256 + i] = 0;
      return d;
    };
    const frames = [big(60), big(62)];
    let state: SteadyState | null = null;
    const ms: number[] = [];
    for (let f = 0; f < 60; f++) {
      const t0 = performance.now();
      state = steadyMask(state, frames[f & 1], 256, 144, ON);
      ms.push(performance.now() - t0);
    }
    ms.sort((a, b) => a - b);
    console.log(`[steady] CPU per 256x144 mask: median ${ms[30].toFixed(2)} ms`);
    expect(ms[30]).toBeLessThan(5);
  });
});
