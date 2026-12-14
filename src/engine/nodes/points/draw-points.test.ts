import { describe, expect, it } from 'vitest';
import { createGraph } from '../../graph';
import { fixedPointsCamera, freePointBuffers, pointBufferCount } from '../../lib/points-draw';
import { makePoints } from '../../lib/points';
import { pointsToGpu } from '../../lib/points-gpu';
import { harness } from '../../testing';
import type { Edge, GraphDoc, ImageValue, PointsValue } from '../../types';

/** A test node that outputs the Points value set below. */
let current: PointsValue = makePoints(new Float32Array(3));
const pointsSource = {
  id: 'test-points-source',
  title: 'test points',
  category: 'points' as const,
  description: 'test source',
  inputs: {},
  outputs: { out: { type: 'points' as const } },
  params: { rev: { type: 'number' as const, default: 0, min: 0, max: 1e6 } },
  render: () => ({ out: current }),
};

const graph = (width: number, height: number, nodes: [string, string, Record<string, unknown>][], edges: [string, string, string, string][]): GraphDoc => {
  const g = createGraph('t');
  return {
    ...g,
    project: { ...g.project, width, height, duration: 4, loop: true },
    nodes: nodes.map(([id, type, params], i) => ({ id, type, x: i * 100, y: 0, params })),
    edges: edges.map(([a, ap, b, bp], i): Edge => ({ id: `e${i}`, from: { node: a, port: ap }, to: { node: b, port: bp } })),
  };
};
const red = (n = 1) => ({ Cd: { size: 4 as const, data: new Float32Array(n * 4).map((_, i) => (i % 4 === 0 || i % 4 === 3 ? 1 : 0)) }, size: { size: 1 as const, data: new Float32Array(n).fill(1) } });

