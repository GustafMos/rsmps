import { expect, it } from 'vitest';
import { harness } from '../../testing';
import { sheet, writePng, type Img } from '../../lib/gen-3d-testutil';
import { bakeEdgeDepth, bakeSheets, readCoverageAndSheets } from '../../lib/depth-cut';
import { cameraUniforms, resolveCamera } from '../../lib/gen-3d';
import { rotationZYX } from '../../lib/gen-common';
import imageTo3d from './image-to-3d.node';
import { addNode, connect, createGraph } from '../../graph';
import { gridFor, occupancy, signedField, signedFieldOfImage, silhouetteGrid } from '../../lib/gen-sdf2d';
import { defineNode } from '../../define';
import { DEFAULT_PROJECT, type GraphDoc } from '../../types';

let shared: ReturnType<typeof harness> | null = null;
const H = () => (shared ??= harness());
const proj = { width: 128, height: 128 };
const front = { rotX: 0, rotY: 0, rotZ: 0, cameraType: 'orthographic', scale: 0.5, ambient: 1, specular: 0, ao: 0 };
const defaults = Object.fromEntries(Object.entries(imageTo3d.params ?? {}).map(([k, v]) => [k, (v as { default: unknown }).default]));
const at = (px: Img, x: number, y: number) => {
  const i = (y * px.width + x) * 4;
  return [px.data[i], px.data[i + 1], px.data[i + 2], px.data[i + 3]];
};
const run = async (params: Record<string, unknown>, inputs: Record<string, never>, project = proj) => {
  const t = await H();
  return t.pixels((await t.run('image-to-3d', params, inputs, { project })).image as never);
};

it('a ring-shaped alpha gives a visible hole; the body is opaque', { timeout: 120_000 }, async () => {
  const t = await H();
  const ring = t.fromFn(32, 32, (x, y) => {
    const r = Math.hypot(x - 15.5, y - 15.5);
    return r < 14 && r > 6 ? [220, 40, 40, 255] : [0, 0, 0, 0];
  });
  for (const silhouette of ['blocky', 'smooth']) {
    const px = await run({ ...front, silhouette }, { image: ring as never });
    expect(at(px, 64, 64)[3], silhouette).toBe(0); // the hole
    expect(at(px, 64, 64 - 22)[3], silhouette).toBe(255); // ring body (radius 10 art pixels = 20 texels)
    expect(at(px, 2, 2)[3], silhouette).toBe(0);
  }
});

// Five wall variants = five different shaders to build. A software GPU (CI) builds each in seconds when idle and far slower when other test
// files share the machine, so this one gets more time than the 120 s of the others; the assertions are unchanged.
it('walls take the colour of the edge pixel; darkened and one-colour variants', { timeout: 300_000 }, async () => {
  const t = await H();
  const img = t.fromFn(8, 8, (x) => (x < 4 ? [0, 0, 255, 255] : [0, 255, 0, 255]));
  const side = { ...front, rotY: 90, depth: 0.5, silhouette: 'blocky' };
  const c = at(await run(side, { image: img as never }), 64, 64);
  expect(c[3]).toBe(255);
  expect(c[1]).toBeGreaterThan(200); // the right-hand wall is green
  expect(c[2]).toBeLessThan(60);
  const left = at(await run({ ...side, rotY: -90 }, { image: img as never }), 64, 64);
  expect(left[2]).toBeGreaterThan(200); // seen from the other side the wall is blue
  const dark = at(await run({ ...side, sides: 'darkened', darken: 0.5 }, { image: img as never }), 64, 64);
  expect(dark[1]).toBeLessThan(150);
  const flat = at(await run({ ...side, sides: 'colour', sideColor: [1, 0, 0, 1] }, { image: img as never }), 64, 64);
  expect(flat[0]).toBeGreaterThan(200);
  const wrapped = at(await run({ ...side, sides: 'image', sideColor: [1, 0, 0, 1] }, { image: img as never, side: t.solid(4, 4, [255, 0, 255, 255]) as never }), 64, 64);
  expect(wrapped[0]).toBeGreaterThan(200);
  expect(wrapped[2]).toBeGreaterThan(200);
});

it('a depth map changes the silhouette seen from the side', { timeout: 120_000 }, async () => {
  const t = await H();
  const img = t.solid(16, 16, [200, 200, 200, 255]);
  const bump = t.fromFn(16, 16, (x, y) => {
    const v = Math.hypot(x - 7.5, y - 7.5) < 4 ? 255 : 0;
    return [v, v, v, 255];
  });
  const cfg = { ...front, rotY: 90, depth: 0.2, silhouette: 'smooth' };
  const flat = await run(cfg, { image: img as never });
  const relief = await run({ ...cfg, relief: 0.6 }, { image: img as never, depthMap: bump as never });
  const cols = (px: Img) => {
    let n = 0;
    for (let x = 0; x < 128; x++) for (let y = 0; y < 128; y++) if (px.data[(y * 128 + x) * 4 + 3] > 128) { n++; break; }
    return n;
  };
  expect(cols(relief)).toBeGreaterThan(cols(flat) + 6); // thicker where the bump stands out
});

it('a Back image gives the other side its own picture; backFace colour works', { timeout: 120_000 }, async () => {
  const t = await H();
  const img = t.solid(16, 16, [255, 0, 0, 255]);
  const a = await run({ ...front, rotY: 180, depth: 0.2 }, { image: img as never, back: t.solid(16, 16, [0, 0, 255, 255]) as never });
  expect(at(a, 64, 64)[2]).toBeGreaterThan(200);
  const b = await run({ ...front, rotY: 180, depth: 0.2, backFace: 'colour', backColor: [0, 1, 0, 1] }, { image: img as never });
  expect(at(b, 64, 64)[1]).toBeGreaterThan(200);
});

