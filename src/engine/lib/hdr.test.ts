import { expect, it } from 'vitest';
import { HdrError, parseHdr } from './hdr';

const head = (w: number, h: number, extra = '') => new TextEncoder().encode(`#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n${extra}\n-Y ${h} +X ${w}\n`);
const cat = (...a: Uint8Array[]) => {
  const out = new Uint8Array(a.reduce((n, x) => n + x.length, 0));
  let o = 0;
  for (const x of a) {
    out.set(x, o);
    o += x.length;
  }
  return out;
};

it('reads flat pixels: 128/129 mantissa with exponent 129 is 1.0 / ~1.0, exponent 0 is black', () => {
  const px = new Uint8Array([128, 64, 0, 129, 0, 0, 0, 0]); // (1.0, 0.5, 0) and black
  const img = parseHdr(cat(head(2, 1), px));
  expect(img.width).toBe(2);
  expect(img.height).toBe(1);
  expect(img.data[0]).toBeCloseTo(1, 5);
  expect(img.data[1]).toBeCloseTo(0.5, 5);
  expect(img.data[2]).toBe(0);
  expect(img.data[3]).toBe(1);
  expect(img.data[4]).toBe(0);
});

it('reads run-length encoded lines (a run and a literal stretch per channel)', () => {
  const w = 10;
  const body: number[] = [2, 2, 0, w];
  // R: run of 10 x 128; G: literal 10 values; B: run of 4 + literal 6; E: run of 10 x 129
  body.push(128 + w, 128);
  body.push(w, ...Array.from({ length: w }, (_, i) => i * 10));
  body.push(128 + 4, 7, 6, 1, 2, 3, 4, 5, 6);
  body.push(128 + w, 129);
  const img = parseHdr(cat(head(w, 1), new Uint8Array(body)));
  for (let x = 0; x < w; x++) {
    expect(img.data[x * 4]).toBeCloseTo(1, 5);
    expect(img.data[x * 4 + 1]).toBeCloseTo((x * 10) / 128, 5);
  }
  expect(img.data[0 * 4 + 2]).toBeCloseTo(7 / 128, 5);
  expect(img.data[3 * 4 + 2]).toBeCloseTo(7 / 128, 5);
  expect(img.data[4 * 4 + 2]).toBeCloseTo(1 / 128, 5);
  expect(img.data[9 * 4 + 2]).toBeCloseTo(6 / 128, 5);
});

it('rejects pictures that are not .hdr or are cut short', () => {
  expect(() => parseHdr(new TextEncoder().encode('P6\n1 1\n255\n'))).toThrow(HdrError);
  expect(() => parseHdr(cat(head(4, 2), new Uint8Array(8)))).toThrow(/cut short/);
});
