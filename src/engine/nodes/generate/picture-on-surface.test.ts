import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { createGraph } from '../../graph';
import { harness } from '../../testing';
import type { Edge, GraphDoc, ImageValue, ModelValue } from '../../types';

function png(w: number, h: number, d: Uint8ClampedArray): Buffer {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 4 + 1)] = 0; Buffer.from(d.buffer, d.byteOffset + y * w * 4, w * 4).copy(raw, y * (w * 4 + 1) + 1); }
  const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b: Buffer) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (t: string, b: Buffer) => { const l = Buffer.alloc(4); l.writeUInt32BE(b.length); const tb = Buffer.concat([Buffer.from(t), b]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(tb)); return Buffer.concat([l, tb, c]); };
  const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

const mk = (params: Record<string, unknown>, obj: Record<string, unknown> = { shape: 'sphere' }, pic: [string, Record<string, unknown>] = ['shape', { kind: 'star', fill: [0, 0.2, 1, 1] }]): GraphDoc => {
  const g = createGraph('t');
  const nodes: [string, string, Record<string, unknown>][] = [
    ['o', 'object-3d', obj],
    ['sh', pic[0], pic[1]],
    ['p', 'picture-on-surface', params],
  ];
  const edges: [string, string, string, string][] = [['o', 'model', 'p', 'surface'], ['sh', 'image', 'p', 'picture']];
  return {
    ...g,
    project: { ...g.project, width: 400, height: 400, duration: 4, loop: true },
    nodes: nodes.map(([id, type, p], i) => ({ id, type, x: i * 100, y: 0, params: p })),
    edges: edges.map(([a, ap, b, bp], i): Edge => ({ id: `e${i}`, from: { node: a, port: ap }, to: { node: b, port: bp } })),
  };
};

describe('picture-on-surface node', () => {
  it('draws the picture colour on the surface', { timeout: 180_000 }, async () => {
    const t = await harness();
    const g = mk({ size: 0.8 });
    const model = (await t.evalGraph(g, 'p', { port: 'model' })) as ModelValue;
    expect(model.parts).toHaveLength(1);
    const img = (await t.evalGraph(g, 'p', { port: 'image' })) as ImageValue;
    const px = await t.pixels(img);
    let blue = 0;
    for (let i = 0; i < px.data.length; i += 4) if (px.data[i + 2] > 150 && px.data[i] < 80 && px.data[i + 3] > 200) blue++;
    expect(blue).toBeGreaterThan(300);
  });

  /** Mean normal of the sticker in the scene, and the mesh it is made of. */
  const facing = async (t: Awaited<ReturnType<typeof harness>>, params: Record<string, unknown>, rotY: number) => {
    const m = (await t.evalGraph(mk({ around: 0, height: 0.5, size: 0.4, ...params }, { shape: 'sphere', rotX: 0, rotY, rotZ: 0 }), 'p', { port: 'model' })) as ModelValue;
    const { mesh, matrix: k } = m.parts[0];
    const n = [0, 0, 0];
    for (let i = 0; i < mesh.normals.length; i += 3) for (let r = 0; r < 3; r++) n[r] += k[r] * mesh.normals[i] + k[4 + r] * mesh.normals[i + 1] + k[8 + r] * mesh.normals[i + 2];
    const l = Math.hypot(...n);
    return n.map((v) => v / l);
  };

  it('a new sticker turns with the model; one saved before the setting stays where it was', async () => {
    const t = await harness();
    // within about 14 degrees: a sticker sits on the nearest triangle, not on the exact spot
    const near = (a: number[], b: number[]) => expect(a[0] * b[0] + a[1] * b[1] + a[2] * b[2]).toBeGreaterThan(0.97);
    const front = await facing(t, { up: 'model' }, 0);
    near(front, [0, 0, -1]);
    const turned = await facing(t, { up: 'model' }, 90);
    expect(Math.abs(turned[0])).toBeGreaterThan(0.95); // a quarter turn: the sticker went to the side
    near(await facing(t, { up: 'world' }, 90), front);
    near(await facing(t, {}, 90), front); // no value stored = an old project
  });

  it.runIf(process.env.DECAL_PNG)('writes showcase pictures', { timeout: 240_000 }, async () => {
    const t = await harness();
    const dir = process.env.DECAL_PNG as string;
    const scenes: [string, GraphDoc][] = [
      ['sphere', mk({ around: 0, height: 0.5, size: 0.6 }, { shape: 'sphere', rotX: 10 }, ['shape', { kind: 'star', fill: [1, 0.3, 0.1, 1], width: 0.95, height: 0.95 }])],
      ['can', mk({ around: 0, height: 0.5, size: 0.8 }, { shape: 'cylinder', rotX: 10 }, ['shape', { kind: 'rectangle', fill: [1, 0.9, 0.8, 1], width: 0.95, height: 0.5, stroke: [0.8, 0.1, 0.1, 1], strokeWidth: 12 }])],
      ['stars', mk({ place: 'many', count: 120, size: 1.6, seed: 2 }, { shape: 'torus', rotX: 50 }, ['shape', { kind: 'star', fill: [1, 0.85, 0.2, 1], width: 0.95, height: 0.95 }])],
    ];
    for (const [name, g] of scenes) {
      const px = await t.pixels((await t.evalGraph(g, 'p', { port: 'image' })) as ImageValue);
      writeFileSync(`${dir}/${name}-render.png`, png(px.width, px.height, px.data));
    }
  });
});
