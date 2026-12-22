import { expect, it } from 'vitest';
import { createGraph } from '../../graph';
import { harness } from '../../testing';
import type { Edge, GraphDoc, ImageValue, ModelValue, NodeInstance } from '../../types';
import coating from './coating.node';
import { coatModel } from '../../lib/coating';
import { frameFor } from '../../lib/model-frame';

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

const defaults = { howFar: 0.5, thickness: 0.04, wavy: 0.5, drips: 0.5, seed: 1, roundness: 0.6, detail: 0.5 };

/** Every vertex of the part, through `m` if given, else through the part's own matrix. */
function placed(part: ModelValue['parts'][number], m: number[] = part.matrix): number[] {
  const P = part.mesh.positions;
  const out: number[] = [];
  for (let i = 0; i < P.length; i += 3) for (let k = 0; k < 3; k++) out.push(m[k] * P[i] + m[4 + k] * P[i + 1] + m[8 + k] * P[i + 2] + m[12 + k]);
  return out;
}
const meanY = (v: number[]) => v.reduce((s, x, i) => (i % 3 === 1 ? s + x : s), 0) / (v.length / 3);

async function donut() {
  const t = await harness();
  return async (turn: Record<string, unknown>, up: 'model' | 'world' = 'model') => {
    const g = doc(
      [node('o', 'object-3d', { shape: 'torus', rotX: 0, rotY: 0, rotZ: 0, ...turn }), node('c', 'coating', { up })],
      [wire(1, 'o', 'model', 'c', 'model')],
    );
    const o = (await t.evalGraph(g, 'o', { port: 'model' })) as ModelValue;
    const c = (await t.evalGraph(g, 'c', { port: 'model' })) as ModelValue;
    return { object: o.parts[0], coat: c.parts[0] };
  };
}

it('turns with the model, and keeps the very same mesh', async () => {
  const run = await donut();
  const still = await run({});
  expect(still.object.matrix.every((v, i) => Math.abs(v - (i % 5 === 0 ? 1 : 0)) < 1e-9)).toBe(true);
  const turn = { rotX: 70, rotY: 30, rotZ: -40 };
  const turned = await run(turn);
  expect(turned.coat.mesh).toBe(still.coat.mesh);
  const want = placed(still.coat, turned.object.matrix);
  placed(turned.coat).forEach((v, i) => expect(Math.abs(v - want[i])).toBeLessThan(1e-4));
  const grown = await run({ ...turn, objectScale: 2, posX: 1 });
  expect(grown.coat.mesh).toBe(still.coat.mesh);
  const flipped = await run({ rotX: 180 });
  expect(meanY(placed(flipped.coat))).toBeLessThan(0);
  expect(meanY(placed(still.coat))).toBeGreaterThan(0);
});

it('Top is "Straight up" is the old way: built in the scene, always on top', async () => {
  const run = await donut();
  const r = await run({ rotX: 180 }, 'world');
  const old = coatModel([r.object], defaults).mesh!;
  expect(Array.from(r.coat.mesh.positions)).toEqual(Array.from(old.positions));
  expect(r.coat.matrix).toEqual([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  expect(meanY(placed(r.coat))).toBeGreaterThan(0);
});

it('parts turned differently have no own top: the coat falls back to straight up', async () => {
  const run = await donut();
  const { object } = await run({});
  const other = mul4([1, 0, 0, 0, 0, 0, 1, 0, 0, -1, 0, 0, 3, 0, 0, 1], object.matrix);
  const src: ModelValue = { kind: 'model', parts: [object, { ...object, matrix: other }] };
  const f = frameFor(src.parts, 'model');
  expect(f.local).toBe(src.parts);
  expect(coatModel(f.local, defaults).mesh!.positions).toEqual(coatModel(src.parts, defaults).mesh!.positions);
});

/** Column-major 4x4 a * b. */
function mul4(a: number[], b: number[]): number[] {
  return Array.from({ length: 16 }, (_, i) => [0, 1, 2, 3].reduce((s, k) => s + a[k * 4 + (i % 4)] * b[i - (i % 4) + k], 0));
}
