import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { unzipSync, zipSync } from 'fflate';
import { NEDO_MODEL } from './weights-bridge';
import { PACKED_LAYOUT, PACKED_LENGTH, packedTensor, readNedoCheckpoint } from './pt';

const real = () => new Uint8Array(readFileSync('test-assets/nedo/2026-12-05.pt'));
const SIZES = [864, 96, 9216, 96, 96, 96, 9216, 96, 96, 96, 36864, 384, 36864, 96, 96, 96, 9216, 96, 288, 3, 9216, 96, 288, 3];

/** A zip shaped like the checkpoint, with a tweak. */
function fake(opts: { size?: (i: number, n: number) => number; level?: 0 | 6 } = {}): Uint8Array {
  const f: Record<string, [Uint8Array, { level: 0 | 6 }]> = {};
  SIZES.forEach((n, i) => {
    const len = (opts.size ? opts.size(i, n) : n) * 4;
    f[`archive/data/${i}`] = [new Uint8Array(len), { level: opts.level ?? 0 }];
  });
  return zipSync(f);
}

describe('NeDO checkpoint reader (T1)', () => {
  it('reads the real file: 113,574 numbers and the known check values', () => {
    const w = readNedoCheckpoint(real());
    expect(w.length).toBe(NEDO_MODEL.params);
    expect(PACKED_LENGTH).toBe(113574);
    const b19 = packedTensor('direction_head.2.bias');
    expect(Array.from(w.slice(b19.offset, b19.offset + 3))).toEqual([-0.00089467, -0.01258199, -0.00581988].map(Math.fround).map((x) => expect.closeTo(x, 7)));
    const b23 = packedTensor('scale_head.2.bias');
    expect(Array.from(w.slice(b23.offset, b23.offset + 3))).toEqual([1.0967904, 1.0851285, 1.1095958].map((x) => expect.closeTo(x, 6)));
    const b1 = packedTensor('input_encoder.0.bias');
    expect(w[b1.offset]).toBeCloseTo(0.15512972, 7);
    expect(w[b1.offset + 1]).toBeCloseTo(0.24021812, 7);
    expect(w.every(Number.isFinite)).toBe(true);
  });

  it('lays the tensors out end to end, matrices as [in][out]', () => {
    let at = 0;
    for (const t of PACKED_LAYOUT) {
      expect(t.offset).toBe(at);
      at += t.rows * t.cols;
    }
    expect(at).toBe(113574);
    const l1 = packedTensor('input_encoder.0.weight');
    expect([l1.rows, l1.cols]).toEqual([9, 96]);
    const m1 = packedTensor('blocks.0.mlp.0.weight');
    expect([m1.rows, m1.cols]).toEqual([96, 384]);
  });

  it('transposes: checkpoint element (out o, in k) lands at k * outs + o', () => {
    const file = real();
    // read the raw first matrix independently of the reader
    const raw = new Float32Array(864);
    new Uint8Array(raw.buffer).set(unzipSync(file, { filter: (f) => f.name === 'archive/data/0' })['archive/data/0']);
    const w = readNedoCheckpoint(file);
    const t = packedTensor('input_encoder.0.weight');
    for (const [o, k] of [[0, 0], [5, 3], [95, 8], [17, 1]]) expect(w[t.offset + k * 96 + o]).toBe(raw[o * 9 + k]);
  });

  it('is the same on every read', () => {
    expect(readNedoCheckpoint(real())).toEqual(readNedoCheckpoint(real()));
  });

  it('accepts a well-formed fake and refuses a truncated file', () => {
    expect(readNedoCheckpoint(fake()).length).toBe(113574);
    const f = real();
    expect(() => readNedoCheckpoint(f.slice(0, f.length - 3000))).toThrow(/NeDO/);
    expect(() => readNedoCheckpoint(new Uint8Array(0))).toThrow(/NeDO/);
    expect(() => readNedoCheckpoint(new TextEncoder().encode('not a zip at all, just some text'))).toThrow(/NeDO/);
  });

  it('refuses a zip with a wrong entry size', () => {
    expect(() => readNedoCheckpoint(fake({ size: (i, n) => (i === 10 ? n - 1 : n) }))).toThrow(/expected/);
  });

  it('refuses a compressed entry', () => {
    expect(() => readNedoCheckpoint(fake({ level: 6 }))).toThrow(/compressed/);
  });

  it('refuses a missing entry and a value that is not a number', () => {
    const f: Record<string, [Uint8Array, { level: 0 }]> = {};
    SIZES.slice(0, 23).forEach((n, i) => (f[`archive/data/${i}`] = [new Uint8Array(n * 4), { level: 0 }]));
    expect(() => readNedoCheckpoint(zipSync(f))).toThrow(/NeDO/);
    const nan = new Uint8Array(864 * 4).fill(0xff);
    const g: Record<string, [Uint8Array, { level: 0 }]> = {};
    SIZES.forEach((n, i) => (g[`archive/data/${i}`] = [i === 0 ? nan : new Uint8Array(n * 4), { level: 0 }]));
    expect(() => readNedoCheckpoint(zipSync(g))).toThrow(/not a number/);
  });
});