it('lathe turns a profile into a solid of revolution (turning it about the axis changes nothing)', { timeout: 120_000 }, async () => {
  const t = await H();
  const vase = t.fromFn(32, 32, (x, y) => (Math.abs(x - 15.5) < 3 + 9 * Math.sin((y / 31) * Math.PI) ? [200, 120, 60, 255] : [0, 0, 0, 0]));
  const px = await run({ ...front, mode: 'lathe', silhouette: 'smooth' }, { image: vase as never });
  let wTop = 0;
  let wMid = 0;
  for (let x = 0; x < 128; x++) {
    if (at(px, x, 40)[3] > 128) wTop++;
    if (at(px, x, 64)[3] > 128) wMid++;
  }
  expect(wMid).toBeGreaterThan(wTop + 6);
  const turned = await run({ ...front, mode: 'lathe', rotY: 70, silhouette: 'smooth' }, { image: vase as never });
  let diff = 0;
  for (let i = 3; i < px.data.length; i += 4) diff += Math.abs(px.data[i] - turned.data[i]);
  expect(diff / (px.data.length / 4)).toBeLessThan(2);
});

it('the depth output exists only when asked for and holds the camera distance', { timeout: 120_000 }, async () => {
  const t = await H();
  const img = t.solid(16, 16, [200, 200, 200, 255]);
  const out = await t.run('image-to-3d', { ...front, depth: 0.2 }, { image: img }, { project: proj });
  const d = await t.gpu.read(out.depth as never, false);
  expect(d.length).toBe(128 * 128 * 4);
  const mid = (64 * 128 + 64) * 4;
  expect(d[mid + 3]).toBe(255); // hit
  expect(d[3]).toBe(0); // corner: nothing
});

// (two tests, not one: each draws three high-quality pictures, close to the time limit together on a slow machine)
it('draws a pixel sprite to PNGs', { timeout: 120_000 }, async () => {
  const t = await H();
  const pj = { width: 256, height: 256 };
  const palette = [[230, 80, 70], [250, 200, 60], [90, 200, 120], [80, 140, 240]];
  const sprite = t.fromFn(12, 12, (x, y) => {
      const hole = x > 3 && x < 8 && y > 3 && y < 8 && (x + y) % 2;
      const a = x > 1 && x < 10 && y > 1 && y < 10 && !hole ? 255 : 0;
      const c = palette[((x >> 2) + (y > 6 ? 1 : 0)) % 4];
      return [c[0], c[1], c[2], a];
  });
  const shots: Img[] = [];
  for (const rotY of [20, 50, 80]) shots.push(await run({ rotY, rotX: 20, depth: 0.5, silhouette: 'blocky', scale: 0.7, quality: 'high', shadows: true }, { image: sprite as never }, pj));
  writePng('image-to-3d-sprite', sheet(shots));
});

it('draws a relief logo to PNGs', { timeout: 120_000 }, async () => {
  const t = await H();
  const pj = { width: 256, height: 256 };
  const logo = t.fromFn(64, 64, (x, y) => {
    const r = Math.hypot(x - 31.5, y - 31.5);
    return r < 28 && r > 14 ? [240, 200, 60, 255] : [0, 0, 0, 0];
  });
  const bump = t.fromFn(64, 64, (x, y) => {
    const v = Math.max(0, 1 - Math.abs(Math.hypot(x - 31.5, y - 31.5) - 21) / 7);
    return [v * 255, v * 255, v * 255, 255];
  });
  const logoShots: Img[] = [];
  for (const rotY of [0, 35, 70]) logoShots.push(await run({ rotY, rotX: 15, depth: 0.25, relief: 0.35, silhouette: 'smooth', sides: 'darkened', scale: 0.7, quality: 'high', ao: 0.7 }, { image: logo as never, depthMap: bump as never }, pj));
  writePng('image-to-3d-logo-relief', sheet(logoShots));
});

it('automatic silhouette grid keeps thin lettering on a big canvas, and still follows an art grid', { timeout: 120_000 }, async () => {
  expect(gridFor({ width: 1920, height: 1080 }, 0)).toEqual({ gw: 1024, gh: 576 });
  expect(gridFor({ width: 64, height: 32 }, 0)).toEqual({ gw: 64, gh: 32 });
  expect(gridFor({ width: 192, height: 192, cell: 16 }, 0)).toEqual({ gw: 12, gh: 12 });
  const t = await H();
  // Eight 7-pixel-wide bars, 30 pixels apart, on a 1920 x 1080 canvas: at 256 cells across (7.5 px per cell) the bars broke up.
  const bars = t.fromFn(1920, 1080, (x, y) => (y > 400 && y < 680 && x > 600 && x < 1320 && (x - 600) % 90 < 7 ? [255, 255, 255, 255] : [0, 0, 0, 0]));
  const px = await run({ ...front, scale: 1, depth: 0.05, alphaThreshold: 0 }, { image: bars as never }, { width: 960, height: 540 });
  let runs = 0;
  let prev = false;
  for (let x = 0; x < 960; x++) {
    const on = at(px, x, 270)[3] > 128;
    if (on && !prev) runs++;
    prev = on;
  }
  expect(runs).toBe(8);
});

it('a picture wired into Wall color is shown on the walls', { timeout: 120_000 }, async () => {
  const t = await H();
  const art = t.solid(16, 16, [200, 200, 200, 255]);
  const wall = t.fromFn(32, 32, (x) => (x < 16 ? [255, 0, 0, 255] : [0, 0, 255, 255]));
  const px = await run({ ...front, sides: 'colour', mode: 'extrude', depth: 1.2, rotY: 60 }, { image: art as never, sideColor: wall as never });
  let red = 0;
  let blue = 0;
  for (let i = 0; i < px.data.length; i += 4) {
    if (px.data[i + 3] < 250) continue;
    if (px.data[i] > px.data[i + 2] + 60) red++;
    if (px.data[i + 2] > px.data[i] + 60) blue++;
  }
  expect(red + blue).toBeGreaterThan(50);
});

