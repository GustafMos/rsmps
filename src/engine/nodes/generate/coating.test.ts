import { expect, it } from 'vitest';
import { createGraph } from '../../graph';
import { harness } from '../../testing';
import type { Edge, GraphDoc, ImageValue, ModelValue, NodeInstance } from '../../types';
import coating from './coating.node';

const base = createGraph('t');
const proj = { ...base.project, width: 160, height: 120, loop: false };
const node = (id: string, type: string, params: Record<string, unknown> = {}): NodeInstance => ({ id, type, x: 0, y: 0, params });
const wire = (n: number, from: string, fp: string, to: string, tp: string): Edge => ({ id: `e${n}`, from: { node: from, port: fp }, to: { node: to, port: tp } });
const doc = (nodes: NodeInstance[], edges: Edge[]): GraphDoc => ({ ...base, project: proj, nodes, edges });

it('explains itself: needs a model, plain summary', () => {
  expect(coating.summary!({ howFar: 0.5, drips: 0.5 } as never, new Set())).toBe('Wire a 3D Model in');
  expect(coating.summary!({ howFar: 0.5, drips: 0.5 } as never, new Set(['model']))).toBe('Coating the top half · 6 drips');
  expect(coating.guide!.needs![0].input).toBe('model');
});

it('coats a torus: a model of one smooth part, and a picture of both', async () => {
  const t = await harness();
  const g = doc([node('o', 'object-3d', { shape: 'torus' }), node('c', 'coating', { color: [1, 0, 0, 1] })], [wire(1, 'o', 'model', 'c', 'model')]);
  const m = (await t.evalGraph(g, 'c', { port: 'model' })) as ModelValue;
  expect(m.parts).toHaveLength(1);
  expect(m.parts[0].mesh.triangleCount).toBeGreaterThan(500);
  expect(m.parts[0].shading).toBe('smooth');
  expect(m.parts[0].tint?.mode).toBe('override');
  const px = await t.pixels((await t.evalGraph(g, 'c', { port: 'image' })) as ImageValue);
  let filled = 0;
  let red = 0;
  for (let i = 0; i < px.width * px.height; i++) {
    if (px.data[i * 4 + 3] > 128) filled++;
    if (px.data[i * 4] > 150 && px.data[i * 4 + 1] < 90) red++;
  }
  expect(filled).toBeGreaterThan(600);
  expect(red).toBeGreaterThan(50);
});
