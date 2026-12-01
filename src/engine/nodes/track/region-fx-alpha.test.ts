import { mkdirSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { regionsSource } from '../../lib/track-testutil';
import { harness, type Pixels } from '../../testing';
import type { ImageValue, Region } from '../../types';

const R = (id: number, box: [number, number, number, number]): Region => ({ id, label: 'blob', score: 0.9, box });
let list: Region[] = [];
const SIZE = 64;
const OUT = process.env.REGION_ALPHA_PNG;

function crc(buf: Buffer): number {
  let c = ~0;
  for (const b of buf) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}
function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const c = Buffer.alloc(4);
  c.writeUInt32BE(crc(td));
  return Buffer.concat([len, td, c]);
}
/** PNG over a grey checker, so see-through parts show as a pattern. */
function png(px: Pixels, scale = 4): Buffer {
  const w = px.width * scale, h = px.height * scale;
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0;
    for (let x = 0; x < w; x++) {
      const [r, g, b, a] = px.at(Math.floor(x / scale), Math.floor(y / scale));
      const bg = (Math.floor(x / 8) + Math.floor(y / 8)) % 2 ? 90 : 160;
      const k = a / 255;
      const o = y * (w * 4 + 1) + 1 + x * 4;
      raw[o] = r * k + bg * (1 - k);
      raw[o + 1] = g * k + bg * (1 - k);
      raw[o + 2] = b * k + bg * (1 - k);
      raw[o + 3] = 255;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
/** Side by side. */
function strip(parts: Pixels[]): Pixels {
  const w = parts[0].width, h = parts[0].height;
  return { data: new Uint8ClampedArray(0), width: w * parts.length, height: h, at: (x, y) => parts[Math.floor(x / w)].at(x % w, y) };
}

async function setup() {
  const t = await harness([regionsSource('fx-alpha-regions', () => list)]);
  // Colourful: red left half, green top right, blue bottom right, each with a bright/dark checker.
  const base = t.fromFn(SIZE, SIZE, (x, y) => {
    const bright = (Math.floor(x / 4) + Math.floor(y / 4)) % 2 === 0;
    const c: [number, number, number] = x < 32 ? [230, 40, 40] : y < 32 ? [40, 200, 60] : [50, 80, 230];
    const k = bright ? 1 : 0.25;
    return [Math.round(c[0] * k), Math.round(c[1] * k), Math.round(c[2] * k), 255];
  });
  return { t, base };
}
const run = (t: Awaited<ReturnType<typeof setup>>['t'], params: Record<string, unknown>, inputs: Record<string, unknown>) =>
  t.run('region-fx', params, { regions: { node: 'fx-alpha-regions' }, ...inputs } as never);
const WHITE: [number, number, number, number] = [1, 1, 1, 1];
const CLEAR: [number, number, number, number] = [0, 0, 0, 0];

describe('threshold with a see-through colour', () => {
  it('a colour with alpha 0 gives real transparency; half alpha gives half', async () => {
    const t = await harness();
    const src = t.fromFn(8, 1, (x) => (x < 4 ? [60, 60, 60, 255] : [200, 200, 200, 255]));
    const a = await t.pixels((await t.run('threshold', { dark: CLEAR, light: WHITE }, { image: src })).image as ImageValue);
    expect(a.at(1, 0)[3]).toBe(0);
    expect(a.at(6, 0)).toEqual([255, 255, 255, 255]);
    const h = await t.pixels((await t.run('threshold', { dark: [0, 0, 0, 0.5], light: WHITE }, { image: src })).image as ImageValue);
    expect(Math.abs(h.at(1, 0)[3] - 128)).toBeLessThanOrEqual(1);
    expect(h.at(1, 0)[0]).toBeLessThanOrEqual(1);
  });
});

describe('region-fx shows the picture through see-through effect pixels', () => {
  it('wired threshold with one transparent colour: base shows through, threshold colour elsewhere', async () => {
    const { t, base } = await setup();
    list = [R(1, [0.25, 0.25, 0.75, 0.75])];
    const thr = (await t.run('threshold', { dark: CLEAR, light: WHITE }, { image: base })).image as ImageValue;
    const px = await t.pixels((await run(t, {}, { image: base, fx1: thr })).image as ImageValue);
    const b = await t.pixels(base);
    const th = await t.pixels(thr);
    if (OUT) {
      mkdirSync(OUT, { recursive: true });
      writeFileSync(`${OUT}/${process.env.REGION_ALPHA_TAG ?? 'run'}.png`, png(strip([b, th, px])));
    }
    let seeThrough = 0, solid = 0;
    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++) {
        const inside = x >= 16 && x < 48 && y >= 16 && y < 48;
        if (!inside) { expect(px.at(x, y)).toEqual(b.at(x, y)); continue; }
        if (th.at(x, y)[3] === 0) { seeThrough++; expect(px.at(x, y)).toEqual(b.at(x, y)); }
        else { solid++; expect(px.at(x, y)).toEqual([255, 255, 255, 255]); }
      }
    }
    expect(seeThrough).toBeGreaterThan(100);
    expect(solid).toBeGreaterThan(100);
  });

  it('half see-through effect blends half', async () => {
    const { t, base } = await setup();
    list = [R(1, [0.25, 0.25, 0.75, 0.75])];
    const half = t.solid(SIZE, SIZE, [255, 255, 255, 128]);
    const px = await t.pixels((await run(t, {}, { image: base, fx1: half })).image as ImageValue);
    const b = await t.pixels(base);
    const o = px.at(30, 30), bb = b.at(30, 30);
    for (let i = 0; i < 3; i++) expect(Math.abs(o[i] - (128 + bb[i] * (1 - 128 / 255)))).toBeLessThanOrEqual(2);
    expect(o[3]).toBe(255);
  });

  it('feathered edge blends smoothly between picture and effect', async () => {
    const { t, base } = await setup();
    list = [R(1, [0.25, 0.25, 0.75, 0.75])];
    const clear = t.solid(SIZE, SIZE, [255, 255, 255, 0]);
    const white = t.solid(SIZE, SIZE, [255, 255, 255, 255]);
    const pxClear = await t.pixels((await run(t, { feather: 12 }, { image: base, fx1: clear })).image as ImageValue);
    const b = await t.pixels(base);
    for (let x = 0; x < SIZE; x++) expect(pxClear.at(x, 32)).toEqual(b.at(x, 32));
    const pxW = await t.pixels((await run(t, { feather: 12 }, { image: base, fx1: white })).image as ImageValue);
    const edge = pxW.at(16, 32)[1];
    expect(edge).toBeGreaterThan(b.at(16, 32)[1] + 10);
    expect(edge).toBeLessThan(250);
  });

  it('an opaque effect replaces the picture exactly', async () => {
    const { t, base } = await setup();
    list = [R(1, [0.25, 0.25, 0.75, 0.75])];
    const red = t.solid(SIZE, SIZE, [255, 0, 0, 255]);
    const px = await t.pixels((await run(t, {}, { image: base, fx1: red })).image as ImageValue);
    expect(px.at(30, 30)).toEqual([255, 0, 0, 255]);
  });

  it('built-in effects: solid with half alpha lets the picture show; hide still cuts a hole', async () => {
    const { t, base } = await setup();
    list = [R(1, [0.25, 0.25, 0.75, 0.75])];
    const b = await t.pixels(base);
    const s = await t.pixels((await run(t, { fxA: 'solid', colA: [1, 1, 1, 0.5] }, { image: base })).image as ImageValue);
    expect(Math.abs(s.at(30, 30)[0] - (128 + b.at(30, 30)[0] * 0.5))).toBeLessThanOrEqual(2);
    const h = await t.pixels((await run(t, { fxA: 'hide' }, { image: base })).image as ImageValue);
    expect(h.at(30, 30)[3]).toBe(0);
  });
});
