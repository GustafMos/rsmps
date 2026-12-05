import { writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { deflateSync } from 'node:zlib';
import { createGraph } from '../../graph';
import { harness } from '../../testing';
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
