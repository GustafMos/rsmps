/**
 * Depth Smoke on a made-up depth map: a near disc (0.8) on a far background (0.1) with a small raised bump (a "nose") in the middle of the disc.
 */
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { setLightDevice } from '../../lib/device-class';
import { lampPoint, lampSpace, strongestLamp } from '../../lib/smoke-depth/lamps';
import { clearSmokeRuns, DETAIL_CORE, DETAIL_MOST, EYE, SMOKE_DETAIL, smokePlan, smokeRunsOf } from '../../lib/smoke-depth/sim';
import { addLight } from '../../lib/light-setup';
import { lampsOf } from '../../lib/lights';
import def from './smoke-from-depth.node';
import { lightModel, type LightParams } from '../generate/light-3d.node';
import { addNode, connect, createGraph } from '../../graph';
import { headDepth, headPixel } from '../../lib/smoke-depth/test-head';
import { harness, type Harness } from '../../testing';
import type { ImageValue } from '../../types';

const W = 128;
const H = 128;

const depthAt = (x: number, y: number, cx: number, bump = 0.19) => {
  const u = (x + 0.5) / W;
  const v = (y + 0.5) / H;
  if (Math.hypot(u - cx, v - 0.55) >= 0.25) return 0.1;
  const b = Math.hypot(u - cx, v - 0.55) / 0.11;
  return 0.8 + (b < 1 ? bump * Math.sqrt(1 - b * b) : 0);
};

let h: Harness;

async function rig(params: Record<string, unknown>, opts: { mask?: boolean; lamps?: Record<string, unknown>[] } = {}) {
  h ??= await harness();
  const grey = (cx: number, bump?: number) =>
    h.fromFn(W, H, (x, y) => {
      const d = Math.round(depthAt(x, y, cx, bump) * 255);
      return [d, d, d, 255];
    });
  const a = h.source(grey(0.5));
  const b = h.source(grey(0.68));
  const flat = h.source(grey(0.5, 0)); // the same disc without its bump
  const m = h.source(h.fromFn(W, H, (x) => (x < W / 2 ? [255, 255, 255, 255] : [0, 0, 0, 255])));
  let g = createGraph('t');
  g.project = { ...g.project, width: W, height: H, referenceSide: H, fps: 30, duration: 20, loop: false };
  const smoke = addNode(g, h.registry, 'smoke-from-depth', { x: 0, y: 0 }, { detail: 'phone', background: 'none', ...params });
  const srcA = addNode(smoke.graph, h.registry, a, { x: 0, y: 0 });
  const srcB = addNode(srcA.graph, h.registry, b, { x: 0, y: 0 });
  const srcM = addNode(srcB.graph, h.registry, m, { x: 0, y: 0 });
  const srcF = addNode(srcM.graph, h.registry, flat, { x: 0, y: 0 });
  const graphs = [srcA.node.id, srcB.node.id, srcF.node.id].map((src) => {
    let out = connect(srcF.graph, h.registry, { node: src, port: 'out' }, { node: smoke.node.id, port: 'depth' });
    if (opts.mask) out = connect(out, h.registry, { node: srcM.node.id, port: 'out' }, { node: smoke.node.id, port: 'mask' });
    for (const lamp of opts.lamps ?? []) {
      const added = addNode(out, h.registry, 'light-3d', { x: 0, y: 0 }, lamp);
      out = connect(added.graph, h.registry, { node: added.node.id, port: 'model' }, { node: smoke.node.id, port: 'lights' });
    }
    return out;
  });
  return async (frame: number, which: 0 | 1 | 2 = 0) => {
    const out = (await h.evalGraph(graphs[which], smoke.node.id, { seconds: frame / 30, port: 'image' })) as ImageValue;
    return h.pixels(out);
  };
}

type Pix = Awaited<ReturnType<Harness['pixels']>>;
const sum = (p: Pix, x0: number, x1: number, y0: number, y1: number, ch = 3) => {
  let s = 0;
  for (let y = Math.round(y0 * H); y < y1 * H; y++) for (let x = Math.round(x0 * W); x < x1 * W; x++) s += p.at(x, y)[ch];
  return s;
};
const mean = (p: Pix, x0: number, x1: number, y0: number, y1: number, ch = 3) => sum(p, x0, x1, y0, y1, ch) / (Math.round((x1 - x0) * W) * Math.round((y1 - y0) * H));
/** Mean red and alpha in a ring round the middle of the disc (radii in picture widths; the disc's is 0.25). */
const ring = (p: Pix, r0: number, r1: number, ch = 0) => {
  let s = 0;
  let n = 0;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const r = Math.hypot((x + 0.5) / W - 0.5, (y + 0.5) / H - 0.55);
      if (r < r0 || r >= r1) continue;
      s += p.at(x, y)[ch];
      n++;
    }
  return s / n;
};
/** High-pass energy (each pixel against its four neighbours) over the mean, on the flat of the disc: sand is high, smoke low. */
const grain = (p: Pix) => {
  let e = 0;
  let m = 0;
  let n = 0;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const r = Math.hypot((x + 0.5) / W - 0.5, (y + 0.5) / H - 0.55);
      if (r < 0.13 || r > 0.2) continue;
      const hp = p.at(x, y)[0] - (p.at(x - 1, y)[0] + p.at(x + 1, y)[0] + p.at(x, y - 1)[0] + p.at(x, y + 1)[0]) / 4;
      e += hp * hp;
      m += p.at(x, y)[0];
      n++;
    }
  return Math.sqrt(e / n) / (m / n);
};
/** Columns the smoke covers. */
const width = (p: Pix) => {
  let lo = W;
  let hi = 0;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++)
      if (p.at(x, y)[3] > 40) {
        lo = Math.min(lo, x);
        hi = Math.max(hi, x);
      }
  return hi - lo;
};
/** Alpha-weighted centre and spread of the smoke, 0..1 of the picture. */
const shape = (p: Pix) => {
  let s = 0;
  let sx = 0;
  let sxx = 0;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const a = p.at(x, y)[3];
      s += a;
      sx += a * x;
      sxx += a * x * x;
    }
  const c = sx / s;
  return { x: c / W, spread: Math.sqrt(sxx / s - c * c) / W };
};
const fresh = async () => {
  h ??= await harness();
  clearSmokeRuns(h.gpu.device);
};
const still = { wind: 0, rise: 0, swirl: 0, life: 0.5 };

