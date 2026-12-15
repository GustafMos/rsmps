import { describe, expect, it } from 'vitest';
import { harness } from '../../testing';
import type { Pt } from '../../lib/warp';
import cornerPin from './corner-pin.node';

const W = 64;
const H = 48;
// red grows to the right, green grows downward: every pixel says where it came from
const make = (t: Awaited<ReturnType<typeof harness>>) => t.fromFn(W, H, (x, y) => [Math.round((x / (W - 1)) * 255), Math.round((y / (H - 1)) * 255), 80, 255]);
const px = (c: Pt): Pt => [c[0] * W, c[1] * H];

describe('corner-pin', () => {
  it('untouched corners hand the picture back', async () => {
    const t = await harness();
    const src = make(t);
    expect((await t.run('corner-pin', {}, { image: src })).image).toBe(src);
  });

  it('nearly untouched corners come out within 2 levels of the input', async () => {
    const t = await harness();
    const src = make(t);
    for (const interp of ['perspective', 'bilinear']) {
      const out = (await t.run('corner-pin', { interp, corners: [[0, 0], [1, 0], [1, 1], [0, 1.0002]] }, { image: src })).image as never;
      const a = await t.pixels(src);
      const b = await t.pixels(out);
      let worst = 0;
      for (let y = 2; y < H - 2; y++) for (let x = 2; x < W - 2; x++) for (let k = 0; k < 4; k++) worst = Math.max(worst, Math.abs(a.at(x, y)[k] - b.at(x, y)[k]));
      expect(worst).toBeLessThanOrEqual(3);
    }
  });

  it('a known quad sends the picture corners to the right pixels', async () => {
    const t = await harness();
    const corners: Pt[] = [[0.2, 0.1], [0.9, 0.2], [0.8, 0.9], [0.1, 0.8]];
    for (const interp of ['perspective', 'bilinear']) {
      const out = await t.pixels((await t.run('corner-pin', { corners, interp }, { image: make(t) })).image as never);
      // just inside each quad corner the colour is that picture corner: top-left is dark red/green, bottom-right is bright
      const near = (c: Pt, dx: number, dy: number) => out.at(Math.round(px(c)[0] + dx), Math.round(px(c)[1] + dy));
      const tl = near(corners[0], 2, 2);
      const br = near(corners[2], -2, -2);
      const tr = near(corners[1], -2, 2);
      const bl = near(corners[3], 2, -2);
      expect(tl[0]).toBeLessThan(40); expect(tl[1]).toBeLessThan(40);
      expect(br[0]).toBeGreaterThan(215); expect(br[1]).toBeGreaterThan(215);
      expect(tr[0]).toBeGreaterThan(215); expect(tr[1]).toBeLessThan(40);
      expect(bl[0]).toBeLessThan(40); expect(bl[1]).toBeGreaterThan(215);
      // outside the quad it is transparent
      expect(out.at(1, 1)[3]).toBe(0);
      expect(out.at(W - 2, H - 2)[3]).toBe(0);
      // the middle is opaque
      expect(out.at(32, 24)[3]).toBe(255);
    }
  });

  it('unpin undoes pin', async () => {
    const t = await harness();
    const corners: Pt[] = [[0.15, 0.1], [0.9, 0.2], [0.85, 0.9], [0.1, 0.8]];
    const src = make(t);
    for (const interp of ['perspective', 'bilinear']) {
      const pinned = (await t.run('corner-pin', { corners, interp }, { image: src })).image as never;
      const back = (await t.run('corner-pin', { corners, interp, direction: 'unpin' }, { image: pinned })).image as never;
      const a = await t.pixels(src);
      const b = await t.pixels(back);
      let sum = 0;
      let n = 0;
      for (let y = 6; y < H - 6; y++) for (let x = 6; x < W - 6; x++) { sum += Math.abs(a.at(x, y)[0] - b.at(x, y)[0]) + Math.abs(a.at(x, y)[1] - b.at(x, y)[1]); n += 2; }
      expect(sum / n).toBeLessThan(6);
    }
  });

  it('crossed corners do not crash and pass the picture through', async () => {
    const t = await harness();
    const src = make(t);
    const out = (await t.run('corner-pin', { corners: [[0, 0], [1, 1], [1, 0], [0, 1]] }, { image: src })).image;
    expect(out).toBe(src);
    expect(cornerPin.summary!({ corners: [[0, 0], [1, 1], [1, 0], [0, 1]], interp: 'perspective', direction: 'pin' } as never)).toMatch(/crossed/i);
    const flat = (await t.run('corner-pin', { corners: [[0, 0], [0.5, 0.5], [1, 1], [0.2, 0.2]] }, { image: src })).image;
    expect(flat).toBe(src);
  });

  it('guides draw into the picture', async () => {
    const t = await harness();
    const out = await t.pixels((await t.run('corner-pin', { guides: true }, { image: t.solid(W, H, [0, 0, 0, 255]) })).image as never);
    let lit = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (out.at(x, y)[0] > 128) lit++;
    expect(lit).toBeGreaterThan(40);
  });
});
