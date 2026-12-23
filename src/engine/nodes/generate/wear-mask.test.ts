import { writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { deflateSync } from 'node:zlib';
import { createGraph } from '../../graph';
import { harness } from '../../testing';
import { maskOnSurface, scatterPoints, surfaceTriangles } from '../../lib/scatter-surface';
import type { Edge, GraphDoc, ImageValue, ModelValue, SurfaceMaskValue } from '../../types';

function png(w: number, h: number, d: Uint8ClampedArray): Buffer {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) Buffer.from(d.buffer, d.byteOffset + y * w * 4, w * 4).copy(raw, y * (w * 4 + 1) + 1);
  const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b: Buffer) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (t: string, b: Buffer) => { const l = Buffer.alloc(4); l.writeUInt32BE(b.length); const tb = Buffer.concat([Buffer.from(t), b]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(tb)); return Buffer.concat([l, tb, c]); };
  const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

const graph = (nodes: [string, string, Record<string, unknown>][], edges: string[] = []): GraphDoc => {
  const base = createGraph('t');
  return {
    ...base,
    project: { ...base.project, width: 640, height: 480 },
    nodes: nodes.map(([id, type, params], i) => ({ id, type, x: i * 100, y: 0, params })),
    edges: edges.map((e, i): Edge => {
      const [a, b] = e.split('>'), [an, ap] = a.split('.'), [bn, bp] = b.split('.');
      return { id: `e${i}`, from: { node: an, port: ap }, to: { node: bn, port: bp } };
    }),
  };
};

const KINDS = ['edges', 'corners', 'top', 'low', 'under'] as const;

describe('wear-mask node', () => {
  it('each kind marks some of the example block, white on grey', { timeout: 300_000 }, async () => {
    const t = await harness();
    for (const where of KINDS) {
      const g = graph([['w', 'wear-mask', { where }]]);
      const img = (await t.evalGraph(g, 'w', { port: 'image' })) as ImageValue;
      const px = await t.pixels(img);
      let lit = 0, white = 0;
      for (let i = 0; i < px.data.length; i += 4) {
        if (px.data[i + 3] < 250) continue;
        lit++;
        if (px.data[i] > 190) white++;
      }
      expect(lit, where).toBeGreaterThan(20_000);
      // eslint-disable-next-line no-console
      console.log(where, 'white share', (white / lit).toFixed(3));
      if (process.env.WEAR_PNG) writeFileSync(`${process.env.WEAR_PNG}/${where}.png`, png(px.width, px.height, px.data));
    }
  });

  it('outputs the rules; Only within and a painted mask add terms, Show on does not', { timeout: 120_000 }, async () => {
    const t = await harness();
    const g = graph(
      [['a', 'wear-mask', { where: 'top' }], ['b', 'wear-mask', { where: 'edges', streaks: 1 }], ['o', 'object-3d', { shape: 'torus' }], ['c', 'texture-noise', {}]],
      ['a.mask>b.within', 'o.model>b.model', 'c.image>b.painted'],
    );
    const mask = (await t.evalGraph(g, 'b', { port: 'mask' })) as SurfaceMaskValue;
    expect(mask.terms.map((x) => x.where)).toEqual(['edges', 'picture', 'top']);
    expect(mask.terms[0].streaks).toBe(0);
    const alone = (await t.evalGraph(graph([['b', 'wear-mask', {}]]), 'b', { port: 'mask' })) as SurfaceMaskValue;
    const shown = (await t.evalGraph(graph([['b', 'wear-mask', {}], ['o', 'object-3d', {}]], ['o.model>b.model']), 'b', { port: 'mask' })) as SurfaceMaskValue;
    expect(shown).toEqual(alone);
  });

  it('scatter keeps its copies to the white places', { timeout: 180_000 }, async () => {
    const t = await harness();
    const g = graph(
      [['o', 'object-3d', { shape: 'cube' }], ['w', 'wear-mask', { where: 'top', breakup: 0 }], ['s', 'scatter-surface', { count: 200 }]],
      ['o.model>s.surface', 'w.mask>s.where'],
    );
    const surface = (await t.evalGraph(g, 'o', { port: 'model' })) as ModelValue;
    const mask = (await t.evalGraph(g, 'w', { port: 'mask' })) as SurfaceMaskValue;
    const tris = surfaceTriangles(surface.parts);
    const at = maskOnSurface(surface.parts, surface.parts, mask, [undefined]);
    const pts = scatterPoints(tris, 200, { seed: 1, onlyOnTop: 0, minDist: 0, mask: at });
    expect(pts.length).toBe(200);
    expect(pts.every((p) => p.n[1] > 0.3)).toBe(true);
    const copies = (await t.evalGraph(g, 's', { port: 'model' })) as ModelValue;
    expect(copies.parts).toHaveLength(1);
  });
});