describe('smoke plan', () => {
  it('fixed steps of at most a 30th of a second; a loop is the cycle of the births', () => {
    expect(smokePlan({ life: 1 }, { frame: 5, fps: 30, speed: 1, loopFrames: 0 })).toMatchObject({ sub: 1, dt: 1 / 30, step: 5, M: 65536 });
    const a = smokePlan({ life: 1 }, { frame: 5, fps: 24, speed: 1, loopFrames: 90 });
    expect(a).toMatchObject({ sub: 2, M: 180 });
    expect(smokePlan({ life: 1 }, { frame: 95, fps: 24, speed: 1, loopFrames: 90 }).step).toBe(a.step);
  });
});

describe('Depth Smoke', () => {
  afterAll(() => h && clearSmokeRuns(h.gpu.device));

  it('alone, it already smokes: a bust in the middle, black round it', async () => {
    await fresh();
    const g = createGraph('t');
    g.project = { ...g.project, width: 160, height: 90, referenceSide: 720 };
    const node = addNode(g, h.registry, 'smoke-from-depth', { x: 0, y: 0 }, { detail: 'phone' });
    const p = await h.pixels((await h.evalGraph(node.graph, node.node.id, { port: 'image' })) as ImageValue);
    for (let i = 3; i < p.data.length; i += 4) expect(p.data[i]).toBe(255);
    expect(p.at(80, 40)[0]).toBeGreaterThan(40);
    expect(p.at(5, 5)[0]).toBeLessThan(8);
  });

  it('smoke over the near disc and none over the far background; Farthest above the disc removes all', async () => {
    await fresh();
    let at = await rig(still);
    const p = await at(3);
    expect(mean(p, 0.4, 0.6, 0.45, 0.65)).toBeGreaterThan(90);
    expect(mean(p, 0, 0.18, 0, 1)).toBeLessThan(1);
    expect(mean(p, 0.82, 1, 0, 1)).toBeLessThan(1);
    await fresh();
    // the bump reaches 0.99, so the range goes above it
    at = await rig({ ...still, far: 0.995 });
    expect(sum(await at(3), 0, 1, 0, 1)).toBe(0);
  });

  it('Only here: a mask over the left half leaves the right half empty', async () => {
    await fresh();
    const p = await (await rig(still, { mask: true }))(3);
    expect(mean(p, 0.3, 0.48, 0.45, 0.65)).toBeGreaterThan(90);
    expect(mean(p, 0.55, 1, 0, 1)).toBeLessThan(1);
  });

  it('the light shows the relief: the lit side of the nose is brighter', async () => {
    const side = async (lightDir: number) => {
      await fresh();
      const p = await (await rig({ ...still, lightDir, lightHeight: 0, amount: 2 }))(3);
      // red on premultiplied see-through = brightness times coverage
      return mean(p, 0.42, 0.48, 0.5, 0.6, 0) - mean(p, 0.52, 0.58, 0.5, 0.6, 0);
    };
    expect(await side(-75)).toBeGreaterThan(20);
    expect(await side(75)).toBeLessThan(-20);
  });

  it('Turn walks round it: the disc narrows and its front moves', async () => {
    await fresh();
    const a = shape(await (await rig(still))(3));
    await fresh();
    // Back: Open, the shell alone: with the rounded back the disc is a ball and hardly narrows
    const b = shape(await (await rig({ ...still, turn: 60, relief: 1.2, back: 'open' }))(3));
    expect(a.x).toBeCloseTo(0.5, 1);
    expect(b.spread).toBeLessThan(a.spread * 0.85);
  });

  const shot = async (params: Record<string, unknown>, which: 0 | 2 = 0) => {
    await fresh();
    return (await rig({ ...still, lightHeight: 0, ...params }))(8, which);
  };

  it('light behind: a glowing rim round a darker middle, and not dark all over', async () => {
    const side = await shot({ lightDir: -75, background: 'black' });
    const back = await shot({ lightDir: 180, background: 'black' });
    expect(ring(back, 0.2, 0.245)).toBeGreaterThan(ring(back, 0, 0.11) * 1.2);
    expect(ring(back, 0, 0.25)).toBeGreaterThan(ring(side, 0, 0.25) * 0.4);
  });

  it('soft, not sand: little fine grain under side light', async () => {
    // the sprite renderer before the volumetric one measured 0.089 here
    expect(grain(await shot({ lightDir: -75, background: 'black' }))).toBeLessThan(0.035);
  });

  it('from the side it has body; Back: Open is the thin shell', async () => {
    const front = width(await shot({}));
    expect(width(await shot({ turn: 90 }))).toBeGreaterThan(front * 0.6);
    expect(width(await shot({ turn: 90, back: 'open' }))).toBeLessThan(front * 0.45);
  });

  it('side on, the front turns into the back with no seam and no holes', async () => {
    // thin smoke, so a gap shows
    // Detail off: this is about the join, and a boosted bump (this one is far steeper than a nose) has thinner flanks
    const side = { turn: 90, lightDir: 180, amount: 0.35, detailBoost: 0 };
    const lit = await shot({ ...side, background: 'black' });
    const cover = await shot(side);
    const column = (p: Pix, x: number, ch: number) => mean(p, x / W, (x + 1) / W, 0.45, 0.65, ch);
    const solid = Array.from({ length: W }, (_, x) => x).filter((x) => column(cover, x, 3) > 128);
    const [lo, hi] = [solid[0] + 3, solid[solid.length - 1] - 3];
    let step = 0;
    let thin = 0;
    let n = 0;
    for (let x = lo; x <= hi; x++) {
      if (x < hi) step = Math.max(step, Math.abs(column(lit, x + 1, 0) - column(lit, x, 0)));
      for (let y = Math.round(0.45 * H); y < 0.65 * H; y++, n++) if (cover.at(x, y)[3] < 0.3 * 255) thin++;
    }
    expect(hi - lo).toBeGreaterThan(30);
    // with a hard join: 75 and 0.073
    expect(step).toBeLessThan(45);
    expect(thin / n).toBeLessThan(0.045);
  });

  it('from behind: solid, and the back repeats no nose', async () => {
    // how much the bump changes the middle of the picture, light from the camera's left both times
    const change = async (turn: number, lightDir: number) => {
      const p = await shot({ turn, lightDir, background: 'black' });
      const q = await shot({ turn, lightDir, background: 'black' }, 2);
      let s = 0;
      for (let y = 56; y < 85; y++) for (let x = 50; x < 79; x++) s += Math.abs(p.at(x, y)[0] - q.at(x, y)[0]);
      return s / (29 * 29);
    };
    const front = await change(0, -75);
    const back = await change(180, 105);
    expect(front).toBeGreaterThan(10);
    expect(back).toBeLessThan(front * 0.4);
    expect(ring(await shot({ turn: 180 }), 0, 0.15, 3)).toBeGreaterThan(220);
  });

  it('wind to the right carries the smoke right over time', async () => {
    await fresh();
    const at = await rig({ wind: 1, windDir: 0, rise: 0, swirl: 0 });
    const early = shape(await at(0));
    await fresh();
    const calm = shape(await (await rig({ wind: 0, rise: 0, swirl: 0 }))(30));
    expect(early.x).toBeGreaterThan(calm.x + 0.03);
  });

  it('the same frames give the same pictures, played or jumped to', async () => {
    await fresh();
    let at = await rig({ wind: 0.3 });
    let played = await at(0);
    for (let f = 1; f <= 8; f++) played = await at(f);
    await fresh();
    at = await rig({ wind: 0.3 });
    const jumped = await at(8);
    expect(smokeRunsOf(h.gpu.device)[0].stepped).toBeGreaterThan(20);
    expect(Buffer.from(jumped.data).equals(Buffer.from(played.data))).toBe(true);
  });

  it('a still depth map is prepared once, not every frame', async () => {
    await fresh();
    const at = await rig(still);
    for (let f = 0; f < 6; f++) await at(f);
    const run = smokeRunsOf(h.gpu.device)[0];
    expect(run.made).toEqual({ grid: 1, detail: 1, shape: 1 });
    // another depth map: both again
    await at(6, 1);
    expect(run.made).toEqual({ grid: 2, detail: 2, shape: 2 });
  });

  it('a large picture sums the large sprites at a quarter and adds them on: as much smoke as a small one', async () => {
    const amount = async (width: number, height: number) => {
      await fresh();
      const g = createGraph('t');
      g.project = { ...g.project, width, height, referenceSide: 720 };
      const node = addNode(g, h.registry, 'smoke-from-depth', { x: 0, y: 0 }, { detail: 'phone', turn: 30 });
      const p = await h.pixels((await h.evalGraph(node.graph, node.node.id, { seconds: 1, port: 'image' })) as ImageValue);
      let s = 0;
      for (let i = 0; i < p.data.length; i += 4) s += p.data[i];
      return s / (p.width * p.height);
    };
    // 400 x 224 is summed in one target, 1280 x 720 in two
    const small = await amount(400, 224);
    const large = await amount(1280, 720);
    expect(large / small).toBeGreaterThan(0.9);
    expect(large / small).toBeLessThan(1.1);
  });

  it('reads the depth map again while playing: move the disc and the smoke follows', async () => {
    await fresh();
    const at = await rig({ ...still, life: 0.3 });
    const before = shape(await at(0));
    let p = await at(1, 1);
    for (let f = 2; f <= 24; f++) p = await at(f, 1);
    expect(shape(p).x).toBeGreaterThan(before.x + 0.12);
    // never started again: the first build plus the frames played
    expect(smokeRunsOf(h.gpu.device)[0].stepped).toBe(smokePlan({ life: 0.3 }, { frame: 0, fps: 30, speed: 1, loopFrames: 0 }).warm + 24);
  });

  it('a wired camera replaces Turn, and Color from picture takes the picture’s colors', async () => {
    await fresh();
    const g = createGraph('t');
    g.project = { ...g.project, width: W, height: H, referenceSide: H };
    const red = h.source(h.fromFn(W, H, () => [255, 0, 0, 255]));
    const cam = addNode(g, h.registry, 'camera', { x: 0, y: 0 }, {});
    const smoke = addNode(cam.graph, h.registry, 'smoke-from-depth', { x: 0, y: 0 }, { detail: 'phone', useCamera: true, colorFrom: 'picture', background: 'none' });
    const src = addNode(smoke.graph, h.registry, red, { x: 0, y: 0 });
    let graph = connect(src.graph, h.registry, { node: src.node.id, port: 'out' }, { node: smoke.node.id, port: 'image' });
    const own = await h.pixels((await h.evalGraph(graph, smoke.node.id, { port: 'image' })) as ImageValue);
    graph = connect(graph, h.registry, { node: cam.node.id, port: 'camera' }, { node: smoke.node.id, port: 'camera' });
    const wired = await h.pixels((await h.evalGraph(graph, smoke.node.id, { port: 'image' })) as ImageValue);
    expect(sum(wired, 0, 1, 0, 1, 0)).toBeGreaterThan(10000);
    expect(sum(wired, 0, 1, 0, 1, 1)).toBeLessThan(sum(wired, 0, 1, 0, 1, 0) * 0.05);
    expect(Buffer.from(wired.data).equals(Buffer.from(own.data))).toBe(false);
  });
});

