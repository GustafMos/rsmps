import { describe, expect, it } from 'vitest';
import { createGraph } from '../../graph';
import { harness } from '../../testing';
import type { Edge, GraphDoc, ImageValue, ModelValue, NodeInstance } from '../../types';
import part from './model-part.node';

const base = createGraph('t');
const proj = { ...base.project, width: 128, height: 96 };
const node = (id: string, type: string, params: Record<string, unknown> = {}): NodeInstance => ({ id, type, x: 0, y: 0, params });
const wire = (n: number, from: string, fp: string, to: string, tp: string): Edge => ({ id: `e${n}`, from: { node: from, port: fp }, to: { node: to, port: tp } });
// six cubes round a loop = one 3D Model with six parts
const ring = [node('p', 'path-3d', { shape: 'circle', size: 3 }), node('o', 'object-3d', { shape: 'cube' }), node('c', 'copies-path', { count: 6, copySize: 0.5 })];
const ringEdges = [wire(1, 'p', 'path', 'c', 'path'), wire(2, 'o', 'model', 'c', 'model')];
const whole: GraphDoc = { ...base, project: proj, nodes: [...ring, node('s', 'scene-3d')], edges: [...ringEdges, wire(3, 'c', 'model', 's', 'models')] };
const split = (mp: Record<string, unknown> = {}): GraphDoc => ({
  ...base,
  project: proj,
  nodes: [...ring, node('m', 'model-part', { part: 2, ...mp }), node('s', 'scene-3d')],
  edges: [...ringEdges, wire(3, 'c', 'model', 'm', 'model'), wire(4, 'm', 'part', 's', 'models'), wire(5, 'm', 'rest', 's', 'models')],
});
const pixels = async (g: GraphDoc) => {
  const t = await harness();
  return (await t.pixels((await t.evalGraph(g, 's', { port: 'image', seconds: 0 })) as ImageValue)).data;
};
const diff = (a: Uint8ClampedArray, b: Uint8ClampedArray) => {
  let n = 0;
  for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) > 2) n++;
  return n;
};

describe('model-part', () => {
  it('has a guide and says what it is missing', () => {
    expect(part.guide!.needs!.map((n) => n.input)).toEqual(['model']);
    expect(part.summary!({ part: 2 } as never, new Set())).toBe('Wire a 3D Model in');
    expect(part.summary!({ part: 2 } as never, new Set(['model']))).toMatch(/^Part 2/);
  });

  it('Part has one part and Rest has the others', async () => {
    const t = await harness();
    const m = (await t.evalGraph(split(), 'm', { port: 'part' })) as ModelValue;
    const r = (await t.evalGraph(split(), 'm', { port: 'rest' })) as ModelValue;
    expect(m.parts).toHaveLength(1);
    expect(r.parts).toHaveLength(5);
    const all = (await t.evalGraph(whole, 'c', { port: 'model' })) as ModelValue;
    expect(m.parts[0].matrix).toEqual(all.parts[1].matrix); // no offset: untouched
  });

  it('Part + Rest draw the same picture as the whole model', async () => {
    expect(diff(await pixels(split()), await pixels(whole))).toBe(0);
  });

  it('a Part past the last one picks the last', async () => {
    const t = await harness();
    const m = (await t.evalGraph(split({ part: 99 }), 'm', { port: 'part' })) as ModelValue;
    const all = (await t.evalGraph(whole, 'c', { port: 'model' })) as ModelValue;
    expect(m.parts[0].matrix).toEqual(all.parts[5].matrix);
  });

  it('the offset moves only that part', async () => {
    const t = await harness();
    const all = (await t.evalGraph(whole, 'c', { port: 'model' })) as ModelValue;
    const g = split({ posX: 1.5, rotY: 90, objectScale: 2 });
    const m = (await t.evalGraph(g, 'm', { port: 'part' })) as ModelValue;
    const r = (await t.evalGraph(g, 'm', { port: 'rest' })) as ModelValue;
    expect(m.parts[0].matrix).not.toEqual(all.parts[1].matrix);
    expect(m.parts[0].matrix[12] - all.parts[1].matrix[12]).toBeGreaterThan(0.5);
    expect(r.parts.map((q) => q.matrix)).toEqual(all.parts.filter((_, i) => i !== 1).map((q) => q.matrix));
    expect(diff(await pixels(g), await pixels(whole))).toBeGreaterThan(20);
  });
});