// --- speed work: the limited-reach distance field must give the same picture as the full one --------------------------------------
const half = (h: number) => {
  const e = (h >> 10) & 31;
  const m = h & 1023;
  const sg = h & 0x8000 ? -1 : 1;
  return e === 0 ? sg * m * 2 ** -24 : sg * (1 + m / 1024) * 2 ** (e - 15);
};

it('the limited-reach field equals the full field near the edge and never overshoots far from it', { timeout: 120_000 }, async () => {
  const t = await H();
  const W = 240;
  const Hh = 135;
  const ring = t.fromFn(W, Hh, (x, y) => {
    const r = Math.hypot(x - W / 2, (y - Hh / 2) * 1.2);
    return r < 60 && r > 25 ? [9, 9, 9, 255] : [0, 0, 0, 0];
  });
  const grid = gridFor(ring, 0);
  const occ = occupancy(t.gpu as never, ring, grid, { threshold: 0.5, fromBrightness: false, nearest: false });
  const full = await t.gpu.readFloat(signedField(t.gpu as never, occ, true));
  const lim = await t.gpu.readFloat(signedField(t.gpu as never, occ, true, 64));
  const one = await t.gpu.readFloat(signedFieldOfImage(t.gpu as never, ring, grid, 0.5, 64));
  let worstNear = 0;
  let worstOne = 0;
  for (let i = 0; i < W * Hh; i++) {
    const a = half(full[i * 4]);
    const b = half(lim[i * 4]);
    worstOne = Math.max(worstOne, Math.abs(b - half(one[i * 4])));
    if (Math.abs(a) < 63) worstNear = Math.max(worstNear, Math.abs(a - b));
    else expect(Math.abs(b)).toBeLessThanOrEqual(Math.abs(a) + 0.15); // far away: never larger than the full field (beyond half-float rounding)
  }
  expect(worstNear).toBeLessThan(0.1);
  expect(worstOne).toBeLessThan(0.01); // folding the occupancy pass in changes nothing
});

// Sample points (x, y, r, g, b, a) of pictures rendered before the field was made cheaper. `relief` was taken again when the Join march
// stopped running into steep walls: the old points held dark rings on the bump. Its bump reaches the ring's outline, so it is drawn with
// Edge depth off.
const GOLDEN: Record<string, number[][]> = {"default-logo":[[242,100,191,159,159,8],[253,104,108,212,199,255],[243,107,255,209,55,255],[258,109,175,214,107,255],[264,111,242,216,147,255],[262,113,227,216,177,255],[252,115,129,213,200,255],[233,117,176,208,216,255],[210,119,155,204,229,255],[249,120,111,212,29,255],[216,122,241,205,37,255],[250,123,129,213,78,255],[209,125,166,204,84,255],[241,126,54,70,75,255],[270,127,17,70,42,255],[223,129,19,70,43,255],[259,130,239,217,193,255],[216,132,26,205,208,255],[258,133,236,217,239,255],[214,135,13,205,224,255],[256,136,224,216,33,255],[212,138,251,205,57,255],[252,139,192,215,77,255],[205,141,177,204,107,255],[236,142,35,211,122,255],[264,143,8,70,33,255],[216,145,73,206,171,255],[245,146,138,214,182,255],[275,147,13,70,14,255],[233,149,23,210,229,255],[267,150,3,70,47,255],[232,152,21,210,24,255],[270,153,3,70,48,255],[244,155,151,214,64,255],[226,157,222,209,101,255],[218,159,141,207,137,255],[220,161,51,70,47,255],[234,163,7,70,47,255],[225,166,32,64,32,8],[242,170,60,53,53,34]],"bevel":[[238,103,146,170,182,21],[253,106,96,199,31,255],[230,109,114,207,73,255],[231,111,132,207,109,255],[223,113,44,206,135,255],[261,114,225,222,197,255],[239,116,159,145,128,255],[272,117,114,96,63,255],[242,119,116,95,95,255],[270,120,17,144,156,255],[231,122,44,76,91,255],[255,123,180,215,82,255],[209,125,156,194,76,255],[231,126,32,70,6,255],[259,127,231,216,147,255],[216,129,58,243,196,255],[259,130,238,217,193,255],[218,132,73,222,217,255],[265,133,49,201,214,255],[224,135,22,82,83,255],[271,136,17,70,76,255],[227,138,23,81,88,255],[271,139,16,70,88,255],[227,141,35,93,11,255],[265,142,13,117,42,255],[220,144,113,208,153,255],[241,145,95,213,167,255],[262,146,2,113,74,255],[214,148,59,206,219,255],[237,149,64,212,228,255],[262,150,88,70,60,255],[223,152,174,208,27,255],[251,153,129,141,107,255],[221,155,143,189,61,255],[255,156,69,70,2,255],[237,158,48,151,65,255],[228,160,156,137,80,255],[231,162,119,95,61,255],[247,164,35,70,34,255],[242,168,9,68,43,30]],"relief":[[226,91,148,150,154,255],[234,96,112,89,114,255],[243,99,53,94,36,255],[228,102,69,89,17,255],[250,104,127,133,125,255],[206,107,118,99,92,255],[212,109,6,101,88,255],[210,111,127,101,106,255],[202,113,116,111,18,255],[262,114,65,131,165,255],[245,116,55,211,209,255],[223,118,34,122,134,255],[197,120,94,98,79,255],[247,121,120,109,111,255],[212,123,144,115,59,255],[260,124,7,120,93,255],[222,126,51,156,79,255],[267,127,23,111,80,255],[227,129,22,70,29,255],[270,130,17,70,55,255],[228,132,20,70,39,255],[274,133,17,70,51,255],[233,135,21,70,35,255],[279,136,17,70,42,255],[240,138,87,97,83,255],[202,140,21,142,150,255],[249,141,118,107,86,255],[216,143,56,144,116,255],[265,144,8,70,33,255],[236,146,70,97,5,255],[211,148,97,94,50,255],[264,149,1,70,51,255],[245,151,54,61,6,255],[233,153,36,70,30,255],[229,155,24,70,40,255],[234,157,29,70,37,255],[251,159,56,70,16,255],[229,162,85,70,49,255],[235,165,9,70,48,255],[242,170,138,138,138,255]]};

