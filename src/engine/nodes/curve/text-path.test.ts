import { describe, expect, it } from 'vitest';
import { harness } from '../../testing';
import { buildPath, pathFromFrame } from '../../lib/path';
import { rasterPad } from '../../lib/path-text';
import type { Host, PathValue, TextSpec } from '../../types';
import textPath from './text-path.node';

const proj = { width: 160, height: 100, lengthMode: 'absolute' as const, duration: 4, loop: true };
const calls: TextSpec[] = [];
/** A fake rasteriser: every letter is a solid white block, 10 wide and 12 tall (plus the real padding). */
const host: Host = {
  assetInfo: () => null,
  assetFrame: async () => null,
  rasterizeText: (spec) => {
    calls.push(spec);
    const pad = rasterPad(spec.sizePx);
    const w = 10 + 2 * pad;
    const h = 12 + 2 * pad;
    const data = new Uint8ClampedArray(w * h * 4);
    for (let y = pad; y < pad + 12; y++) for (let x = pad; x < pad + 10; x++) data.set([255, 255, 255, 255], (y * w + x) * 4);
    return { data, width: w, height: h };
  },
};
const line: PathValue = pathFromFrame([[0.1, 0.5], [0.9, 0.5]], false, 'sharp');
const arc: PathValue = pathFromFrame(Array.from({ length: 24 }, (_, i) => [0.5 - 0.35 * Math.cos((i / 23) * Math.PI), 0.7 - 0.5 * Math.sin((i / 23) * Math.PI)] as [number, number]), false, 'smooth');
let h: ReturnType<typeof harness> | null = null;
const H = () => (h ??= harness([], host));

const run = async (params: Record<string, unknown>, path: PathValue = line, opts: { seconds?: number } = {}) => {
  const t = await H();
  const out = await t.run('text-path', params, { path: path as never }, { project: proj, ...opts });
  return t.pixels(out.image as never);
};
const bbox = (px: { data: Uint8ClampedArray; width: number; height: number }) => {
  let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1, n = 0;
  for (let y = 0; y < px.height; y++) for (let x = 0; x < px.width; x++) if (px.data[(y * px.width + x) * 4 + 3] > 128) { n++; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  return { x0, y0, x1, y1, n };
};

describe('text-path', () => {
  it('says what it is missing, and has a guide', () => {
    expect(textPath.inputs.path).toMatchObject({ type: 'path', required: true });
    expect(textPath.guide!.needs![0].input).toBe('path');
    expect(textPath.summary!({ text: 'Hi', side: 'above', laps: 0 } as never, new Set())).toBe('Wire a path into Path');
    expect(textPath.summary!({ text: 'Hi', side: 'above', laps: 0 } as never, new Set(['path']))).toMatch(/“Hi” · above the line/);
  });

  it('writes the text along a straight line, above it, starting at its start', async () => {
    const px = await run({ text: 'abc', fontSize: 20 });
    const b = bbox(px);
    expect(b.n).toBeGreaterThan(50);
    expect(b.x0).toBeGreaterThanOrEqual(15); // the line starts at x = 16
    expect(b.x0).toBeLessThan(24);
    expect(b.x1 - b.x0).toBeGreaterThan(25); // three blocks of 10 side by side
    expect(b.y1).toBeLessThanOrEqual(54); // sits on the line (y = 50); real letters have their base about there
    expect(b.y0).toBeGreaterThan(20);
  });

  it('below the line the letters hang under it; centered they straddle it', async () => {
    const above = bbox(await run({ text: 'abc', fontSize: 20, side: 'above' }));
    const below = bbox(await run({ text: 'abc', fontSize: 20, side: 'below' }));
    const on = bbox(await run({ text: 'abc', fontSize: 20, side: 'on' }));
    expect(below.y0).toBeGreaterThanOrEqual(above.y1 - 2);
    expect(on.y0).toBeLessThan(50);
    expect(on.y1).toBeGreaterThan(50);
  });

  it('colour and letter spacing: a wider gap spreads the text; the colour tints it', async () => {
    const tight = bbox(await run({ text: 'abc', fontSize: 20, spacing: 0 }));
    const wide = bbox(await run({ text: 'abc', fontSize: 20, spacing: 12 }));
    expect(wide.x1 - wide.x0).toBeGreaterThan(tight.x1 - tight.x0 + 15);
    const red = await run({ text: 'abc', fontSize: 20, color: [1, 0, 0, 1] });
    const b = bbox(red);
    const mid = red.at(Math.round((b.x0 + b.x1) / 2), Math.round((b.y0 + b.y1) / 2));
    expect(mid[0]).toBeGreaterThan(200);
    expect(mid[1]).toBeLessThan(10);
  });

  it('bends with the curve: on an arch the middle letters are higher than the ends, and letters stay upright against it', async () => {
    const px = await run({ text: 'abcdefg', fontSize: 16 }, arc);
    const left = bbox({ ...px, data: px.data.map((v, i) => (Math.floor(i / 4) % px.width < 50 ? v : 0)) as unknown as Uint8ClampedArray });
    const mid = bbox({ ...px, data: px.data.map((v, i) => { const x = Math.floor(i / 4) % px.width; return x >= 60 && x < 100 ? v : 0; }) as unknown as Uint8ClampedArray });
    expect(mid.n).toBeGreaterThan(20);
    expect(mid.y0).toBeLessThan(left.y0 - 2);
  });

  it('Slide moves the text along the path; a closed loop wraps; Scroll closes the loop exactly', async () => {
    const a = bbox(await run({ text: 'ab', fontSize: 20, offset: 0 }));
    const b = bbox(await run({ text: 'ab', fontSize: 20, offset: 1 }));
    expect(b.x0).toBeGreaterThan(a.x0 + 60);
    expect(b.x1).toBeLessThanOrEqual(145);
    const ring = buildPath(Array.from({ length: 64 }, (_, i) => [2 * Math.cos((i / 64) * 2 * Math.PI), 0, 2 * Math.sin((i / 64) * 2 * Math.PI)] as [number, number, number]), true, 'sharp');
    const s0 = await run({ text: 'abc', fontSize: 14, laps: 1 }, ring, { seconds: 0 });
    const sEnd = await run({ text: 'abc', fontSize: 14, laps: 1 }, ring, { seconds: 4 - 1e-6 });
    const sHalf = await run({ text: 'abc', fontSize: 14, laps: 1 }, ring, { seconds: 2 });
    const diff = (x: typeof s0, y: typeof s0) => { let d = 0; for (let i = 0; i < x.data.length; i++) d += Math.abs(x.data[i] - y.data[i]); return d; };
    expect(diff(s0, sHalf)).toBeGreaterThan(diff(s0, sEnd) * 3 + 100);
  });

  it('a path made in 3D (no picture coordinates) is mapped back onto the picture; headless draws nothing', async () => {
    const rail = buildPath([[-1.5, 0, 0], [1.5, 0, 0]], false, 'sharp');
    const px = await run({ text: 'abc', fontSize: 20 }, rail);
    expect(bbox(px).n).toBeGreaterThan(50);
    const t = await harness();
    const out = await t.run('text-path', { text: 'abc' }, { path: line as never }, { project: proj });
    expect((await t.pixels(out.image as never)).data.every((v) => v === 0)).toBe(true);
  });
});