describe('Depth Smoke: the guessed back', () => {
  afterAll(() => h && clearSmokeRuns(h.gpu.device));

  it('a body three times as wide as the head is not three times as deep', async () => {
    await fresh();
    // a flat head (disc) over a flat block: side on, all of the width is the guessed back
    const src = h.source(
      h.fromFn(W, H, (x, y) => {
        const u = (x + 0.5) / W;
        const v = (y + 0.5) / H;
        const d = Math.hypot(u - 0.5, v - 0.3) < 0.11 || (Math.abs(u - 0.5) < 0.33 && v > 0.4) ? 204 : 25;
        return [d, d, d, 255];
      }),
    );
    let g = createGraph('t');
    g.project = { ...g.project, width: W, height: H, referenceSide: H, fps: 30, duration: 20, loop: false };
    const smoke = addNode(g, h.registry, 'smoke-from-depth', { x: 0, y: 0 }, { ...still, detail: 'phone', background: 'none', turn: 90, amount: 0.6 });
    const s = addNode(smoke.graph, h.registry, src, { x: 0, y: 0 });
    g = connect(s.graph, h.registry, { node: s.node.id, port: 'out' }, { node: smoke.node.id, port: 'depth' });
    const p = await h.pixels((await h.evalGraph(g, smoke.node.id, { seconds: 8 / 30, port: 'image' })) as ImageValue);
    // the middle row of each band that has the most smoke across it
    const across = (y0: number, y1: number) => {
      const rows: number[] = [];
      for (let y = Math.round(y0 * H); y < y1 * H; y++) {
        let n = 0;
        for (let x = 0; x < W; x++) if (p.at(x, y)[3] > 40) n++;
        rows.push(n);
      }
      return rows.sort((a, b) => a - b)[rows.length >> 1];
    };
    const head = across(0.26, 0.34);
    const body = across(0.62, 0.82);
    console.log('side on: head', head, 'body', body, 'ratio', (body / head).toFixed(2));
    expect(head).toBeGreaterThan(10);
    // without the limit: 2.05 times; with it, about 1.5
    expect(body).toBeLessThan(head * 1.6);
  });
});