it('pictures are unchanged by the faster field (sample points from before the change)', { timeout: 120_000 }, async () => {
  const t = await H();
  const W = 480;
  const Hh = 270;
  const logo = t.fromFn(W, Hh, (x, y) => {
    const r = Math.hypot(x - W / 2, (y - Hh / 2) * 1.2);
    return r < 120 && r > 50 ? [(x * 3) & 255, 200, (y * 5) & 255, 255] : [0, 0, 0, 0];
  });
  const bump = t.fromFn(W, Hh, (x, y) => {
    const v = Math.max(0, 1 - Math.abs(Math.hypot(x - W / 2, y - Hh / 2) - 90) / 30) * 255;
    return [v, v, v, 255];
  });
  const base = { rotX: 25, rotY: 35, scale: 0.6, cameraType: 'perspective', fov: 30, depth: 0.3 };
  const cases: [string, Record<string, unknown>, Record<string, never>][] = [
    ['default-logo', base, { image: logo as never }],
    ['bevel', { ...base, bevel: 0.08 }, { image: logo as never }],
    ['relief', { ...base, relief: 0.3, jumps: 'join', edgeDepth: 0 }, { image: logo as never, depthMap: bump as never }],
  ];
  for (const [name, params, inputs] of cases) {
    const px = await run(params, inputs, { width: W, height: Hh });
    let bad = 0;
    for (const [x, y, ...want] of GOLDEN[name]) {
      const got = at(px, x, y);
      if (got.some((v, i) => Math.abs(v - want[i]) > 6)) bad++;
    }
    expect(bad, name).toBeLessThanOrEqual(2); // a couple of edge pixels may differ
  }
});

// --- live pictures: a coarser automatic outline ---------------------------------------------------------------------------------
/** A stand-in camera: the `liveTick` param is what marks a source as live. Draws a ring with thin spokes. */
const liveRing = defineNode({
  id: 'i3d-live',
  title: 'live',
  category: 'input',
  description: 'a stand-in camera',
  inputs: {},
  outputs: { image: { type: 'image' } },
  params: { liveTick: { type: 'string', default: '', label: 'Live tick', visibleIf: () => false } },
  render: (ctx) => ({
    image: ctx.gpu.pass({
      label: 'i3d-live',
      size: ctx.canvas,
      wgsl: `fn fx(uv: vec2f, px: vec2f) -> vec4f { let q = px - u.size * 0.5; let d = length(q); let a = max(step(d, 150.0) * step(90.0, d), step(d, 170.0) * step(fract(atan2(q.y, q.x) * 6.0), 0.12)); return vec4f(0.8 * a, 0.5 * a, 0.2 * a, a); }`,
    }),
  }),
});

it('the automatic grid is capped on a live picture only; art grids and typed numbers are kept', () => {
  expect(silhouetteGrid({ width: 1920, height: 1080 }, 0, false)).toEqual({ gw: 1024, gh: 576 });
  expect(silhouetteGrid({ width: 1920, height: 1080 }, 0, true)).toEqual({ gw: 256, gh: 144 });
  expect(silhouetteGrid({ width: 1080, height: 1920 }, 0, true)).toEqual({ gw: 144, gh: 256 });
  expect(silhouetteGrid({ width: 64, height: 32 }, 0, true)).toEqual({ gw: 64, gh: 32 });
  expect(silhouetteGrid({ width: 1920, height: 1080, cell: 4 }, 0, true)).toEqual({ gw: 480, gh: 270 });
  expect(silhouetteGrid({ width: 1920, height: 1080 }, 1024, true)).toEqual({ gw: 1024, gh: 576 });
});

it('a live picture uses the coarse outline; typing 1024 gives the still-picture result', { timeout: 120_000 }, async () => {
  const t = await harness([liveRing]);
  const shot = async (live: boolean, resolution: number) => {
    const graph: GraphDoc = {
      schema: 'rsmps/graph',
      version: 2,
      name: 'live',
      project: { ...DEFAULT_PROJECT, width: 640, height: 360 },
      nodes: [
        { id: 'src', type: 'i3d-live', x: 0, y: 0, params: live ? { liveTick: '1' } : {} },
        { id: 'solid', type: 'image-to-3d', x: 0, y: 0, params: { ...front, scale: 1, resolution } },
      ],
      edges: [{ id: 'e', from: { node: 'src', port: 'image' }, to: { node: 'solid', port: 'image' } }],
    };
    return (await t.pixels((await t.evalGraph(graph, 'solid')) as never)).data;
  };
  const still = await shot(false, 0);
  const coarse = await shot(true, 0);
  expect(coarse).toEqual(await shot(false, 256));
  expect(coarse).not.toEqual(still);
  expect(await shot(true, 1024)).toEqual(still);
});

// --- Depth jumps: Cut ----------------------------------------------------------------------------------------------------------
/** A disc at depth 0.9 on a wall at depth 0.2, with the soft 5-cell ramp a depth map has at an edge. */
const jumpScene = async () => {
  const t = await H();
  const N = 128;
  const sd = (x: number, y: number) => Math.hypot(x - 63.5, y - 63.5) - 30;
  const pic = t.fromFn(N, N, (x, y) => (sd(x, y) < 0 ? [220, 60, 40, 255] : [40, 90, 200, 255]));
  const depth = t.fromFn(N, N, (x, y) => {
    const v = 255 * (0.9 - 0.7 * Math.min(1, Math.max(0, (sd(x, y) + 2.5) / 5)));
    return [v, v, v, 255];
  });
  return { image: pic as never, depthMap: depth as never };
};
const relief = { ...front, relief: 0.6, depth: 0.2, silhouette: 'smooth' };

