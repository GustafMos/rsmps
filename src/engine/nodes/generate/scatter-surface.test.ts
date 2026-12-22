import { writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { deflateSync } from 'node:zlib';
import { createGraph } from '../../graph';
import { harness } from '../../testing';
import { SCATTER_DEFAULTS, scatterOnSurface, sprinkleThing, surfaceTriangles } from '../../lib/scatter-surface';
import type { Edge, GraphDoc, ImageValue, ModelValue } from '../../types';

const mk = (width: number, height: number): GraphDoc => {
  const g = createGraph('t');
  const nodes: [string, string, Record<string, unknown>][] = [['o', 'object-3d', { shape: 'torus' }], ['s', 'scatter-surface', {}]];
  const edges: [string, string, string, string][] = [['o', 'model', 's', 'surface']];
  return {
    ...g,
    project: { ...g.project, width, height, duration: 4, loop: true },
    nodes: nodes.map(([id, type, params], i) => ({ id, type, x: i * 100, y: 0, params })),
    edges: edges.map(([a, ap, b, bp], i): Edge => ({ id: `e${i}`, from: { node: a, port: ap }, to: { node: b, port: bp } })),
  };
};

function png(w: number, h: number, d: Uint8ClampedArray): Buffer {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 4 + 1)] = 0; Buffer.from(d.buffer, d.byteOffset + y * w * 4, w * 4).copy(raw, y * (w * 4 + 1) + 1); }
  const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b: Buffer) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (t: string, b: Buffer) => { const l = Buffer.alloc(4); l.writeUInt32BE(b.length); const tb = Buffer.concat([Buffer.from(t), b]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(tb)); return Buffer.concat([l, tb, c]); };
  const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

describe('scatter-surface node', () => {
  it('draws a torus with sprinkles and outputs the copies as a model', { timeout: 180_000 }, async () => {
    const t = await harness();
    const g = mk(960, 600);
    const model = (await t.evalGraph(g, 's', { port: 'model' })) as ModelValue;
    expect(model.parts).toHaveLength(1);
    expect(model.parts[0].mesh.hasColors).toBe(true);
    const img = (await t.evalGraph(g, 's', { port: 'image' })) as ImageValue;
    const px = await t.pixels(img);
    let lit = 0;
    for (let i = 3; i < px.data.length; i += 4) if (px.data[i] > 0) lit++;
    expect(lit).toBeGreaterThan(1000);
    if (process.env.SCATTER_PNG) writeFileSync(process.env.SCATTER_PNG, png(px.width, px.height, px.data));
  });
});

it('object, lumps, coating, sprinkles: all turn together, without rebuilding', { timeout: 180_000 }, async () => {
  const t = await harness();
  let lastGraph: GraphDoc | undefined;
  const run = async (rotX: number, up: 'model' | 'world' = 'model') => {
    const base = createGraph('t');
    const nodes: [string, string, Record<string, unknown>][] = [
      ['o', 'object-3d', { shape: 'torus', rotX, rotY: 0, rotZ: 0 }], ['l', 'lumpy-3d', { amount: 0.04 }],
      ['c', 'coating', { up }], ['s', 'scatter-surface', { up, onlyOnTop: 0.75, count: 200 }],
    ];
    const g: GraphDoc = {
      ...base,
      nodes: nodes.map(([id, type, params], i) => ({ id, type, x: i * 100, y: 0, params })),
      edges: ['o>l.model', 'l>c.model', 'c>s.surface'].map((e, i) => {
        const [a, b] = e.split('>'), [to, port] = b.split('.');
        return { id: `e${i}`, from: { node: a, port: 'model' }, to: { node: to, port } };
      }),
    };
    lastGraph = g;
    return ((await t.evalGraph(g, 's', { port: 'model' })) as ModelValue).parts[0];
  };
  const world = (p: ModelValue['parts'][number], m = p.matrix) => {
    const P = p.mesh.positions;
    return Array.from(P, (_, i) => { const k = i % 3, j = i - k; return m[k] * P[j] + m[4 + k] * P[j + 1] + m[8 + k] * P[j + 2] + m[12 + k]; });
  };
  const meanY = (v: number[]) => v.reduce((a, x, i) => (i % 3 === 1 ? a + x : a), 0) / (v.length / 3);
  const still = await run(0);
  for (const deg of [90, 180]) {
    const turned = await run(deg);
    expect(turned.mesh).toBe(still.mesh);
    const c = Math.cos((deg * Math.PI) / 180), s = Math.sin((deg * Math.PI) / 180);
    const want = world(still, [1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]);
    world(turned).forEach((v, i) => expect(Math.abs(v - want[i])).toBeLessThan(1e-4));
  }
  expect(meanY(world(await run(180)))).toBeLessThan(0);
  const up = await run(180, 'world');
  expect(meanY(world(up))).toBeGreaterThan(0);
  // "Straight up" is the old way: the lib on the coat's parts as they are
  const coat = (await t.evalGraph(lastGraph!, 'c', { port: 'model' })) as ModelValue;
  const old = scatterOnSurface(surfaceTriangles(coat.parts), sprinkleThing(), null, { ...SCATTER_DEFAULTS, onlyOnTop: 0.75, count: 200 }).model!;
  expect(Array.from(up.mesh.positions)).toEqual(Array.from(old.positions));
});