describe('Depth Smoke lit by Light nodes', () => {
  afterAll(() => h && clearSmokeRuns(h.gpu.device));

  const white = { color: [1, 1, 1, 1], brightness: 2.5, reach: 20 };
  const left = { ...white, posX: -2, posY: 0, posZ: -1.5 };
  const right = { ...white, posX: 2, posY: 0, posZ: -1.5 };
  const lit = async (lamps: Record<string, unknown>[], params: Record<string, unknown> = {}) => {
    await fresh();
    return (await rig({ ...still, amount: 2, ...params }, { lamps }))(8);
  };
  const sides = (p: Pix) => ({ l: mean(p, 0.32, 0.45, 0.45, 0.65, 0), r: mean(p, 0.55, 0.68, 0.45, 0.65, 0) });

  it('a lamp on the left lights the left of the bump more, one on the right the right', async () => {
    const a = sides(await lit([left]));
    const b = sides(await lit([right]));
    expect(a.l).toBeGreaterThan(a.r * 1.3);
    expect(b.r).toBeGreaterThan(b.l * 1.3);
  });

  it('a lamp behind rims the outline', async () => {
    const p = await lit([{ ...white, brightness: 8, posX: 0, posY: 0, posZ: 1.2 }], { background: 'black', amount: 1, ambient: 0.05 });
    expect(ring(p, 0.2, 0.245)).toBeGreaterThan(ring(p, 0, 0.11) * 1.2);
  });

  it('two lamps add', async () => {
    const dim = { brightness: 1.2 };
    const whole = (p: Pix) => sum(p, 0.3, 0.7, 0.35, 0.75, 0);
    const a = whole(await lit([{ ...left, ...dim }]));
    const b = whole(await lit([{ ...right, ...dim }]));
    const both = whole(await lit([{ ...left, ...dim }, { ...right, ...dim }]));
    expect(both).toBeGreaterThan(Math.max(a, b) * 1.3);
  });

  it('the node\u2019s own light does nothing then; a lamp turned down to 0 is dark, not the node\u2019s light again', async () => {
    const bytes = (p: Pix) => Buffer.from(p.data);
    const with_ = await lit([left], { lightDir: -55 });
    expect(bytes(await lit([left], { lightDir: 120, lightColor: [0, 1, 0, 1] })).equals(bytes(with_))).toBe(true);
    const none = await lit([]);
    const off = await lit([{ ...left, brightness: 0 }]);
    expect(bytes(off).equals(bytes(none))).toBe(false);
    expect(bytes(await lit([{ ...left, brightness: 0 }], { lightDir: 120, lightColor: [0, 1, 0, 1] })).equals(bytes(off))).toBe(true);
    // Ambient alone: none of that either, and there is no light at all
    const black = await lit([{ ...left, brightness: 0 }], { ambient: 0 });
    expect(sum(black, 0, 1, 0, 1, 0) + sum(black, 0, 1, 0, 1, 1) + sum(black, 0, 1, 0, 1, 2)).toBe(0);
    expect(sum(black, 0, 1, 0, 1, 3)).toBeGreaterThan(0);
  });

  /** Mean colour of the brightest tenth of the lit smoke (where a clipped channel shows), and its hue in degrees. */
  const colour = (p: Pix) => {
    const lit: number[][] = [];
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const [r, g, b, a] = p.at(x, y);
        if (a > 40) lit.push([r, g, b]);
      }
    lit.sort((u, v) => Math.max(...v) - Math.max(...u));
    const top = lit.slice(0, Math.ceil(lit.length / 10));
    const c = [0, 1, 2].map((ch) => top.reduce((t, v) => t + v[ch], 0) / top.length);
    const [r, g, b] = c;
    const hue = (Math.atan2(Math.sqrt(3) * (g - b), 2 * r - g - b) * 180) / Math.PI;
    return { r, g, b, hue };
  };
  const strong = async (color: number[], brightness: number) =>
    colour(await lit([{ ...white, color, brightness, posX: -1.2, posY: 0.4, posZ: -0.9 }], { ambient: 0.05 }));

  it.each([
    ['blue', [0.1, 0.35, 1, 1]],
    ['pure blue', [0, 0, 1, 1]],
    ['red', [1, 0.25, 0.1, 1]],
    ['pure red', [1, 0, 0, 1]],
  ])('a strong %s lamp keeps its hue', async (name, color) => {
    // 0.4 is soft enough that nothing is near the limit; then 8 times that, and far past it
    const soft = await strong(color, 0.4);
    for (const brightness of [3.2, 20]) {
      const hard = await strong(color, brightness);
      console.log(name, 'hue', soft.hue.toFixed(1), [soft.r, soft.g, soft.b].map((v) => v.toFixed(0)).join(' '), '| at', brightness, hard.hue.toFixed(1), [hard.r, hard.g, hard.b].map((v) => v.toFixed(0)).join(' '));
      expect(Math.abs(((hard.hue - soft.hue + 540) % 360) - 180)).toBeLessThan(6);
      if (name.includes('blue')) expect(hard.b).toBeGreaterThan(hard.g * 1.5);
      else expect(hard.r).toBeGreaterThan(hard.g * 1.5);
    }
  });

  it('shows its own light settings only while Lights is unwired, and says what lights it', () => {
    for (const k of ['lightDir', 'lightHeight', 'lightColor'] as const) {
      expect(def.params[k].visibleIf!({})).toBe(true);
      expect(def.params[k].visibleIf!({ __wired: ['lights'] })).toBe(false);
    }
    expect(def.summary!({ near: 1, far: 0.35 } as never, new Set(['depth', 'lights']))).toContain('Lit by your lights');
  });

  it('Add a light wires a Light into Lights', async () => {
    h ??= await harness();
    const node = addNode(createGraph('t'), h.registry, 'smoke-from-depth', { x: 0, y: 0 });
    const r = addLight(node.graph, h.registry, node.node.id);
    expect(r.graph.edges).toContainEqual(expect.objectContaining({ from: { node: r.lightId, port: 'model' }, to: { node: node.node.id, port: 'lights' } }));
  });

  it('puts the smoke where Relight puts the depth map, and shadows for the strongest lamp', () => {
    const space = lampSpace(1, 0.35, 0.6, null);
    // depth 0.5 in the middle of the picture is the built-in camera's target
    const mid = (1 + 0.35) / 2;
    expect(lampPoint(space, [0, 0, (mid - 0.5) * 0.6], EYE)[2]).toBeCloseTo(0, 6);
    const defaults = Object.fromEntries(Object.entries(h.registry.get('light-3d')!.params as Record<string, { default: unknown }>).map(([k, v]) => [k, v.default]));
    const lamp = (p: Record<string, unknown>) => lightModel({ ...defaults, ...p } as unknown as LightParams, null, 1);
    const lamps = lampsOf([lamp({ brightness: 1, posX: -3 }), lamp({ brightness: 8, posX: 3 })]);
    const s = strongestLamp(lamps, [0, 0, 0]);
    expect(s.toward[0]).toBeGreaterThan(0.8);
  });
});