/** Distances of the depth output along the middle row (0 = nothing hit). */
const depthRow = async (params: Record<string, unknown>, inputs: Record<string, never>) => {
  const t = await H();
  const out = await t.run('image-to-3d', params, inputs, { project: proj });
  const d = await t.gpu.readFloat(out.depth as never);
  return Array.from({ length: 128 }, (_, x) => (half(d[(64 * 128 + x) * 4 + 3]) > 0.5 ? half(d[(64 * 128 + x) * 4]) : 0));
};
/** Columns with nothing in them between the first and the last column that has something: a gap seen from the side. */
const gapColumns = (px: Img) => {
  const used = Array.from({ length: px.width }, (_, x) => {
    for (let y = 0; y < px.height; y++) if (px.data[(y * px.width + x) * 4 + 3] > 128) return true;
    return false;
  });
  return used.slice(used.indexOf(true), used.lastIndexOf(true)).filter((u) => !u).length;
};

it('Depth jumps Cut leaves a real gap seen from the side; Join keeps one solid block; jump size 1 cuts nothing', { timeout: 300_000 }, async () => {
  const inputs = await jumpScene();
  const side = { ...relief, rotY: 90 };
  // the disc sheet ends 0.44 in front, the wall sheet starts 0.22 in front: a gap of 0.22 units, about 7 pixels
  expect(gapColumns(await run({ ...side, jumps: 'cut' }, inputs))).toBeGreaterThan(4);
  expect(gapColumns(await run({ ...side, jumps: 'join' }, inputs))).toBe(0);
  expect(gapColumns(await run({ ...side, jumps: 'cut', jumpSize: 1 }, inputs))).toBe(0);
});

it('seen from the front Cut has two depths and nothing between them, and no holes; Join has the slope', { timeout: 300_000 }, async () => {
  const inputs = await jumpScene();
  for (const silhouette of ['smooth', 'blocky']) {
    const cut = await depthRow({ ...relief, silhouette, jumps: 'cut' }, inputs);
    const hit = cut.filter((v) => v > 0);
    const near = Math.min(...hit);
    const far = Math.max(...hit);
    expect(far - near, silhouette).toBeCloseTo(0.42, 1);
    expect(hit.filter((v) => v > near + 0.03 && v < far - 0.03), silhouette).toEqual([]);
    const first = cut.findIndex((v) => v > 0);
    expect(cut.slice(first, first + hit.length).every((v) => v > 0), silhouette).toBe(true);
  }
  const join = (await depthRow({ ...relief, jumps: 'join' }, inputs)).filter((v) => v > 0);
  expect(join.filter((v) => v > Math.min(...join) + 0.03 && v < Math.max(...join) - 0.03).length).toBeGreaterThan(2);
});

it('no holes anywhere when a cut object is turned a little (30 and 60 degrees look through the gap only)', { timeout: 300_000 }, async () => {
  const inputs = await jumpScene();
  for (const rotY of [0, 30, 60]) {
    const px = await run({ ...relief, rotY, jumps: 'cut' }, inputs);
    // the disc itself (the middle of the front sheet) is always solid, without pinholes
    const cx = Math.round(64 - Math.sin((rotY * Math.PI) / 180) * 0.64 * 32);
    for (let y = 56; y <= 72; y++) for (let x = cx - 3; x <= cx + 3; x++) expect(at(px, x, y)[3], `${rotY} ${x},${y}`).toBe(255);
  }
});

it('a node saved before Depth jumps existed is drawn as Join, pixel for pixel', { timeout: 300_000 }, async () => {
  const t = await H();
  const inputs = await jumpScene();
  let g = createGraph('old');
  g.project = { ...g.project, ...proj };
  const n = addNode(g, t.registry, 'image-to-3d', { x: 0, y: 0 }, { ...relief, rotY: 40 });
  g = n.graph;
  expect(n.node.params.jumps).toBe('cut'); // a new node starts cut
  for (const [port, img] of [['image', inputs.image], ['depthMap', inputs.depthMap]] as const) {
    const s = addNode(g, t.registry, t.source(img));
    g = connect(s.graph, t.registry, { node: s.node.id, port: 'out' }, { node: n.node.id, port });
  }
  const shot = async (patch: Record<string, unknown> | null) => {
    const graph = {
      ...g,
      nodes: g.nodes.map((nd) => (nd.id !== n.node.id ? nd : { ...nd, params: patch ? { ...nd.params, ...patch } : Object.fromEntries(Object.entries(nd.params).filter(([k]) => k !== 'jumps' && k !== 'jumpSize')) })),
    };
    return (await t.pixels((await t.evalGraph(graph, n.node.id, { port: 'image' })) as never)).data;
  };
  const old = await shot(null);
  expect(old).toEqual(await shot({ jumps: 'join' }));
  expect(old).not.toEqual(await shot({ jumps: 'cut' }));
});

it('a smooth depth gradient (dome, tilted plane) is not cut at the default jump size; a step is', { timeout: 120_000 }, async () => {
  const t = await H();
  const N = 256;
  const map = (f: (x: number, y: number) => number) => t.fromFn(N, N, (x, y) => { const v = 255 * f(x, y); return [v, v, v, 255]; });
  const cells = async (depth: ReturnType<typeof map>) => {
    const sheet = bakeSheets(t.gpu as never, depth, { gw: N, gh: N }, 0.15);
    const d = await t.gpu.readFloat(sheet);
    let n = 0;
    for (let i = 0; i < N * N; i++) if (half(d[i * 4 + 2]) !== 0) n++;
    return n;
  };
  expect(await cells(map((x, y) => 0.2 + 0.3 * Math.sqrt(Math.max(0, 1 - Math.hypot(x - 127.5, y - 127.5) ** 2 / 100 ** 2))))).toBe(0);
  expect(await cells(map((x, y) => (x + y) / (2 * N)))).toBe(0);
  expect(await cells(map((x) => (x < 128 ? 0.8 : 0.3)))).toBeGreaterThan(N);
});

