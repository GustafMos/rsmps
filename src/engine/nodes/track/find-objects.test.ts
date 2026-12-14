import { afterEach, describe, expect, it } from 'vitest';
import { setFindObjectsService, setFindObjectsLast, setShapesReadyHint, type FindObjectsOptions, type FoundObject } from '../../lib/find-objects-bridge';
import { packShape } from '../../lib/region-shape';
import { harness } from '../../testing';
import type { RegionsValue } from '../../types';
import node from './find-objects.node';

/** A diagonal outline in a 16 x 16 grid: only the lower-left triangle is the thing. */
function triangle() {
  const cells = new Uint8Array(16 * 16);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) if (x <= y) cells[y * 16 + x] = 1;
  return packShape(cells, 16, 16)!;
}
const person = (shape = false): FoundObject => ({ label: 'person', score: 0.9, box: [0.25, 0.25, 0.75, 0.75], ...(shape ? { shape: triangle() } : {}) });

afterEach(() => {
  setFindObjectsService(null);
  setFindObjectsLast("n", null);
  setShapesReadyHint(null);
});

const base = [20, 20, 20, 255] as [number, number, number, number];
const params = { sure: 0.4, lookFor: '', atMost: 20, minSize: 2 };

describe('find-objects', () => {
  it('outputs what the finder found as regions with names, boxes and shapes', async () => {
    const calls: FindObjectsOptions[] = [];
    setFindObjectsService({ open: async () => ({ provider: 'fake', detect: async (_r, _w, _h, _t, _k, o) => (calls.push(o), { objects: [person(true), { label: 'bowl', score: 0.7, box: [0.05, 0.05, 0.2, 0.2] }], withShapes: true }) }) });
    const t = await harness();
    const out = await t.run('find-objects', { ...params, lookFor: 'Person, bowls' }, { image: t.solid(64, 64, base) });
    const r = out.regions as RegionsValue;
    expect(r.items.map((x) => x.label)).toEqual(['person', 'bowl']);
    expect(r.items[0].box).toEqual([0.25, 0.25, 0.75, 0.75]);
    expect(r.items[0].shape?.w).toBe(16);
    expect(r.items[1].shape).toBeUndefined();
    expect(calls[0]).toMatchObject({ sure: 0.4, max: 20, minArea: 0.02, lookFor: ['person', 'bowl'], shapes: false });
  });

  it('with no shapes model it still gives boxes, tinted in the preview, and asks for shapes only when the model is there', async () => {
    const calls: FindObjectsOptions[] = [];
    setFindObjectsService({ open: async () => ({ provider: 'boxes', detect: async (_r, _w, _h, _t, _k, o) => (calls.push(o), { objects: [person()], withShapes: false }) }) });
    const t = await harness();
    const out = await t.run('find-objects', params, { image: t.solid(64, 64, base) });
    expect((out.regions as RegionsValue).items[0].shape).toBeUndefined();
    expect(calls[0].shapes).toBe(false);
    const px = await t.pixels(out.image as never);
    const inside = px.at(32, 32);
    const outside = px.at(2, 62);
    expect(Math.max(inside[0], inside[1], inside[2])).toBeGreaterThan(Math.max(outside[0], outside[1], outside[2]) + 10);
    setShapesReadyHint(true);
    await t.run('find-objects', params, { image: t.solid(64, 64, base) });
    expect(calls[calls.length - 1].shapes).toBe(true);
  });

  it('tints only the outline when there is one, and the mask follows it', async () => {
    setFindObjectsService({ open: async () => ({ provider: 'fake', detect: async () => ({ objects: [person(true)], withShapes: true }) }) });
    const t = await harness();
    const out = await t.run('find-objects', params, { image: t.solid(64, 64, base) });
    const px = await t.pixels(out.image as never);
    const inShape = px.at(24, 44); // lower left of the box: inside the triangle
    const inBoxOut = px.at(44, 20); // upper right of the box: outside it
    expect(inShape[0] + inShape[1] + inShape[2]).toBeGreaterThan(inBoxOut[0] + inBoxOut[1] + inBoxOut[2] + 10);
    expect(Array.from(inBoxOut.slice(0, 3))).toEqual([20, 20, 20]);
    const m = await t.pixels(out.mask as never);
    expect(m.at(24, 44)[0]).toBeGreaterThan(200);
    expect(m.at(44, 20)[0]).toBeLessThan(30);
    expect(m.at(2, 2)[0]).toBeLessThan(30);
  });

  it('finds nothing and says so when there is no finder, or nothing in the picture', async () => {
    expect(node.summary!(params as never, new Set(['image']))).toMatch(/only runs in the app/);
    expect(node.summary!(params as never, new Set())).toMatch(/Wire a video/);
    setFindObjectsService({ open: async () => ({ provider: 'fake', detect: async () => ({ objects: [], withShapes: false }) }) });
    const t = await harness();
    const out = await t.run('find-objects', params, { image: t.solid(32, 32, base) });
    expect((out.regions as RegionsValue).items).toEqual([]);
    expect(node.summary!(params as never, new Set(['image']))).toMatch(/Nothing found/);
  });

  it('says what it is doing in plain words', async () => {
    setFindObjectsService({ open: async () => ({ provider: 'fake', detect: async () => ({ objects: [person(), person()], withShapes: false }) }) });
    const t = await harness();
    await t.run('find-objects', params, { image: t.solid(32, 32, base) });
    expect(node.summary!(params as never, new Set(['image']))).toMatch(/^2 things · boxes only/);
    setFindObjectsService({ open: async () => ({ provider: 'fake', detect: async () => ({ objects: [person(true)], withShapes: true }) }) });
    await t.run('find-objects', { ...params, sure: 0.41 }, { image: t.solid(32, 32, base) });
    expect(node.summary!(params as never, new Set(['image']))).toBe('1 thing with outlines');
    setFindObjectsService({ open: async () => ({ provider: 'fake', detect: async () => ({ objects: [person()], withShapes: false, shapesFailed: true }) }) });
    await t.run('find-objects', { ...params, sure: 0.42 }, { image: t.solid(32, 32, base) });
    const line = node.summary!(params as never, new Set(['image']));
    expect(line).toMatch(/installed but could not run/);
    expect(line).not.toMatch(/Get the shapes model/);
  });

  it('while the shapes model is not pinned the guide says boxes, not outlines', () => {
    expect(node.guide!.steps.join(' ')).not.toMatch(/Get shapes model|outline/);
    expect(node.guide!.steps.length).toBeGreaterThanOrEqual(2);
  });
});
