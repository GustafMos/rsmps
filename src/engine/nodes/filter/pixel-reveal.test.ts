import { describe, expect, it } from 'vitest';
import { LOOP_SEAM_OK, harness } from '../../testing';
import type { Harness } from '../../testing';
import type { ImageValue } from '../../types';
import { sheet, writePng } from '../../lib/gen-3d-testutil';
import { revealAmount, revealRepeats } from './pixel-reveal.node';

const N = 128;
/** Blue sky with soft white cloud blobs: the picture of the owner's reference. */
const sky = (w: number, h: number) => (x: number, y: number): [number, number, number, number] => {
  const u = x / w;
  const v = y / h;
  const blobs: [number, number, number][] = [[0.3, 0.35, 0.22], [0.62, 0.3, 0.17], [0.5, 0.7, 0.25], [0.85, 0.65, 0.15], [0.15, 0.8, 0.14]];
  let c = 0;
  for (const [bx, by, r] of blobs) c = Math.max(c, Math.max(0, 1 - Math.hypot((u - bx) * 1.3, v - by) / r));
  const k = Math.min(1, c * 1.6);
  const b: [number, number, number] = [60 + 40 * v, 130 + 50 * v, 225 - 20 * v];
  return [b[0] + (250 - b[0]) * k, b[1] + (250 - b[1]) * k, b[2] + (250 - b[2]) * k, 255];
};
const off = { dots: false, mosaic: 0, texture: 0 };

async function run(t: Harness, img: ImageValue, params: Record<string, unknown>) {
  return t.pixels((await t.run('pixel-reveal', { play: 'hand', ...params }, { image: img })).image as never);
}
const alphaCount = (p: { data: Uint8ClampedArray }, test: (i: number) => boolean = () => true) => {
  let n = 0;
  for (let i = 0; i < p.data.length; i += 4) if (p.data[i + 3] > 0 && test(i / 4)) n++;
  return n;
};

