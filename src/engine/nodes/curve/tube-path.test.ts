import { describe, expect, it } from 'vitest';
import { createGraph } from '../../graph';
import { harness } from '../../testing';
import type { Edge, GraphDoc, ImageValue, ModelValue, NodeInstance } from '../../types';
import tube from './tube-path.node';

const W = 128;
const HT = 96;
const base = createGraph('t');
const proj = { ...base.project, width: W, height: HT, loop: false };
const node = (id: string, type: string, params: Record<string, unknown> = {}): NodeInstance => ({ id, type, x: 0, y: 0, params });
const wire = (n: number, from: string, fp: string, to: string, tp: string): Edge => ({ id: `e${n}`, from: { node: from, port: fp }, to: { node: to, port: tp } });
const doc = (tubeParams: Record<string, unknown> = {}, shape: Record<string, unknown> = { shape: 'spiral', size: 3, height: 2, turns: 2 }): GraphDoc => ({
  ...base,
  project: proj,
  nodes: [node('p', 'path-3d', shape), node('t', 'tube-path', tubeParams)],
  edges: [wire(1, 'p', 'path', 't', 'path')],
});
const lit = (px: { data: Uint8ClampedArray; width: number; height: number }) => {
  let n = 0;
  for (let i = 0; i < px.width * px.height; i++) if (px.data[i * 4 + 3] > 128) n++;
  return n;
};

describe('tube-path', () => {
  it('is a plain-words node: needs a path, says so in its summary, has a guide', () => {
    expect(tube.title).toBe('Tube Along Path');
    expect(tube.category).toBe('curve');
    expect(tube.inputs.path).toMatchObject({ type: 'path', required: true });
    expect(tube.guide!.needs![0].input).toBe('path');
    expect(tube.guide!.steps.length).toBeLessThanOrEqual(4);
    expect(tube.summary!({ profile: 'round', radius: 0.1, grow: 1, taper: 1 } as never, new Set())).toBe('Wire a path into Path');
    expect(tube.summary!({ profile: 'ribbon', radius: 0.1, grow: 0.5, taper: 1 } as never, new Set(['path']))).toMatch(/Flat ribbon.*50% drawn/);
    expect(tube.optionalOutputs).toEqual(['model']);
  });

  it('draws the tube at once, in the colour, and nothing outside the frame edge', async () => {
    const t = await harness();
    const px = await t.pixels((await t.evalGraph(doc({ color: [1, 0, 0, 1], flat: true }), 't', { port: 'image' })) as ImageValue);
    expect(lit(px)).toBeGreaterThan(300);
    // flat red: any covered pixel is red (not lit grey)
    let reds = 0;
    for (let i = 0; i < px.width * px.height; i++) if (px.data[i * 4 + 3] > 250 && px.data[i * 4] > 240 && px.data[i * 4 + 1] < 10) reds++;
    expect(reds).toBeGreaterThan(200);
    expect(px.at(0, 0)[3]).toBe(0);
  });

  it('How much of it draws the tube on, in a steady frame (the camera does not zoom while it grows)', async () => {
    const t = await harness();
    const at = async (grow: number) => t.pixels((await t.evalGraph(doc({ grow, radius: 0.15 }), 't', { port: 'image' })) as ImageValue);
    const none = await at(0);
    const part = await at(0.4);
    const full = await at(1);
    expect(lit(none)).toBe(0);
    expect(lit(part)).toBeGreaterThan(50);
    expect(lit(part)).toBeLessThan(lit(full) * 0.8);
    // everything the part draws is also drawn by the full tube (same camera): the part sits inside the whole
    let outside = 0;
    for (let i = 0; i < full.width * full.height; i++) if (part.data[i * 4 + 3] > 200 && full.data[i * 4 + 3] < 40) outside++;
    expect(outside).toBeLessThan(lit(part) * 0.12);
  });

  it('the 3D Model output is the same mesh, only built when wired, and works with a closed loop', async () => {
    const t = await harness();
    const g: GraphDoc = { ...doc({}, { shape: 'circle', size: 3 }), nodes: [node('p', 'path-3d', { shape: 'circle', size: 3 }), node('t', 'tube-path', { radius: 0.2 })] };
    const m = (await t.evalGraph(g, 't', { port: 'model' })) as ModelValue;
    expect(m.kind).toBe('model');
    expect(m.parts).toHaveLength(1);
    expect(m.parts[0].mesh.triangleCount).toBeGreaterThan(200);
    expect(m.parts[0].mesh.bounds.max[0]).toBeCloseTo(1.7, 1);
    expect(m.parts[0].matrix).toHaveLength(16);
  });

  it('thickness: a thicker tube covers more of the picture', async () => {
    const t = await harness();
    const at = async (radius: number) => lit(await t.pixels((await t.evalGraph(doc({ radius }), 't', { port: 'image' })) as ImageValue));
    expect(await at(0.3)).toBeGreaterThan((await at(0.08)) * 1.5);
  });
});