describe('Depth Smoke on an upright picture (a phone held upright)', () => {
  // a round disc on a 90 x 160 depth map: its silhouette at Turn 0 must be as wide as it is tall, not stretched to the canvas
  for (const [name, cw, ch] of [['an upright canvas', 90, 160], ['a wide canvas', 160, 90]] as const) {
    it(`stays round in ${name}`, async () => {
      await fresh();
      const w = 90;
      const tall = 160;
      const src = h.source(
        h.fromFn(w, tall, (x, y) => {
          const d = Math.hypot(x + 0.5 - w / 2, y + 0.5 - tall / 2) < 28 ? 204 : 26;
          return [d, d, d, 255];
        }),
      );
      let g = createGraph('t');
      g.project = { ...g.project, width: cw, height: ch, referenceSide: Math.min(cw, ch), fps: 30, duration: 20, loop: false };
      const smoke = addNode(g, h.registry, 'smoke-from-depth', { x: 0, y: 0 }, { detail: 'phone', background: 'none', ...still });
      const depth = addNode(smoke.graph, h.registry, src, { x: 0, y: 0 });
      g = connect(depth.graph, h.registry, { node: depth.node.id, port: 'out' }, { node: smoke.node.id, port: 'depth' });
      const image = (await h.evalGraph(g, smoke.node.id, { seconds: 1, port: 'image' })) as ImageValue;
      // the output takes the shape of what is wired, not of the canvas
      expect([image.width, image.height]).toEqual([w, tall]);
      const p = await h.pixels(image);
      let x0 = w, x1 = 0, y0 = tall, y1 = 0;
      for (let y = 0; y < tall; y++)
        for (let x = 0; x < w; x++)
          if (p.at(x, y)[3] > 128) {
            x0 = Math.min(x0, x);
            x1 = Math.max(x1, x);
            y0 = Math.min(y0, y);
            y1 = Math.max(y1, y);
          }
      const across = x1 - x0 + 1;
      const down = y1 - y0 + 1;
      expect(across).toBeGreaterThan(44);
      expect(across).toBeLessThan(70);
      expect(down / across).toBeGreaterThan(0.88);
      expect(down / across).toBeLessThan(1.12);
      expect((x0 + x1) / 2).toBeCloseTo(w / 2, -1);
      expect((y0 + y1) / 2).toBeCloseTo(tall / 2, -1);
    });
  }
});

