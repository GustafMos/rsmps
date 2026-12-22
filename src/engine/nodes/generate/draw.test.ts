import { mkdirSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { pngBytes } from '../../lib/gen-3d-testutil';
import { makeEllipse, sampleItems, type Item, type RGBA } from '../../lib/drawing/model';
import { buildMesh } from '../../lib/drawing/outline';
import { harness } from '../../testing';
import { budget } from '../../test-budget';

const white: RGBA = [1, 1, 1, 1];
const line = (p: number[], extra: Partial<Item> = {}): Item => ({ id: 'a', subs: [{ p }], stroke: [...white], width: 0.08, ...extra });

async function draw(items: Item[] | null, width = 200, height = 200, params: Record<string, unknown> = {}) {
  const t = await harness();
  const out = await t.run('draw', { items, ...params }, {}, { project: { width, height } });
  return { t, out, px: await t.pixels(out.image as never) };
}

describe('draw node', () => {
  it('shows the sample when new and nothing when blank', async () => {
    const sample = await draw(null, 320, 180);
    expect([...sample.px.data].filter((v, i) => i % 4 === 3 && v > 0).length).toBeGreaterThan(1000);
    const blank = await draw([]);
    expect(blank.px.data.reduce((a, b) => Math.max(a, b), 0)).toBe(0);
  });

  it('gives a see-through self-crossing stroke one tone', async () => {
    const { px } = await draw([line([-0.3, -0.3, 0.3, 0.3, 0.3, -0.3, -0.3, 0.3], { stroke: [1, 1, 1, 0.5] })]);
    expect(px.at(100, 100)[3]).toBeGreaterThan(120); // the crossing
    expect(px.at(100, 100)[3]).toBeLessThan(135);
    expect(px.at(70, 70)[3]).toBe(px.at(100, 100)[3]);
  });

  it('fills a ring by the rule', async () => {
    const outer = makeEllipse({ x0: -0.4, y0: -0.4, x1: 0.4, y1: 0.4 }, { id: 'r' });
    const inner = makeEllipse({ x0: -0.2, y0: -0.2, x1: 0.2, y1: 0.2 }, { id: 'r' });
    const ring: Item = { id: 'r', smooth: true, subs: [...outer.subs, ...inner.subs], fill: white };
    expect((await draw([ring])).px.at(100, 100)[3]).toBe(255); // same direction: nonzero fills the middle
    const odd = (await draw([{ ...ring, rule: 'evenodd' }])).px;
    expect(odd.at(100, 100)[3]).toBe(0);
    expect(odd.at(40, 100)[3]).toBe(255);
  });

  it('erases to nothing', async () => {
    const { px } = await draw([line([-0.4, 0, 0.4, 0]), line([0, -0.4, 0, 0.4], { erase: true, stroke: undefined })]);
    expect(px.at(100, 100)).toEqual([0, 0, 0, 0]);
    expect(px.at(50, 100)[3]).toBe(255);
  });

  it('looks the same at 480x270 and 1920x1080', async () => {
    const small = (await draw(sampleItems(), 480, 270)).px;
    const big = (await draw(sampleItems(), 1920, 1080)).px;
    let sum = 0;
    for (let y = 0; y < 270; y++) {
      for (let x = 0; x < 480; x++) {
        let a = 0;
        for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) a += big.data[((y * 4 + j) * 1920 + x * 4 + i) * 4 + 3];
        sum += Math.abs(a / 16 - small.data[(y * 480 + x) * 4 + 3]);
      }
    }
    expect(sum / (480 * 270)).toBeLessThan(1.5);
  }, 60_000);

  it('draws itself with Drawn', async () => {
    const items = [line([-0.4, 0, 0.4, 0])];
    expect((await draw(items, 200, 200, { drawn: 0 })).px.data.reduce((a, b) => Math.max(a, b), 0)).toBe(0);
    const half = (await draw(items, 200, 200, { drawn: 0.5 })).px;
    expect(half.at(60, 100)[3]).toBe(255);
    expect(half.at(140, 100)[3]).toBe(0);
    expect((await draw(items, 200, 200, { drawn: 1 })).px.at(140, 100)[3]).toBe(255);
  });

  it('has smooth edges', async () => {
    const { px } = await draw([line([-0.4, -0.13, 0.4, 0.17])]);
    const levels = new Set<number>();
    for (let i = 3; i < px.data.length; i += 4) levels.add(px.data[i]);
    expect(levels.size).toBeGreaterThan(6);
  });

  it('places the drawing and gives its first line as a Path', async () => {
    const { out, px } = await draw([line([0, 0, 0.2, 0])], 400, 200, { x: 0.25, rotation: 90, scale: 2 });
    const path = out.path as { frame: [number, number][] };
    expect(path.frame[0][0]).toBeCloseTo(0.25);
    expect(path.frame[path.frame.length - 1][1]).toBeCloseTo(0.1); // anticlockwise: it points up
    expect(px.at(100, 40)[3]).toBe(255);
  });

  it('builds 2000 strokes of 60 points quickly', async () => {
    const items: Item[] = Array.from({ length: 2000 }, (_, s) => {
      const p: number[] = [];
      const w: number[] = [];
      for (let i = 0; i < 60; i++) {
        p.push((s % 50) / 60 - 0.4 + i * 0.002, Math.floor(s / 50) / 50 - 0.4 + Math.sin(i / 4 + s) * 0.01);
        w.push(0.5 + 0.5 * Math.sin(i / 9));
      }
      return { id: `s${s}`, smooth: true, subs: [{ p, w }], stroke: white, width: 0.006 };
    });
    const m = [1080, 0, 0, 1080, 960, 540] as const;
    buildMesh(items, [...m]);
    const start = performance.now();
    const mesh = buildMesh(items, [...m]);
    const ms = performance.now() - start;
    console.log(`draw: 2000 strokes x 60 points: ${ms.toFixed(0)} ms CPU, ${mesh.tri.length / 6} triangles`);
    expect(ms).toBeLessThan(budget(300));
    const t = await harness();
    const at = performance.now();
    const out = await t.run('draw', { items }, {}, { project: { width: 1920, height: 1080 } });
    await t.pixels(out.image as never);
    console.log(`draw: whole 1920x1080 render and read back: ${(performance.now() - at).toFixed(0)} ms`);
  }, 120_000);

  it('renders the sample to a file', async () => {
    const { px } = await draw(null, 1280, 720);
    const flat = new Uint8ClampedArray(px.data.length);
    for (let i = 0; i < flat.length; i += 4) {
      const a = px.data[i + 3] / 255;
      for (let c = 0; c < 3; c++) flat[i + c] = px.data[i + c] * a + 40 * (1 - a);
      flat[i + 3] = 255;
    }
    mkdirSync('/tmp/draw', { recursive: true });
    writeFileSync('/tmp/draw/sample.png', pngBytes({ data: flat, width: 1280, height: 720 }, false));
  });
});