describe('draw-points node', () => {
  it('draws a single red point at the centre of the picture', { timeout: 120_000 }, async () => {
    const t = await harness([pointsSource as never]);
    current = makePoints(new Float32Array(3), red());
    const g = graph(64, 64, [['s', 'test-points-source', {}], ['d', 'draw-points', {}]], [['s', 'out', 'd', 'points']]);
    const img = (await t.evalGraph(g, 'd')) as ImageValue;
    expect(img.width).toBe(64);
    const px = await t.pixels(img);
    const c = px.at(32, 32);
    expect(c[0]).toBeGreaterThan(240);
    expect(c[1]).toBeLessThan(10);
    expect(c[2]).toBeLessThan(10);
    expect(c[3]).toBeGreaterThan(240);
    expect(px.at(2, 2)[3]).toBe(0);
  });

  it('squares fill their corners, round dots do not; glow lights the area around', { timeout: 120_000 }, async () => {
    const t = await harness([pointsSource as never]);
    current = makePoints(new Float32Array(3), red());
    const mk = (params: Record<string, unknown>) => graph(64, 64, [['s', 'test-points-source', {}], ['d', 'draw-points', params]], [['s', 'out', 'd', 'points']]);
    // one point of size 1 in a frame about 1.1 units tall... frame it with a second far point so the dot is smaller than the frame
    current = makePoints(new Float32Array([0, 0, 0, 4, 4, 0, -4, -4, 0]), { ...red(3), size: { size: 1, data: new Float32Array([2, 0.01, 0.01]) } });
    const round = await t.pixels((await t.evalGraph(mk({ look: 'round' }), 'd')) as ImageValue);
    const sq = await t.pixels((await t.evalGraph(mk({ look: 'square' }), 'd')) as ImageValue);
    // dot of size 2 in a view about 9.7 tall: radius ~ 6.6 px; corner of the quad is at ~ 6.6 px on each axis
    expect(sq.at(32 + 4, 32 + 4)[3]).toBeGreaterThan(200);
    expect(round.at(32 + 5, 32 + 5)[3]).toBe(0);
    const glow = await t.pixels((await t.evalGraph(mk({ look: 'round', glow: 2 }), 'd')) as ImageValue);
    expect(glow.at(32 + 11, 32)[3]).toBeGreaterThan(0);
    expect(round.at(32 + 11, 32)[3]).toBe(0);
  });

  it('keeps few GPU buffers and frees them', { timeout: 120_000 }, async () => {
    const t = await harness([pointsSource as never]);
    freePointBuffers();
    const before = t.gpu.stats();
    const g = graph(32, 32, [['s', 'test-points-source', {}], ['d', 'draw-points', {}]], [['s', 'out', 'd', 'points']]);
    for (let i = 0; i < 6; i++) {
      current = makePoints(new Float32Array(300).map((_, k) => ((k * 7 + i) % 11) / 5), red(100));
      await t.evalGraph(g, 'd');
    }
    expect(pointBufferCount()).toBeLessThanOrEqual(3);
    freePointBuffers();
    expect(pointBufferCount()).toBe(0);
    const after = t.gpu.stats();
    expect(after.categories?.points?.count ?? 0).toBe(before.categories?.points?.count ?? 0);
  });

  it('draws a GPU-only value exactly like the CPU one', { timeout: 120_000 }, async () => {
    const gpuSource = {
      ...pointsSource,
      id: 'test-points-gpu-source',
      render: (ctx: { gpu: Parameters<typeof pointsToGpu>[0] }) => {
        const on = pointsToGpu(ctx.gpu, current);
        return { out: { ...on, P: new Float32Array(0), attrs: {} } };
      },
    };
    const t = await harness([pointsSource as never, gpuSource as never]);
    current = makePoints(new Float32Array([0, 0, 0, 1, 0.5, 0.2, -1, -0.5, 0.4, 0.3, 0.8, -0.3]), { ...red(4), size: { size: 1, data: new Float32Array([0.5, 0.3, 0.4, 0.2]) } });
    // a wired camera, so both are seen the same way (without one, points on the card use a fixed view and CPU points are fitted)
    const mk = (src: string) => graph(64, 64, [['s', src, {}], ['c', 'camera', { rig: 'free', projection: 'orthographic', orthoSize: 3, posX: 0, posY: 0, posZ: -10 }], ['d', 'draw-points', { glow: 1 }]], [['s', 'out', 'd', 'points'], ['c', 'camera', 'd', 'camera']]);
    const cpu = await t.pixels((await t.evalGraph(mk('test-points-source'), 'd')) as ImageValue);
    const card = await t.pixels((await t.evalGraph(mk('test-points-gpu-source'), 'd')) as ImageValue);
    let lit = 0;
    let diff = 0;
    for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
      const a = cpu.at(x, y), b = card.at(x, y);
      if (a[3] > 0) lit++;
      for (let k = 0; k < 4; k++) diff = Math.max(diff, Math.abs(a[k] - b[k]));
    }
    expect(lit).toBeGreaterThan(20);
    expect(diff).toBeLessThanOrEqual(1);
  });

  it('draws nothing for a point of size 0', { timeout: 120_000 }, async () => {
    const t = await harness([pointsSource as never]);
    // two points far apart: the one at the left has size 0 (it is not there), the right one is drawn
    current = makePoints(new Float32Array([-1, 0, 0, 1, 0, 0]), { ...red(2), size: { size: 1, data: new Float32Array([0, 0.6]) } });
    const g = graph(64, 64, [['s', 'test-points-source', {}], ['d', 'draw-points', {}]], [['s', 'out', 'd', 'points']]);
    const px = await t.pixels((await t.evalGraph(g, 'd')) as ImageValue);
    let left = 0;
    let right = 0;
    for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) if (px.at(x, y)[3] > 0) (x < 32 ? (left += 1) : (right += 1));
    expect(right).toBeGreaterThan(5);
    expect(left).toBe(0);
  });

  it('does not zoom in and out when the cloud spreads or drifts (no camera wired)', { timeout: 120_000 }, async () => {
    const gpuSource = {
      ...pointsSource,
      id: 'test-points-gpu-source2',
      render: (ctx: { gpu: Parameters<typeof pointsToGpu>[0] }) => ({ out: { ...pointsToGpu(ctx.gpu, current), P: new Float32Array(0), attrs: {} } }),
    };
    const t = await harness([pointsSource as never, gpuSource as never]);
    let rev = 0;
    const mk = (src: string) => { const id = 's'; return graph(64, 64, [[id, src, { rev: ++rev }], ['d', 'draw-points', {}]], [[id, 'out', 'd', 'points']]); };
    const dotAt = async (pts: number[], src: string) => {
      current = makePoints(new Float32Array(pts), { ...red(pts.length / 3), size: { size: 1, data: new Float32Array(pts.length / 3).fill(0.3) } });
      const px = await t.pixels((await t.evalGraph(mk(src), 'd')) as ImageValue);
      let sx = 0, n = 0;
      for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) if (px.at(x, y)[3] > 128) { sx += x; n++; }
      return { n, cx: n ? sx / n : -1 };
    };
    // a dot at (1, -0.5, 0); then the same dot with a faraway one added (the cloud spread): the first dot must not move or change size
    const a = await dotAt([1, -0.5, 0], 'test-points-gpu-source2');
    const b = await dotAt([1, -0.5, 0, 6, 6, 0], 'test-points-gpu-source2');
    expect(a.n).toBeGreaterThan(5);
    expect(b.n).toBe(a.n);
    expect(b.cx).toBeCloseTo(a.cx, 5);
    // points made from a picture are framed by the picture, not by where the points are now
    const pic = (pts: number[]) => makePoints(new Float32Array(pts), { ...red(pts.length / 3), size: { size: 1, data: new Float32Array(pts.length / 3).fill(0.3) } }, { from: { kind: 'picture', width: 40, height: 20, step: 2 } });
    const lit = (px: Awaited<ReturnType<typeof t.pixels>>) => {
      const m = new Set<number>();
      for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) if (px.at(x, y)[3] > 128) m.add(y * 64 + x);
      return m;
    };
    current = pic([1, 0.5, 0]);
    const p1 = lit(await t.pixels((await t.evalGraph(mk('test-points-source'), 'd')) as ImageValue));
    current = pic([1, 0.5, 0, 1.9, -0.9, 0, -1.9, 0.9, 0.3, 40, 0, 0]);
    const p2 = lit(await t.pixels((await t.evalGraph(mk('test-points-source'), 'd')) as ImageValue));
    expect(p1.size).toBeGreaterThan(5);
    // the extra dots add pixels; the far one changes nothing about the view: the first dot is exactly where it was
    expect(p2.size).toBeGreaterThan(p1.size);
    for (const k of p1) expect(p2.has(k)).toBe(true);
  });

  it('the fixed view looks the same whatever the points do, and a picture fills the frame', () => {
    const cam = (from?: PointsValue['from']) => fixedPointsCamera(makePoints(new Float32Array(3), {}, from ? { from } : {}), 64, 64);
    expect(cam()).toEqual(cam());
    const flat = cam({ kind: 'picture', width: 40, height: 20, step: 2 });
    expect(flat.projection).toBe('orthographic');
    expect(flat.target).toEqual([0, 0, 0]);
    expect(flat.orthoSize).toBeGreaterThan(4);
    expect(flat.orthoSize).toBeLessThan(5);
  });

  it('draws 2,000,000 points at 1080p', { timeout: 300_000 }, async () => {
    const t = await harness([pointsSource as never]);
    const n = 2_000_000;
    const P = new Float32Array(n * 3);
    const Cd = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      const a = i * 0.0001, r = 1 + (i % 1000) / 500;
      P[i * 3] = Math.cos(a) * r; P[i * 3 + 1] = Math.sin(a * 1.3) * r; P[i * 3 + 2] = Math.sin(a) * r;
      Cd[i * 4] = 1; Cd[i * 4 + 1] = (i % 255) / 255; Cd[i * 4 + 2] = 0.5; Cd[i * 4 + 3] = 1;
    }
    current = makePoints(P, { Cd: { size: 4, data: Cd }, size: { size: 1, data: new Float32Array(n).fill(0.01) } });
    const g = graph(1920, 1080, [['s', 'test-points-source', {}], ['d', 'draw-points', {}]], [['s', 'out', 'd', 'points']]);
    const t0 = performance.now();
    const img = (await t.evalGraph(g, 'd')) as ImageValue;
    const px = await t.pixels(img);
    const ms = performance.now() - t0;
    let lit = 0;
    for (let y = 0; y < 1080; y += 8) for (let x = 0; x < 1920; x += 8) if (px.at(x, y)[3] > 0) lit++;
    console.log(`2M points at 1080p (upload + draw + readback, first frame): ${Math.round(ms)} ms`);
    const t1 = performance.now();
    await t.pixels((await t.evalGraph(g, 'd', { seconds: 1 })) as ImageValue);
    console.log(`2M points at 1080p (cached upload, second evaluation): ${Math.round(performance.now() - t1)} ms`);
    expect(lit).toBeGreaterThan(100);
    freePointBuffers();
  });
  it('a crowd of glowing dots keeps its colour (Soft) and only burns to white with Add light', { timeout: 120_000 }, async () => {
    const t = await harness([pointsSource as never]);
    // 400 blue and orange points piled in a small cluster: their halos overlap hundreds of times
    const n = 400;
    const P = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { P[i * 3] = Math.cos(i) * 0.3; P[i * 3 + 1] = Math.sin(i * 1.7) * 0.3; }
    const Cd = { size: 4 as const, data: new Float32Array(n * 4).map((_, i) => (i % 4 === 3 ? 1 : i % 4 === 1 ? 0.3 : (i >> 2) % 2 === (i % 4 === 0 ? 0 : 1) ? 0.9 : 0.1)) };
    current = makePoints(P, { Cd, size: { size: 1 as const, data: new Float32Array(n).fill(0.05) } });
    const mk = (glowBlend: string) => graph(96, 96, [['s', 'test-points-source', {}], ['d', 'draw-points', { glow: 5, glowBlend }]], [['s', 'out', 'd', 'points']]);
    const white = async (glowBlend: string) => {
      const px = await t.pixels((await t.evalGraph(mk(glowBlend), 'd')) as ImageValue);
      let w = 0;
      for (let y = 0; y < 96; y++) for (let x = 0; x < 96; x++) { const c = px.at(x, y); if (c[3] > 10 && c[0] > 235 && c[1] > 235 && c[2] > 235) w++; }
      return w;
    };
    expect(await white('soft')).toBe(0);
    expect(await white('add')).toBeGreaterThan(20);
  });

  it('the old looks render pixel for pixel as before (golden checksums)', { timeout: 120_000 }, async () => {
    const t = await harness([pointsSource as never]);
    // a small cloud with different sizes, colours, depths and overlaps, seen by a fixed perspective camera
    const n = 60;
    const P = new Float32Array(n * 3);
    const Cd = new Float32Array(n * 4);
    const sz = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      P[i * 3] = Math.cos(i * 1.3) * 1.2; P[i * 3 + 1] = Math.sin(i * 0.9) * 0.9; P[i * 3 + 2] = Math.sin(i * 2.1) * 1.1;
      Cd[i * 4] = (i % 7) / 7; Cd[i * 4 + 1] = (i % 5) / 5; Cd[i * 4 + 2] = (i % 3) / 3; Cd[i * 4 + 3] = i % 4 === 0 ? 0.6 : 1;
      sz[i] = 0.15 + (i % 6) * 0.05;
    }
    current = makePoints(P, { Cd: { size: 4, data: Cd }, size: { size: 1, data: sz } });
    const sum = async (params: Record<string, unknown>) => {
      const g = graph(96, 72, [['s', 'test-points-source', {}], ['c', 'camera', { rig: 'free', projection: 'perspective', fov: 40, posX: 1.5, posY: 1, posZ: -6 }], ['d', 'draw-points', params]], [['s', 'out', 'd', 'points'], ['c', 'camera', 'd', 'camera']]);
      const px = await t.pixels((await t.evalGraph(g, 'd')) as ImageValue);
      let h = 2166136261;
      for (let y = 0; y < 72; y++) for (let x = 0; x < 96; x++) for (const v of px.at(x, y)) h = Math.imul(h ^ v, 16777619) >>> 0;
      return h;
    };
    expect({
      round: await sum({ look: 'round' }),
      square: await sum({ look: 'square', size: 1.3 }),
      glowSoft: await sum({ look: 'round', glow: 5, size: 2 }),
      glowAdd: await sum({ look: 'round', glow: 5, size: 2, glowBlend: 'add' }),
      fade: await sum({ look: 'round', fade: 0.7 }),
    }).toMatchInlineSnapshot(`
      {
        "fade": 1583585723,
        "glowAdd": 3317114382,
        "glowSoft": 3317114382,
        "round": 3984447920,
        "square": 142194070,
      }
    `);
  });

  it('Cubes: a near cube hides a far one, whichever order they are drawn in', { timeout: 120_000 }, async () => {
    const t = await harness([pointsSource as never]);
    const run = async (P: number[], rgb: number[][]) => {
      current = makePoints(new Float32Array(P), { Cd: { size: 4, data: Float32Array.from(rgb.flatMap((c) => [...c, 1])) }, size: { size: 1, data: new Float32Array(rgb.length).fill(1) } });
      const g = graph(64, 64, [['s', 'test-points-source', {}], ['c', 'camera', { rig: 'free', projection: 'perspective', fov: 30, posX: 0, posY: 0, posZ: -8 }], ['d', 'draw-points', { look: 'cube' }]], [['s', 'out', 'd', 'points'], ['c', 'camera', 'd', 'camera']]);
      return t.pixels((await t.evalGraph(g, 'd')) as ImageValue);
    };
    // red is near (z -1), green is far (z +2), both on the axis: the middle is the near one, in both orders
    const a = await run([0, 0, -1, 0, 0, 2], [[1, 0, 0], [0, 1, 0]]);
    const b = await run([0, 0, 2, 0, 0, -1], [[0, 1, 0], [1, 0, 0]]);
    for (const px of [a, b]) {
      const c = px.at(32, 32);
      expect(c[3]).toBeGreaterThan(240);
      expect(c[0]).toBeGreaterThan(100);
      expect(c[1]).toBeLessThan(20);
    }
    expect(Array.from(a.at(32, 32))).toEqual(Array.from(b.at(32, 32)));
    // it is a box, not a dot: the corner of its square is filled
    let lit = 0;
    for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) if (a.at(x, y)[3] > 0) lit++;
    expect(lit).toBeGreaterThan(30);
    // seen from the side a cube shows more than one shade (its faces are lit differently)
    const shades = new Set<number>();
    const side = await (async () => {
      current = makePoints(new Float32Array([0, 0, 0]), { Cd: { size: 4, data: Float32Array.from([0.8, 0.8, 0.8, 1]) }, size: { size: 1, data: new Float32Array([1]) } });
      const g = graph(64, 64, [['s', 'test-points-source', {}], ['c', 'camera', { rig: 'free', projection: 'perspective', fov: 30, posX: 5, posY: 4, posZ: -6 }], ['d', 'draw-points', { look: 'cube' }]], [['s', 'out', 'd', 'points'], ['c', 'camera', 'd', 'camera']]);
      return t.pixels((await t.evalGraph(g, 'd')) as ImageValue);
    })();
    for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) if (side.at(x, y)[3] > 250) shades.add(side.at(x, y)[0]);
    expect(shades.size).toBeGreaterThanOrEqual(3);
  });
});