// --- a live depth map: steep walls (Join) and noise -----------------------------------------------------------------------------
/** A near disc (0.9) on a far floor (0.2) with a soft edge of 4 % of the width, as a depth model gives it; `noise` is new per `seed`. */
const stepDepth = (N: number, x: number, y: number) => {
  const t = Math.min(1, Math.max(0, (Math.hypot(x + 0.5 - N / 2, y + 0.5 - N / 2) - N * 0.22) / (N * 0.04) + 0.5));
  return 0.9 - 0.7 * t * t * (3 - 2 * t);
};
const hash = (x: number, y: number, s: number) => {
  const v = Math.sin(x * 12.9898 + y * 78.233 + s * 37.719) * 43758.5453;
  return v - Math.floor(v);
};
const steps = async (N: number, noise: number, seed: number) => {
  const t = await H();
  const pic = t.fromFn(N, N, (x, y) => (Math.hypot(x + 0.5 - N / 2, y + 0.5 - N / 2) < N * 0.22 ? [220, 60, 40, 255] : [40, 90, 200, 255]));
  const depth = t.fromFn(N, N, (x, y) => {
    const v = Math.round(255 * Math.min(1, Math.max(0, stepDepth(N, x, y) + 2 * noise * (hash(x >> 1, y >> 1, seed) - 0.5))));
    return [v, v, v, 255];
  });
  return { image: pic as never, depthMap: depth as never };
};
const steep = { ...front, rotY: 35, relief: 0.5, depth: 0.2, silhouette: 'smooth' };

it('Join: a steep wall is marched without running into it (no dark rings)', { timeout: 120_000 }, async () => {
  const t = await H();
  const N = 192;
  const inputs = await steps(N, 0, 0);
  const params = { ...steep, jumps: 'join' };
  const out = await t.run('image-to-3d', params, inputs, { project: { width: N, height: N } });
  const d = await t.gpu.readFloat(out.depth as never);
  // the truth, marched on the CPU in tiny steps: the solid is behind the front relief and before the flat back
  const cam = cameraUniforms(resolveCamera({ ...defaults, ...params } as never, null, N, N), N, N) as unknown as Record<string, number[]> & { orthoHalf: number };
  const R = rotationZYX(0, 35, 0);
  const local = (v: number[]) => [R[0] * v[0] + R[3] * v[1] + R[6] * v[2], R[1] * v[0] + R[4] * v[1] + R[7] * v[2], R[2] * v[0] + R[5] * v[1] + R[8] * v[2]];
  const map = Float64Array.from({ length: N * N }, (_, i) => Math.round(255 * stepDepth(N, i % N, Math.floor(i / N))) / 255);
  const lum = (u: number, v: number) => {
    const x = Math.min(N - 1, Math.max(0, u * N - 0.5));
    const y = Math.min(N - 1, Math.max(0, v * N - 0.5));
    const [x0, y0] = [Math.floor(x), Math.floor(y)];
    const [x1, y1] = [Math.min(N - 1, x0 + 1), Math.min(N - 1, y0 + 1)];
    const top = map[y0 * N + x0] * (1 - x + x0) + map[y0 * N + x1] * (x - x0);
    const bottom = map[y1 * N + x0] * (1 - x + x0) + map[y1 * N + x1] * (x - x0);
    return top * (1 - y + y0) + bottom * (y - y0);
  };
  const truth = new Float64Array(N * N);
  for (let py = 0; py < N; py++) {
    for (let px = 0; px < N; px++) {
      const uf = [(px + 0.5 - N / 2) / (N / 2), -(py + 0.5 - N / 2) / (N / 2)];
      const ro = local([0, 1, 2].map((i) => cam.camPos[i] + (cam.camRight[i] * uf[0] + cam.camUp[i] * uf[1]) * cam.orthoHalf));
      const rd = local(cam.camFwd);
      const reach = Math.hypot(...ro);
      for (let s = reach - 2; s < reach + 2; s += 0.002) {
        const [x, y, z] = [0, 1, 2].map((i) => ro[i] + rd[i] * s);
        if (Math.abs(x) <= 1 && Math.abs(y) <= 1 && z <= 0.1 && -z <= 0.1 + 0.5 * lum(x / 2 + 0.5, 0.5 - y / 2)) {
          truth[py * N + px] = s;
          break;
        }
      }
    }
  }
  // pixels away from the outlines and overlaps, where one pixel more or less is no fault
  let seen = 0;
  let wrong = 0;
  for (let y = 1; y < N - 1; y++) {
    for (let x = 1; x < N - 1; x++) {
      const at = y * N + x;
      if (![-N - 1, -N, -N + 1, -1, 0, 1, N - 1, N, N + 1].every((o) => truth[at + o] > 0 && Math.abs(truth[at + o] - truth[at]) < 0.06)) continue;
      seen++;
      if (half(d[at * 4 + 3]) < 0.5 || Math.abs(half(d[at * 4]) - truth[at]) > 0.02) wrong++;
    }
  }
  expect(seen).toBeGreaterThan(3000);
  console.info(`[join wall] ${wrong} of ${seen} pixels off`);
  expect(wrong / seen).toBeLessThan(0.002);
});