describe('pixel-reveal', () => {
  it('amount 0 is fully transparent (dots off), amount 1 is exactly the picture', async () => {
    const t = await harness();
    const img = t.fromFn(N, N, sky(N, N));
    const src = await t.pixels(img);
    for (const direction of ['left', 'tl', 'center', 'random']) {
      for (const edgeStyle of ['dither', 'picdither', 'fade', 'none']) {
        const z = await run(t, img, { amount: 0, direction, edgeStyle, ...off });
        expect(alphaCount(z), `${direction} ${edgeStyle} at 0`).toBe(0);
        const o = await run(t, img, { amount: 1, direction, edgeStyle, ...off });
        let worst = 0;
        for (let i = 0; i < o.data.length; i++) worst = Math.max(worst, Math.abs(o.data[i] - src.data[i]));
        expect(worst, `${direction} ${edgeStyle} at 1`).toBe(0);
      }
    }
  });

  it('the revealed area only grows with Amount', async () => {
    const t = await harness();
    const img = t.fromFn(N, N, sky(N, N));
    for (const direction of ['left', 'br', 'center', 'random']) {
      let last = -1;
      for (const amount of [0, 0.1, 0.2, 0.3, 0.45, 0.6, 0.75, 0.9, 1]) {
        const n = alphaCount(await run(t, img, { amount, direction, pixelSize: 4, block: 4, ...off }));
        expect(n, `${direction} at ${amount}`).toBeGreaterThanOrEqual(last);
        last = n;
      }
      expect(last).toBe(N * N);
    }
  });

  it('From left shows the left before the right; the middle of a reveal has transparent pixels', async () => {
    const t = await harness();
    const img = t.fromFn(N, N, sky(N, N));
    const p = await run(t, img, { amount: 0.35, direction: 'left', pixelSize: 4, block: 4, ...off });
    const left = alphaCount(p, (i) => i % N < N / 3);
    const right = alphaCount(p, (i) => i % N >= (2 * N) / 3);
    expect(left).toBeGreaterThan(right * 4 + 100);
    expect(alphaCount(p)).toBeLessThan(N * N);
    expect(alphaCount(p)).toBeGreaterThan(0);
  });

  it('Random is scattered: both halves fill together', async () => {
    const t = await harness();
    const img = t.fromFn(N, N, sky(N, N));
    const p = await run(t, img, { amount: 0.5, direction: 'random', pixelSize: 3, block: 4, ...off });
    const l = alphaCount(p, (i) => i % N < N / 2);
    const r = alphaCount(p, (i) => i % N >= N / 2);
    const tp = alphaCount(p, (i) => i / N < N / 2);
    const bt = alphaCount(p, (i) => i / N >= N / 2);
    expect(l / r).toBeGreaterThan(0.6);
    expect(l / r).toBeLessThan(1.7);
    expect(tp / bt).toBeGreaterThan(0.6);
    expect(tp / bt).toBeLessThan(1.7);
    expect(alphaCount(p)).toBeGreaterThan(N * N * 0.2);
  });

  it('Mixed sizes 0 is one regular grid of whole blocks; mixing gives other sizes', async () => {
    const t = await harness();
    const img = t.fromFn(N, N, sky(N, N));
    const B = 32; // pixel size 4 x largest block 8
    const grid = async (mixed: number) => {
      const p = await run(t, img, { amount: 0.5, direction: 'random', pixelSize: 4, block: 8, mixed, edgeStyle: 'none', ...off });
      let bad = 0;
      for (let y = 0; y < N; y++)
        for (let x = 0; x < N; x++) {
          const j = (Math.floor(y / B) * B * N + Math.floor(x / B) * B) * 4;
          if (p.data[(y * N + x) * 4 + 3] !== p.data[j + 3]) bad++;
        }
      return bad;
    };
    expect(await grid(0)).toBe(0);
    expect(await grid(1)).toBeGreaterThan(50);
  });

  it('works with a picture pre-pixelated on the same grid: every art pixel stays one colour or transparent', async () => {
    const t = await harness();
    const P = 8;
    const base = sky(N, N);
    const pre = t.fromFn(N, N, (x, y) => base(Math.floor(x / P) * P + P / 2, Math.floor(y / P) * P + P / 2));
    for (const edgeStyle of ['none', 'fade', 'dither', 'picdither']) {
      for (const direction of ['tl', 'random']) {
        for (const amount of [0.3, 0.55, 0.8]) {
          const p = await run(t, pre, { amount, direction, edgeStyle, pixelSize: P, block: 4, ...off });
          let bad = 0;
          for (let y = 0; y < N; y++)
            for (let x = 0; x < N; x++) {
              const i = (y * N + x) * 4;
              const j = (Math.floor(y / P) * P * N + Math.floor(x / P) * P) * 4;
              for (let c = 0; c < 4; c++) if (p.data[i + c] !== p.data[j + c]) bad++;
            }
          expect(bad, `${edgeStyle} ${direction} ${amount}`).toBe(0);
        }
      }
    }
  });

  it('Mosaic averages inside each art pixel only', async () => {
    const t = await harness();
    const img = t.fromFn(N, N, sky(N, N));
    const P = 8;
    const p = await run(t, img, { amount: 1, pixelSize: P, block: 2, mosaic: 1, texture: 0, dots: false });
    let bad = 0;
    for (let y = 0; y < N; y++)
      for (let x = 0; x < N; x++) {
        const j = (Math.floor(y / P) * P * N + Math.floor(x / P) * P) * 4;
        for (let c = 0; c < 3; c++) if (Math.abs(p.data[(y * N + x) * 4 + c] - p.data[j + c]) > 1) bad++;
      }
    expect(bad).toBe(0);
  });

  it('dots: only with Dots on, past the picture edge, and gone at the end unless kept', async () => {
    const t = await harness();
    const W = N * 2;
    const img = t.fromFn(W, W, sky(W, W));
    const base = { amount: 1, mosaic: 0, texture: 0, margin: 10, dotAmount: 1, pixelSize: 3, dotPast: 40, background: 'transparent' };
    const m = Math.round((0.1 * W) / 3) * 3;
    const outside = (i: number) => {
      const x = i % W;
      const y = Math.floor(i / W);
      return x < m || y < m || x >= W - m || y >= W - m;
    };
    const none = await run(t, img, { ...base, dots: false });
    expect(alphaCount(none)).toBe(W * W); // Dots off: no margin, the picture fills the frame
    const kept = await run(t, img, { ...base, dots: true, keep: true });
    expect(alphaCount(kept, outside)).toBeGreaterThan(20);
    const gone = await run(t, img, { ...base, dots: true, keep: false });
    expect(alphaCount(gone, outside)).toBe(0);
    const z = await run(t, img, { ...base, amount: 0, dots: true });
    expect(alphaCount(z)).toBe(0);
  });

  it('a colored background fills the transparent part', async () => {
    const t = await harness();
    const img = t.fromFn(N, N, sky(N, N));
    const p = await run(t, img, { amount: 0, ...off, background: 'color', bgColor: [1, 0, 0, 1] });
    expect(Array.from(p.data.slice(0, 4))).toEqual([255, 0, 0, 255]);
  });

  it('is deterministic and the seed changes the arrangement', async () => {
    const t = await harness();
    const img = t.fromFn(N, N, sky(N, N));
    const a = await run(t, img, { amount: 0.5, seed: 3, ...off });
    const b = await run(t, img, { amount: 0.5, seed: 3, ...off });
    const c = await run(t, img, { amount: 0.5, seed: 4, ...off });
    expect(Buffer.from(a.data).equals(Buffer.from(b.data))).toBe(true);
    expect(Buffer.from(a.data).equals(Buffer.from(c.data))).toBe(false);
  });

  it('Play maths: In ramps and holds, In then out is a loop, repeats snap with Loop on', () => {
    const p = { play: 'in', amount: 0.3, repeats: 1, hold: 0.2 };
    const at = (phase: number, over: Partial<typeof p> = {}, loop = true) => revealAmount({ ...p, ...over }, { loop, phase, seconds: phase * 4, duration: 4 });
    expect(at(0)).toBe(0);
    expect(at(0.4)).toBeCloseTo(0.5, 6);
    expect(at(0.9)).toBe(1);
    expect(at(0.5, { play: 'out' })).toBeCloseTo(1 - 0.5 / 0.8, 6);
    expect(at(0, { play: 'inout' })).toBe(0);
    expect(at(0.5, { play: 'inout' })).toBe(1);
    expect(at(0.999999, { play: 'inout' })).toBeLessThan(0.001);
    expect(at(0, { play: 'outin' })).toBe(1);
    expect(at(0.7, { play: 'hand' })).toBe(0.3);
    expect(revealRepeats(1.4, true)).toBe(1);
    expect(revealRepeats(0.4, true)).toBe(1);
    expect(revealRepeats(1.4, false)).toBe(1.4);
    expect(at(1, {}, false)).toBe(1);
  });

  it('Play In loops: the frame after the last equals the first, and In then out has no jump', async () => {
    const t = await harness();
    const img = t.fromFn(32, 32, sky(32, 32));
    for (const len of [24, 37]) {
      const r = await t.loopCheck('pixel-reveal', { play: 'in', repeats: 2.3, pixelSize: 2, block: 4, direction: 'left' }, { image: img }, { frames: len, fps: 8, size: 32, exact: true });
      expect(r.motion, r.text).toBeGreaterThan(0.05);
      expect(r.exactDiff, r.text).toBe(0);
      const r2 = await t.loopCheck('pixel-reveal', { play: 'inout', repeats: 1.4, pixelSize: 2, block: 4 }, { image: img }, { frames: len, fps: 8, size: 32, exact: true });
      expect(r2.exactDiff, r2.text).toBe(0);
      expect(r2.seam, r2.text).toBeLessThan(Math.max(LOOP_SEAM_OK, 4));
    }
  }, 120000);

  it('writes contact sheets to look at (only when PIXEL_REVEAL_DIR is set)', async () => {
    const dir = process.env.PIXEL_REVEAL_DIR;
    if (!dir) return;
    const t = await harness();
    const S = 480;
    const img = t.fromFn(S, S, sky(S, S));
    const shot = async (params: Record<string, unknown>) => {
      const out = (await t.run('pixel-reveal', { play: 'hand', ...params }, { image: img })).image as never;
      return { data: await t.gpu.read(out, true), width: S, height: S };
    };
    const amounts = [0.15, 0.4, 0.7, 1];
    const sheets: [string, Record<string, unknown>][] = [
      ['default', {}],
      ['random', { direction: 'random' }],
      ['picture-dither', { edgeStyle: 'picdither' }],
      ['center', { direction: 'center' }],
    ];
    for (const [name, params] of sheets) {
      const shots = [];
      for (const amount of amounts) {
        const s = await shot({ amount, pixelSize: 12, ...params, background: 'color', bgColor: [0.05, 0.06, 0.1, 1] });
        writePng(`${name}-${amount}`, s, false);
        shots.push(s);
      }
      writePng(`sheet-${name}`, sheet(shots, 4), false);
    }
    expect(true).toBe(true);
  }, 120000);
});

it('pictures wired into Background and Dot color paint pixel by pixel', async () => {
  const t = await harness();
  const pic = t.fromFn(32, 32, (x) => (x < 16 ? [255, 0, 0, 255] : [0, 0, 255, 255]));
  const out = await t.run('pixel-reveal', { play: 'hand', amount: 0, dots: false, background: 'color' }, { image: t.solid(64, 64, [90, 90, 90, 255]), bgColor: pic });
  const px = await t.pixels(out.image as never);
  expect(px.at(8, 32).slice(0, 3)).toEqual([255, 0, 0]);
  expect(px.at(56, 32).slice(0, 3)).toEqual([0, 0, 255]);
});
