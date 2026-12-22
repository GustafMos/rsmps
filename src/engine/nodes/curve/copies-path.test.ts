import { describe, expect, it } from 'vitest';
import { createGraph } from '../../graph';
import { harness } from '../../testing';
import type { Edge, GraphDoc, ImageValue, ModelValue, NodeInstance } from '../../types';
import copies from './copies-path.node';

const W = 128;
const HT = 96;
const base = createGraph('t');
const proj = { ...base.project, width: W, height: HT, loop: true, duration: 4 };
const node = (id: string, type: string, params: Record<string, unknown> = {}): NodeInstance => ({ id, type, x: 0, y: 0, params });
const wire = (n: number, from: string, fp: string, to: string, tp: string): Edge => ({ id: `e${n}`, from: { node: from, port: fp }, to: { node: to, port: tp } });
const doc = (cp: Record<string, unknown> = {}, wired = true): GraphDoc => ({
  ...base,
  project: proj,
  nodes: [node('p', 'path-3d', { shape: 'circle', size: 3 }), node('o', 'object-3d', { shape: 'cube' }), node('c', 'copies-path', cp)],
  edges: wired ? [wire(1, 'p', 'path', 'c', 'path'), wire(2, 'o', 'model', 'c', 'model')] : [],
});
const lit = (px: { data: Uint8ClampedArray; width: number; height: number }) => {
  let n = 0;
  for (let i = 0; i < px.width * px.height; i++) if (px.data[i * 4 + 3] > 128) n++;
  return n;
};
const image = async (g: GraphDoc, seconds = 0) => {
  const t = await harness();
  return t.pixels((await t.evalGraph(g, 'c', { port: 'image', seconds })) as ImageValue);
};

describe('copies-path', () => {
  it('says what it is missing, and has a guide', () => {
    expect(copies.inputs.path).toMatchObject({ type: 'path', required: true });
    expect(copies.inputs.model).toMatchObject({ type: 'model', required: true });
    expect(copies.guide!.needs!.map((n) => n.input)).toEqual(['path', 'model']);
    expect(copies.summary!({} as never, new Set())).toBe('Wire a path into Path');
    expect(copies.summary!({} as never, new Set(['path']))).toMatch(/Wire a 3D Model \(e\.g\. from a 3D Object/);
    expect(copies.summary!({ count: 8, align: true, laps: 0, slide: 0 } as never, new Set(['path', 'model']))).toBe('8 copies · facing along');
    expect(copies.optionalOutputs).toEqual(['model']);
  });

  it('puts count copies of the model round the loop (the model output has one part per copy, all the same mesh)', async () => {
    const t = await harness();
    const m = (await t.evalGraph(doc({ count: 6, copySize: 0.5 }), 'c', { port: 'model' })) as ModelValue;
    expect(m.parts).toHaveLength(6);
    expect(new Set(m.parts.map((q) => q.mesh)).size).toBe(1); // one mesh, uploaded once
    // each copy is centred on the loop of radius 1.5
    for (const q of m.parts) expect(Math.hypot(q.matrix[12], q.matrix[14])).toBeCloseTo(1.5, 1);
    // each copy is 0.5 across (the cube is fitted to Size)
    expect(Math.hypot(m.parts[0].matrix[0], m.parts[0].matrix[1], m.parts[0].matrix[2]) * 1.1).toBeGreaterThan(0.3);
  });

  it('names the copies after what is copied: Cube 1, Cube 2 ...', async () => {
    const t = await harness();
    const m = (await t.evalGraph(doc({ count: 3 }), 'c', { port: 'model' })) as ModelValue;
    expect(m.parts.map((q) => q.name)).toEqual(['Cube 1', 'Cube 2', 'Cube 3']);
  });

  it('draws them at once; more copies cover more of the picture; Size at the end shrinks the far ones', async () => {
    const few = lit(await image(doc({ count: 3, copySize: 0.6 })));
    const many = lit(await image(doc({ count: 12, copySize: 0.6 })));
    expect(few).toBeGreaterThan(100);
    expect(many).toBeGreaterThan(few * 1.5);
    const shrink = lit(await image(doc({ count: 12, copySize: 0.6, scaleEnd: 0.2 })));
    expect(shrink).toBeLessThan(many * 0.8);
  });

  it('Laps per loop slides them round and the loop closes exactly: the end of the loop is the start; half way differs', async () => {
    const a = await image(doc({ count: 5, laps: 1, copySize: 0.7 }), 0);
    const half = await image(doc({ count: 5, laps: 1, copySize: 0.7 }), 2.001);
    const end = await image(doc({ count: 5, laps: 1, copySize: 0.7 }), 3.999);
    const diff = (x: typeof a, y: typeof a) => { let d = 0; for (let i = 0; i < x.data.length; i++) d += Math.abs(x.data[i] - y.data[i]); return d; };
    expect(diff(a, half)).toBeGreaterThan(diff(a, end) * 3);
  });

  it('Face along it off keeps every copy unturned', async () => {
    const t = await harness();
    const m = (await t.evalGraph(doc({ count: 4, align: false, copySize: 0.5 }), 'c', { port: 'model' })) as ModelValue;
    // unturned: every copy has the same rotation (the cube's own), only the place differs
    const dir = (q: number[]) => { const l = Math.hypot(q[8], q[9], q[10]); return [q[8] / l, q[9] / l, q[10] / l]; };
    dir(m.parts[1].matrix).forEach((v, k) => expect(dir(m.parts[2].matrix)[k]).toBeCloseTo(v, 4));
    const turned = (await t.evalGraph(doc({ count: 4, align: true, copySize: 0.5 }), 'c', { port: 'model' })) as ModelValue;
    expect(dir(turned.parts[1].matrix)[0]).not.toBeCloseTo(dir(turned.parts[2].matrix)[0], 2);
  });
});