/** Mean difference and the number of strongly different pixels between two seeds of a noisy depth map. */
const seedsDiffer = async (jumps: 'cut' | 'join') => {
  const N = 192;
  const project = { width: N, height: N };
  const a = await run({ ...steep, scale: 0.9, rotY: 55, jumps }, await steps(N, 0.012, 1), project);
  const b = await run({ ...steep, scale: 0.9, rotY: 55, jumps }, await steps(N, 0.012, 2), project);
  let sum = 0;
  let strong = 0;
  for (let i = 0; i < a.data.length; i += 4) {
    let m = 0;
    for (let c = 0; c < 4; c++) m = Math.max(m, Math.abs(a.data[i + c] - b.data[i + c]));
    sum += m;
    const x = (i / 4) % N;
    const y = Math.floor(i / 4 / N);
    // the box holds the cut lines around the disc; the outline of the whole picture moves with the noise by itself
    if (m > 48 && x >= 34 && x <= 140 && y >= 40 && y <= 152) strong++;
  }
  console.info(`[noisy ${jumps}] mean ${(sum / (N * N)).toFixed(3)}, strong ${strong}`);
  return { mean: sum / (N * N), strong };
};

it('Join: noise in the depth moves the picture only as far as it moves the surface (no stripes)', { timeout: 120_000 }, async () => {
  const r = await seedsDiffer('join');
  expect(r.mean).toBeLessThan(0.6); // 0.32 measured
});

it('Cut: noise in the depth leaves the cut lines steady', { timeout: 120_000 }, async () => {
  const r = await seedsDiffer('cut');
  expect(r.strong).toBeLessThan(125); // 105 measured, 159 with the side and the plateau values read from single cells
});

// --- Edge depth: a depth map whose edge does not line up with the cut-out's --------------------------------------------------------
/** A figure with thin parts (head, torso, a raised arm, legs apart) as capsules: ax, ay, bx, by, radius on a 256 px picture. */
const LIMBS = [[128, 100, 128, 160, 26], [128, 58, 128, 58, 18], [128, 70, 128, 92, 8], [145, 105, 200, 52, 7], [108, 105, 74, 158, 8], [118, 170, 96, 232, 10], [138, 170, 160, 232, 10]];
const figureDist = (x: number, y: number) =>
  Math.min(...LIMBS.map(([ax, ay, bx, by, r]) => {
    const vx = bx - ax;
    const vy = by - ay;
    const t = Math.max(0, Math.min(1, ((x - ax) * vx + (y - ay) * vy) / (vx * vx + vy * vy || 1)));
    return Math.hypot(x - ax - vx * t, y - ay - vy * t) - r;
  }));
const F = 256;
/** The distance to the outline of the whole figure (the limbs overlap, so not the smallest of theirs), negative inside. */
let outline: Float64Array | null = null;
const outlineDist = () => {
  if (outline) return outline;
  const inside = Uint8Array.from({ length: F * F }, (_, i) => (figureDist((i % F) + 0.5, Math.floor(i / F) + 0.5) < 0 ? 1 : 0));
  const edge: number[][] = [];
  for (let y = 1; y < F - 1; y++) for (let x = 1; x < F - 1; x++) if (inside[y * F + x] && [-1, 1, -F, F].some((o) => !inside[y * F + x + o])) edge.push([x, y]);
  return (outline = Float64Array.from(inside, (v, i) => {
    let best = 1e9;
    for (const [x, y] of edge) best = Math.min(best, ((i % F) - x) ** 2 + (Math.floor(i / F) - y) ** 2);
    return v ? -Math.sqrt(best) - 0.5 : Math.sqrt(best) - 0.5;
  }));
};
/** The figure cut out, near (0.8) before a far background (0.2). The depth's figure is `grow` px larger and `shift` px to the right. */
const figure = async (grow: number, shift: number, noise = 0, seed = 0) => {
  const t = await H();
  const pic = t.fromFn(F, F, (x, y) => [220, 80 + (x >> 2), 40, Math.round(255 * Math.max(0, Math.min(1, 0.5 - figureDist(x + 0.5, y + 0.5))))]);
  const depth = t.fromFn(F, F, (x, y) => {
    const dist = outlineDist()[y * F + Math.max(0, Math.round(x - shift))];
    const s = Math.max(0, Math.min(1, (dist - grow) / (0.03 * F) + 0.5));
    const v = Math.round(255 * Math.max(0, Math.min(1, 0.8 - 0.6 * s * s * (3 - 2 * s) + 2 * noise * (hash(x >> 1, y >> 1, seed) - 0.5))));
    return [v, v, v, 255];
  });
  return { image: pic as never, depthMap: depth as never };
};
const turned = { ...steep, rotY: 35, scale: 0.9, sides: 'darkened' };
const shoot = async (params: Record<string, unknown>, inputs: Record<string, never>) => {
  const t = await H();
  const out = await t.run('image-to-3d', params, inputs, { project: { width: F, height: F } });
  const d = await t.gpu.readFloat(out.depth as never);
  return { px: await t.pixels(out.image as never), d: Array.from({ length: F * F }, (_, i) => (half(d[i * 4 + 3]) > 0.5 ? half(d[i * 4]) : 0)) };
};
/**
 * The figure with a depth map that fits it: flat and near everywhere, so no rim can fall back. `far` counts front-view pixels near the
 * background's level, `off` turned-view pixels that differ from that clean object.
 */
const againstClean = async (jumps: 'cut' | 'join') => {
  const t = await H();
  const clean = { image: (await figure(0, 0)).image, depthMap: t.solid(F, F, [204, 204, 204, 255]) as never };
  const ref = await shoot({ ...turned, jumps, edgeDepth: 0 }, clean);
  const level = Math.min(...(await shoot({ ...turned, rotY: 0, jumps, edgeDepth: 0 }, clean)).d.filter((v) => v > 0));
  return async (inputs: Record<string, never>, edgeDepth: number) => {
    const at35 = await shoot({ ...turned, jumps, edgeDepth }, inputs);
    const front0 = await shoot({ ...turned, rotY: 0, jumps, edgeDepth }, inputs);
    return {
      far: front0.d.filter((v) => v > level + 0.09).length,
      off: at35.d.filter((v, i) => (v > 0) !== (ref.d[i] > 0) || Math.abs(v - ref.d[i]) > 0.04).length,
      front: front0.d,
      level,
      px: at35.px,
      ref: ref.px,
    };
  };
};