/** A made-up head (lib/smoke-depth/test-head.ts) with a small nose, lips, brow and eye sockets. */
describe('Depth Smoke: Detail', () => {
  afterAll(() => h && clearSmokeRuns(h.gpu.device));

  const DW = 180;
  const DH = 240;
  /** `bits`: the depth map in 8-bit steps (a picture or a video), or in half floats (as Live Depth gives it). */
  const head = async (params: Record<string, unknown>, saved: 'as-is' | 'before-detail' = 'as-is', bits: 8 | 16 = 8) => {
    await fresh();
    const eight = h.fromFn(DW, DH, headPixel(DW, DH));
    let map = eight;
    if (bits === 16) {
      const data = new Float32Array(DW * DH * 4);
      for (let y = 0; y < DH; y++)
        for (let x = 0; x < DW; x++) data.fill(headDepth((x + 0.5 - DW / 2) / DH, (y + 0.5) / DH - 0.5), (y * DW + x) * 4, (y * DW + x) * 4 + 3);
      map = { ...eight, texture: h.gpu.dataTexture(data, DW, DH).texture };
    }
    const src = h.source(map);
    let g = createGraph('t');
    g.project = { ...g.project, width: DW * 2, height: DH * 2, referenceSide: DW * 2, fps: 30, duration: 20, loop: false };
    const smoke = addNode(g, h.registry, 'smoke-from-depth', { x: 0, y: 0 }, { detail: 'phone', background: 'none', ...still, ...params });
    if (saved === 'before-detail') delete smoke.graph.nodes.find((n) => n.id === smoke.node.id)!.params.detailBoost;
    const d = addNode(smoke.graph, h.registry, src, { x: 0, y: 0 });
    g = connect(d.graph, h.registry, { node: d.node.id, port: 'out' }, { node: smoke.node.id, port: 'depth' });
    return h.pixels((await h.evalGraph(g, smoke.node.id, { seconds: 1, port: 'image' })) as ImageValue);
  };
  /** The first solid column of each row between two heights (picture heights from the middle). */
  const profile = (p: Pix, y0: number, y1: number) => {
    const out: number[] = [];
    for (let y = Math.round((0.5 + y0) * p.height); y < (0.5 + y1) * p.height; y++) {
      let x = 0;
      while (x < p.width && p.at(x, y)[3] <= 128) x++;
      out.push(x);
    }
    return out;
  };
  /** How far the nose sticks out past the dip under it, in pixels, seen from the side. */
  const nose = (p: Pix) => Math.max(...profile(p, 0.0, 0.035)) - Math.min(...profile(p, -0.06, 0.0));
  /** Solid pixels, and the widest the face is. */
  const outline = (p: Pix) => {
    let area = 0;
    let wide = 0;
    for (let y = 0; y < p.height; y++) {
      let lo = p.width;
      let hi = 0;
      for (let x = 0; x < p.width; x++)
        if (p.at(x, y)[3] > 128) {
          area++;
          lo = Math.min(lo, x);
          hi = Math.max(hi, x);
        }
      if (y > p.height * 0.3 && y < p.height * 0.55) wide = Math.max(wide, hi - lo);
    }
    return { area, wide };
  };

  it('side on, the nose sticks out more; from the front the outline and the width stay', async () => {
    const flat = await head({ turn: 90, detailBoost: 0 });
    const more = await head({ turn: 90, detailBoost: 2 });
    const a = outline(await head({ detailBoost: 0 }));
    const b = outline(await head({ detailBoost: 2 }));
    console.log('nose', nose(flat), '->', nose(more), '| area', a.area, '->', b.area, '| width', a.wide, '->', b.wide);
    expect(nose(more)).toBeGreaterThan(nose(flat) * 1.3);
    expect(Math.abs(b.area / a.area - 1)).toBeLessThan(0.02);
    expect(Math.abs(b.wide - a.wide)).toBeLessThanOrEqual(3);
  });

  /**
   * Rings on the chest, the round top of a dome whose middle is 0.55 picture heights under the picture's middle: the red of the picture
   * averaged along arcs round it (the grain of the smoke cancels, rings stay), then how much that goes up and down about its own trend.
   */
  const rings = (p: Pix) => {
    const sums: number[] = [];
    const counts: number[] = [];
    for (let y = 0; y < p.height; y++)
      for (let x = 0; x < p.width; x++) {
        const dx = (x + 0.5 - p.width / 2) / p.height;
        const dy = (y + 0.5) / p.height - 1.05;
        const i = Math.floor((Math.hypot(dx, dy) - 0.07) * p.height);
        if (i < 0 || i >= 0.13 * p.height || Math.abs(dx) > -dy * 0.8) continue;
        sums[i] = (sums[i] ?? 0) + p.at(x, y)[0];
        counts[i] = (counts[i] ?? 0) + 1;
      }
    const line = Array.from(sums, (v, i) => v / counts[i]);
    const R = 6;
    let e = 0;
    for (let i = R; i < line.length - R; i++) {
      // a straight line fitted to the neighbourhood: its value is their mean
      let m = 0;
      for (let k = -R; k <= R; k++) m += line[i + k];
      e += (line[i] - m / (2 * R + 1)) ** 2;
    }
    return Math.sqrt(e / (line.length - 2 * R));
  };

  it('an 8-bit depth map: its steps are not boosted into rings on the chest', async () => {
    const out: Record<string, number> = {};
    for (const bits of [8, 16] as const) for (const boost of [0, 2, 3]) out[`${bits}bit@${boost}`] = rings(await head({ detailBoost: boost }, 'as-is', bits));
    console.log('rings', Object.entries(out).map(([k, v]) => `${k} ${v.toFixed(3)}`).join(' | '));
    expect(out['8bit@2']).toBeLessThan(out['8bit@0'] * 1.3);
  });

  it('Detail 0 is the depth as it is, and so is a node saved before the setting: no extra passes', async () => {
    const zero = await head({ turn: 45, detailBoost: 0 });
    expect(smokeRunsOf(h.gpu.device)[0].made.detail).toBeUndefined();
    const old = await head({ turn: 45 }, 'before-detail');
    expect(smokeRunsOf(h.gpu.device)[0].made.detail).toBeUndefined();
    expect(Buffer.from(old.data).equals(Buffer.from(zero.data))).toBe(true);
    const now = await head({ turn: 45 });
    expect(smokeRunsOf(h.gpu.device)[0].made.detail).toBe(1);
    expect(Buffer.from(now.data).equals(Buffer.from(zero.data))).toBe(false);
  });

  /** A half float. */
  const half = (v: number) => {
    const e = (v >> 10) & 31;
    const f = v & 1023;
    return (v & 0x8000 ? -1 : 1) * (e === 0 ? f * 2 ** -24 : (1 + f / 1024) * 2 ** (e - 15));
  };

  it('a flickering depth map flickers no more with Detail than without, and drawing a frame again changes nothing', async () => {
    await fresh();
    const id = 'test-noisy-head';
    if (!h.registry.get(id))
      h.registry.register({
        id,
        title: id,
        category: 'input',
        description: 'test source: the head with another noise every frame',
        inputs: {},
        outputs: { out: { type: 'image' } },
        params: {},
        render: (ctx) => ({ out: h.fromFn(DW, DH, headPixel(DW, DH, 0.012, ctx.time.frame)) }),
      });
    let g = createGraph('t');
    g.project = { ...g.project, width: DW, height: DH, referenceSide: DW, fps: 30, duration: 20, loop: false };
    const smoke = addNode(g, h.registry, 'smoke-from-depth', { x: 0, y: 0 }, { detail: 'phone', detailBoost: 2 });
    const d = addNode(smoke.graph, h.registry, id, { x: 0, y: 0 });
    g = connect(d.graph, h.registry, { node: d.node.id, port: 'out' }, { node: smoke.node.id, port: 'depth' });
    const floats = async (slot: string) => {
      const texture = smokeRunsOf(h.gpu.device)[0].peek(slot)!;
      return { v: await h.gpu.readFloat({ texture, width: texture.width, height: texture.height }), w: texture.width, h: texture.height };
    };
    // the depth the particles go by, over the face, at one frame: with Detail and without
    const most = DETAIL_MOST * (1 - 0.35);
    const at = async (frame: number) => {
      await h.evalGraph(g, smoke.node.id, { seconds: frame / 30, port: 'image' });
      const grid = await floats('grid');
      const fine = await floats('detail');
      const plain: number[] = [];
      const boosted: number[] = [];
      for (let y = Math.round(fine.h * 0.3); y < fine.h * 0.55; y++)
        for (let x = Math.round(fine.w * 0.4); x < fine.w * 0.6; x++) {
          const z = half(grid.v[(2 * y * grid.w + 2 * x) * 4 + 1]);
          plain.push(z);
          const d = half(fine.v[(y * fine.w + x) * 4]);
          boosted.push(z + most * Math.tanh((2 * d ** 3) / (d * d + DETAIL_CORE * DETAIL_CORE) / most));
        }
      return { plain, boosted };
    };
    /** Mean change from one picture to the next. */
    const flicker = (all: number[][]) => {
      let s = 0;
      for (let k = 1; k < all.length; k++) for (let i = 0; i < all[k].length; i++) s += Math.abs(all[k][i] - all[k - 1][i]);
      return s / ((all.length - 1) * all[0].length);
    };
    const played = [];
    for (let f = 0; f < 10; f++) played.push(await at(f));
    const again = await at(9);
    expect(again.boosted).toEqual(played[9].boosted);
    // every other frame is a jump: no history
    const jumped = [];
    for (let f = 20; f < 40; f += 2) jumped.push(await at(f));
    const plain = flicker(played.map((p) => p.plain));
    const smooth = flicker(played.map((p) => p.boosted));
    const raw = flicker(jumped.map((p) => p.boosted));
    console.log('flicker: depth', plain.toFixed(5), '| with Detail 2', smooth.toFixed(5), '| the same without smoothing', raw.toFixed(5));
    expect(smooth).toBeLessThan(plain * 1.25);
    expect(smooth).toBeLessThan(raw * 0.8);
  });
});

