import { mkdirSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { harness } from '../../testing';
import { resolutionDiff } from '../../lib/fx-testutil';
import { pngBytes } from '../../lib/gen-3d-testutil';

/** white bar across the upper part of a dark picture */
const bar = (w: number, h: number) => (x: number, y: number): [number, number, number, number] => (y > h * 0.1 && y < h * 0.25 ? [255, 255, 255, 255] : [10, 10, 10, 255]);

function bottomLit(px: { at(x: number, y: number): number[]; width: number; height: number }, y: number): number {
  let n = 0;
  for (let x = 0; x < px.width; x++) if (px.at(x, y)[0] > 128) n++;
  return n;
}

describe('drip', () => {
  const p = { length: 40, unevenness: 0.5, streakWidth: 8, grow: false };

  it('light parts run down in streaks below the bar; nothing changes above it', async () => {
    const t = await harness();
    const src = t.fromFn(96, 96, bar(96, 96));
    const px = await t.pixels((await t.run('drip', p, { image: src })).image as never);
    expect(bottomLit(px, 42)).toBeGreaterThan(8); // 30 is 18 below the bar (ends at y 24)
    expect(bottomLit(px, 42)).toBeLessThan(96); // but streaks are uneven, not a full row
    expect(bottomLit(px, 80)).toBe(0); // far below: beyond Length
    expect(px.at(5, 2)[0]).toBe(10);
  });

  it('longer length reaches further, unevenness 0 makes all streaks reach the same', async () => {
    const t = await harness();
    const src = t.fromFn(96, 96, bar(96, 96));
    const short = await t.pixels((await t.run('drip', { ...p, length: 15 }, { image: src })).image as never);
    const long = await t.pixels((await t.run('drip', { ...p, length: 50 }, { image: src })).image as never);
    expect(bottomLit(long, 40)).toBeGreaterThan(bottomLit(short, 40));
    const even = await t.pixels((await t.run('drip', { ...p, unevenness: 0, length: 30 }, { image: src })).image as never);
    // all streak centres (x = 4 + 8k) reach down to the same depth
    const reach = (x: number) => { let y = 25; while (y < 95 && even.at(x, y)[0] > 128) y++; return y; };
    const centres = [4, 20, 36, 52, 68, 84].map(reach);
    expect(Math.max(...centres) - Math.min(...centres)).toBeLessThanOrEqual(1);
  });

  it('the seed changes which streaks are long', async () => {
    const t = await harness();
    const src = t.fromFn(96, 96, bar(96, 96));
    const a = await t.run('drip', { ...p, seed: 1 }, { image: src });
    const b = await t.run('drip', { ...p, seed: 2 }, { image: src });
    expect(await t.diff(a.image as never, b.image as never)).toBeGreaterThan(0.3);
  });

  it('a mask makes it drip more where white and not at all where black', async () => {
    const t = await harness();
    const src = t.fromFn(96, 96, bar(96, 96));
    const mask = t.maskFn(96, 96, (x) => (x < 48 ? 1 : 0));
    const px = await t.pixels((await t.run('drip', { ...p, unevenness: 0, length: 20 }, { image: src, amount: mask })).image as never);
    let left = 0;
    let right = 0;
    for (let x = 0; x < 48; x++) if (px.at(x, 40)[0] > 128) left++;
    for (let x = 48; x < 96; x++) if (px.at(x, 40)[0] > 128) right++;
    expect(left).toBeGreaterThan(10);
    expect(right).toBe(0);
  });

  it('grow over the loop starts at nothing and ends long', async () => {
    const t = await harness();
    const src = t.fromFn(96, 96, bar(96, 96));
    const project = { fps: 10, duration: 2, loop: true, width: 96, height: 96, referenceSide: 96 };
    const first = await t.pixels((await t.run('drip', { ...p, grow: true }, { image: src }, { seconds: 0, project })).image as never);
    const late = await t.pixels((await t.run('drip', { ...p, grow: true }, { image: src }, { seconds: 1.8, project })).image as never);
    expect(bottomLit(first, 32)).toBe(0);
    expect(bottomLit(late, 32)).toBeGreaterThan(5);
  });

  it('negative speed runs backwards: full at the start, the clean picture at the loop end', async () => {
    const t = await harness();
    const src = t.fromFn(96, 96, bar(96, 96));
    const project = { fps: 10, duration: 2, loop: true, width: 96, height: 96, referenceSide: 96 };
    const first = await t.pixels((await t.run('drip', { ...p, grow: true, speed: -1 }, { image: src }, { seconds: 0, project })).image as never);
    expect(bottomLit(first, 32)).toBeGreaterThan(5);
    const clean = await t.pixels(src as never);
    const last = await t.pixels((await t.run('drip', { ...p, grow: true, speed: -1 }, { image: src }, { seconds: 1.9, project })).image as never);
    expect(bottomLit(last, 32)).toBe(bottomLit(clean, 32));
  });

  it('dark parts can drip instead, and transparent areas stay transparent where nothing drips', async () => {
    const t = await harness();
    const dark = t.fromFn(96, 96, (x, y) => (y > 10 && y < 24 ? [0, 0, 0, 255] : [230, 230, 230, 255]));
    const px = await t.pixels((await t.run('drip', { ...p, from: 'dark' }, { image: dark })).image as never);
    let n = 0;
    for (let x = 0; x < 96; x++) if (px.at(x, 30)[0] < 100) n++;
    expect(n).toBeGreaterThan(8);
    const clear = t.fromFn(32, 32, () => [0, 0, 0, 0]);
    const c = await t.pixels((await t.run('drip', p, { image: clear })).image as never);
    expect(c.at(10, 10)[3]).toBe(0);
  });

  it('px lengths give the same result at 2x with unit 2', async () => {
    const t = await harness();
    const d = await resolutionDiff(t, 'drip', { ...p, length: 20, streakWidth: 8 }, (w, h) => bar(w, h), 64);
    expect(d).toBeLessThan(4);
  });

  it('writes a look picture', async () => {
    const t = await harness();
    mkdirSync('/tmp/looks', { recursive: true });
    const w = 640;
    const h = 400;
    const src = t.fromFn(w, h, (x, y) => {
      const d = Math.hypot(x - w * 0.5, y - h * 0.4);
      const ring = d < 110 ? [250, 90, 60] : d < 150 ? [255, 220, 80] : [40 + (x / w) * 60, 60, 120 + (y / h) * 60];
      return [ring[0], ring[1], ring[2], 255];
    });
    const out = await t.run('drip', { length: 150, unevenness: 0.7, streakWidth: 12, grow: false }, { image: src });
    const px = await t.pixels(out.image as never);
    writeFileSync('/tmp/looks/drip.png', pngBytes(px, false));
  });
});
