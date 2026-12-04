import { expect, it } from 'vitest';
import { harness } from '../../testing';

const proj = { width: 64, height: 64, lengthMode: 'absolute' as const };
const A = { node: 'shape', params: { kind: 'rectangle', x: 0.375, y: 0.5, width: 0.5, height: 0.5, cornerRadius: 0, fill: [1, 0, 0, 1] } }; // x 8..40
const B = { node: 'shape', params: { kind: 'rectangle', x: 0.625, y: 0.5, width: 0.5, height: 0.5, cornerRadius: 0, fill: [0, 0, 1, 1] } }; // x 24..56

async function run(op: string, withB = true) {
  const t = await harness();
  const out = await t.run('combine-shapes', { op }, withB ? { a: A, b: B } : { a: A }, { project: proj });
  return t.pixels(out.image as never);
}

it('cut removes where B is', async () => {
  const px = await run('cut');
  expect(px.at(16, 32)).toEqual([255, 0, 0, 255]);
  expect(px.at(32, 32)[3]).toBe(0);
  expect(px.at(48, 32)[3]).toBe(0);
});
it('join covers both, B on top', async () => {
  const px = await run('join');
  expect(px.at(16, 32)).toEqual([255, 0, 0, 255]);
  expect(px.at(32, 32)).toEqual([0, 0, 255, 255]);
  expect(px.at(48, 32)).toEqual([0, 0, 255, 255]);
  expect(px.at(2, 2)[3]).toBe(0);
});
it('overlap keeps only the shared part, in A colour', async () => {
  const px = await run('overlap');
  expect(px.at(16, 32)[3]).toBe(0);
  expect(px.at(32, 32)).toEqual([255, 0, 0, 255]);
  expect(px.at(48, 32)[3]).toBe(0);
});
it('exclude keeps both outsides, drops the overlap', async () => {
  const px = await run('exclude');
  expect(px.at(16, 32)).toEqual([255, 0, 0, 255]);
  expect(px.at(32, 32)[3]).toBe(0);
  expect(px.at(48, 32)).toEqual([0, 0, 255, 255]);
});
it('passes A through without B', async () => {
  const px = await run('cut', false);
  expect(px.at(32, 32)).toEqual([255, 0, 0, 255]);
});