describe('Depth Smoke: Quality on Automatic', () => {
  afterEach(() => setLightDevice(false));

  /** The picture and the node's note, from an empty kept state. `detail: undefined` is a node saved without the setting. */
  async function draw(detail: string | undefined, light: boolean) {
    h ??= await harness();
    clearSmokeRuns(h.gpu.device);
    h.engine.clear();
    setLightDevice(light);
    const g = createGraph('t');
    g.project = { ...g.project, width: 96, height: 96, referenceSide: 96 };
    const node = addNode(g, h.registry, 'smoke-from-depth', { x: 0, y: 0 });
    if (detail === undefined) delete node.node.params.detail;
    else node.node.params.detail = detail;
    const r = await h.engine.evaluate({ graph: node.graph, node: node.node.id, port: 'image' });
    expect([...r.errors.values()]).toEqual([]);
    const pixels = Buffer.from((await h.pixels(r.value as ImageValue)).data.buffer);
    return { pixels, count: smokeRunsOf(h.gpu.device)[0].count, note: r.notes?.get(node.node.id) };
  }

  it('is what a new node has, and picks Phone on a phone and Normal elsewhere', async () => {
    expect(def.params.detail.default).toBe('auto');
    const phone = await draw('auto', true);
    const computer = await draw('auto', false);
    expect([phone.count, computer.count]).toEqual([SMOKE_DETAIL.phone, SMOKE_DETAIL.normal]);
    expect(phone.pixels.equals((await draw('phone', false)).pixels)).toBe(true);
    expect(computer.pixels.equals((await draw('normal', false)).pixels)).toBe(true);
    expect([phone.note, computer.note]).toEqual([undefined, undefined]);
  });

  it('a node saved without the setting stays Normal; a heavy choice stays itself and says so on a phone only', async () => {
    const old = await draw(undefined, true);
    expect(old.count).toBe(SMOKE_DETAIL.normal);
    const normal = await draw('normal', true);
    expect(normal.count).toBe(SMOKE_DETAIL.normal);
    expect(normal.note).toBe('Heavy for a phone: set Quality to Automatic');
    expect((await draw('normal', false)).note).toBeUndefined();
    expect((await draw('phone', true)).note).toBeUndefined();
  });
});