for (const jumps of ['cut', 'join'] as const) {
  it(`Edge depth, ${jumps}: a depth edge that is eroded or shifted leaves no background depth in the rim`, { timeout: 300_000 }, async () => {
    const measure = await againstClean(jumps);
    const shots: Img[] = [];
    for (const [name, grow, shift] of [['eroded', -0.015 * F, 0], ['shifted', 0, 0.02 * F], ['dilated', 0.03 * F, 0]] as const) {
      const inputs = await figure(grow, shift);
      const before = await measure(inputs, 0);
      const after = await measure(inputs, 0.03);
      console.info(`[edge ${jumps} ${name}] far-level ${before.far} -> ${after.far}, off the clean object ${before.off} -> ${after.off}`);
      expect(after.far, name).toBeLessThan(20);
      expect(after.off, name).toBeLessThan(400); // one clean wall (of about 12000 pixels hit)
      if (name !== 'dilated') {
        expect(before.far, name).toBeGreaterThan(500);
        expect(before.off, name).toBeGreaterThan(1000);
        // the raised arm, 14 px thick (thinner than twice the band), keeps the figure's depth
        for (const x of [160, 175, 190]) expect(Math.abs(after.front[Math.round(105 - (x - 145) * (53 / 55)) * F + x] - after.level), `${name} arm ${x}`).toBeLessThan(0.05);
      }
      if (!shots.length) shots.push(after.ref);
      shots.push(before.px, after.px);
    }
    writePng(`image-to-3d-edge-${jumps}`, sheet(shots));
  });
}

it('Edge depth: two noise seeds differ in fewer pixels', { timeout: 300_000 }, async () => {
  for (const jumps of ['cut', 'join'] as const) {
    const differ = async (edgeDepth: number) => {
      const a = (await shoot({ ...turned, jumps, edgeDepth }, await figure(-0.015 * F, 0, 0.012, 1))).px.data;
      const b = (await shoot({ ...turned, jumps, edgeDepth }, await figure(-0.015 * F, 0, 0.012, 2))).px.data;
      let n = 0;
      for (let i = 0; i < a.length; i += 4) if (Math.max(...[0, 1, 2, 3].map((c) => Math.abs(a[i + c] - b[i + c]))) > 48) n++;
      return n;
    };
    const before = await differ(0);
    const after = await differ(0.03);
    console.info(`[edge ${jumps} noise] strongly differing pixels ${before} -> ${after}`);
    expect(after, jumps).toBeLessThan(before * 0.75);
  }
});

it('Edge depth: a jump inside the figure is still cut, right up to the outline', { timeout: 300_000 }, async () => {
  const t = await H();
  // a square cut-out; across it, from outline to outline, an arm that is nearer (0.9) than the chest (0.4)
  const pic = t.fromFn(F, F, (x, y) => (x >= 48 && x < 208 && y >= 48 && y < 208 ? [200, 120, 60, 255] : [0, 0, 0, 0]));
  const depth = t.fromFn(F, F, (x, y) => {
    const v = x >= 48 && x < 208 && y >= 48 && y < 208 ? (y >= 112 && y < 144 ? 230 : 102) : 0;
    return [v, v, v, 255];
  });
  const inputs = { image: pic as never, depthMap: depth as never };
  const params = { ...front, relief: 0.5, depth: 0.2, silhouette: 'smooth', scale: 1, jumps: 'cut' };
  const off = (await shoot({ ...params, edgeDepth: 0 }, inputs)).d;
  const on = (await shoot({ ...params, edgeDepth: 0.03 }, inputs)).d;
  for (const x of [51, 128, 204]) {
    for (const y of [70, 106, 118, 128, 138, 150, 190]) expect(Math.abs(on[y * F + x] - on[y * F + 128]), `${x},${y}`).toBeLessThan(0.02);
    expect(on[106 * F + x] - on[118 * F + x], `step at ${x}`).toBeGreaterThan(0.2);
  }
  // far from the outline nothing changes
  for (let y = 70; y < 186; y++) for (let x = 70; x < 186; x++) expect(on[y * F + x]).toBe(off[y * F + x]);
});

it('Edge depth leaves a picture without transparency byte-identical', { timeout: 300_000 }, async () => {
  const t = await H();
  const inputs = { image: t.fromFn(F, F, (x, y) => [x, y, 128, 255]) as never, depthMap: (await figure(0, 0)).depthMap };
  for (const jumps of ['cut', 'join']) {
    const off = await shoot({ ...turned, jumps, edgeDepth: 0 }, inputs);
    const on = await shoot({ ...turned, jumps, edgeDepth: 0.1 }, inputs);
    expect(on.px.data, jumps).toEqual(off.px.data);
    expect(on.d, jumps).toEqual(off.d);
  }
});

it('Edge depth reaches the 3D Model sheets too', { timeout: 120_000 }, async () => {
  const t = await H();
  const inputs = await figure(-0.015 * F, 0);
  const grid = { gw: F, gh: F };
  const farCells = async (edgeDepth: number) => {
    const edge = bakeEdgeDepth(t.gpu as never, inputs.image, inputs.depthMap, edgeDepth, 0.5);
    const read = await readCoverageAndSheets(t.gpu as never, inputs.image, inputs.depthMap, grid, false, 0.15, edge);
    return read.depth.filter((d, i) => read.coverage[i] > 0.5 && d < 0.62).length;
  };
  const before = await farCells(0);
  expect(before).toBeGreaterThan(500);
  expect(await farCells(0.03)).toBeLessThan(20);
});
