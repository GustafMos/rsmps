/**
 * The edges of a near thing when Rain is seen through a wired camera (lib/rain-depth/silhouette.ts). The scene is a person at a webcam with
 * a raised hand, and the depth comes as Live Depth gives it: a small map (392 x 224) with soft edges that sit a little beside the picture's and
 * wobble from picture to picture, noise on top, enlarged to the picture's size with Edge snap.
 * RAIN_SHOTS=<folder> also saves pictures.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { deflateSync, crc32 } from 'node:zlib';
import { afterAll, describe, expect, it } from 'vitest';
import { orbitBy, withWorkCamera } from '../../../ui/viewer/orbitView';
import { addNode, connect, createGraph, setParam } from '../../graph';
import { enlargeDepth } from '../../lib/depth-show';
import { liveViews, reaim } from '../../lib/live-view';
import { clearRainRuns, rainRunsOf } from '../../lib/rain-depth/sim';
import type { EdgeMemory } from '../../lib/rain-depth/silhouette';
import { harness, type Harness, type Pixels } from '../../testing';
import type { CameraValue, GraphDoc, ImageValue } from '../../types';

const T = { timeout: 600_000 };
const SHOTS = process.env.RAIN_SHOTS;
const W = Number(process.env.RAIN_W ?? 640);
const H = (W * 9) / 16;
const MW = 392;
const MH = 224;
const FRAMES = Number(process.env.RAIN_FRAMES ?? 10);

interface Scene {
  /** The person's sideways shift, in shares of the picture's width. */
  dx: number;
  /** Where the raised hand is (its centre, shares of the picture). */
  hand: [number, number];
  /** Depth as Live Depth gives it (soft, wobbling, noisy); without: exact and at full size. */
  rough: boolean;
  /** Which picture this is: seeds the noise and the wobble. */
  n: number;
}

/** Distance to the segment a..b, in picture heights. */
function seg(x: number, y: number, ax: number, ay: number, bx: number, by: number): number {
  const t = Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2)));
  return Math.hypot(x - ax - (bx - ax) * t, y - ay - (by - ay) * t);
}

/** 0 wall, 1 skin, 2 shirt. */
function partAt(s: Scene, u: number, v: number): number {
  const A = 16 / 9;
  const x = (u - 0.5 - s.dx) * A;
  const y = v;
  // the hand: palm and four fingers
  const hx = (u - s.hand[0]) * A;
  const hy = v - s.hand[1];
  if (Math.hypot(hx / 0.055, hy / 0.065) < 1) return 1;
  for (let k = 0; k < 4; k++) if (seg(hx, hy, (k - 1.5) * 0.028, -0.03, (k - 1.5) * 0.045, -0.15) < 0.014) return 1;
  if (Math.hypot(x / 0.155, (y - 0.34) / 0.2) < 1) return 1;
  if (Math.abs(x) < 0.07 && y > 0.45 && y < 0.62) return 1;
  const t = (y - 0.56) / 0.44;
  if (t > 0 && Math.abs(x) < 0.12 + 0.36 * Math.sin((Math.min(1, t) * Math.PI) / 2) ** 0.6) return 2;
  // the arm up to the hand
  if (seg(hx, hy, 0, 0.05, 0.12, 0.6) < 0.045) return 2;
  return 0;
}

function pictureAt(s: Scene, u: number, v: number): [number, number, number] {
  const p = partAt(s, u, v);
  if (p === 1) return [228, 170, 135];
  if (p === 2) return [200, 90, 35];
  const row = Math.floor(v * 14);
  const col = u * 13 + (row % 2) * 0.5;
  if (v * 14 - row < 0.09 || col - Math.floor(col) < 0.04) return [175, 175, 165];
  const k = ((Math.floor(col) * 7 + row * 13) % 5) * 7;
  return [45 + k, 95 + k, 160 - k];
}

function hash(a: number, b: number, c: number): number {
  let h = Math.imul(a, 374761393) ^ Math.imul(b, 668265263) ^ Math.imul(c, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
/** Smooth noise -1..1 with a cell of `cell` model pixels. */
function wobble(x: number, y: number, seed: number, cell: number): number {
  const i = Math.floor(x / cell);
  const j = Math.floor(y / cell);
  const fx = x / cell - i;
  const fy = y / cell - j;
  const a = hash(i, j, seed) + (hash(i + 1, j, seed) - hash(i, j, seed)) * fx;
  const b = hash(i, j + 1, seed) + (hash(i + 1, j + 1, seed) - hash(i, j + 1, seed)) * fx;
  return (a + (b - a) * fy) * 2 - 1;
}

/** The model's map of a rough scene. */
function modelMap(s: Scene): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(MW * MH * 4);
  const share = new Float32Array(MW * MH);
  for (let y = 0; y < MH; y++)
    for (let x = 0; x < MW; x++) {
      // the edge sits up to 2 model pixels beside the picture's, differently all along it and in every picture
      const du = wobble(x, y, s.n * 4 + 1, 7) * 2 + wobble(x, y, s.n * 4 + 3, 3) * 0.8;
      const dv = wobble(x, y, s.n * 4 + 2, 7) * 2 + wobble(x, y, s.n * 4 + 4, 3) * 0.8;
      share[y * MW + x] = partAt(s, (x + 0.5 + du) / MW, (y + 0.5 + dv) / MH) ? 1 : 0;
    }
  const k = [1, 4, 6, 4, 1];
  for (let y = 0; y < MH; y++)
    for (let x = 0; x < MW; x++) {
      let v = 0;
      for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) v += share[Math.min(MH - 1, Math.max(0, y + j)) * MW + Math.min(MW - 1, Math.max(0, x + i))] * k[i + 2] * k[j + 2];
      const d = Math.round((0.1 + (0.7 * v) / 256) * 255 + Math.floor(hash(x, y, s.n + 977) * 5) - 2);
      out.set([d, d, d, 255], (y * MW + x) * 4);
    }
  return out;
}

let t: Harness;
let kinds = 0;
afterAll(() => t && clearRainRuns(t.gpu.device));

async function rig(live: boolean, first: Scene) {
  t ??= await harness();
  clearRainRuns(t.gpu.device);
  liveViews.clear();
  let scene = first;
  let tick = 0;
  let g: GraphDoc = createGraph('t');
  g.project = { ...g.project, width: W, height: H, referenceSide: H, fps: 30, duration: 20, loop: false };
  const node = addNode(g, t.registry, 'rain-on-depth', { x: 300, y: 0 }, { amount: 4000, opacity: 0 });
  g = node.graph;
  const id = node.node.id;
  const keep = (w: number, h: number) => {
    const img = t.gpu.upload(new Uint8Array(w * h * 4), w, h, 1);
    t.gpu.retain(img.texture);
    return img;
  };
  const pic = keep(W, H);
  const exact = keep(W, H);
  const small = keep(MW, MH);
  const paint = () => {
    const c = new Uint8Array(W * H * 4);
    const d = new Uint8Array(W * H * 4);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const u = (x + 0.5) / W;
        const v = (y + 0.5) / H;
        c.set([...pictureAt(scene, u, v), 255], (y * W + x) * 4);
        const z = partAt(scene, u, v) ? 204 : 26;
        d.set([z, z, z, 255], (y * W + x) * 4);
      }
    t.gpu.device.queue.writeTexture({ texture: pic.texture }, c, { bytesPerRow: W * 4 }, [W, H]);
    if (scene.rough) t.gpu.device.queue.writeTexture({ texture: small.texture }, modelMap(scene), { bytesPerRow: MW * 4 }, [MW, MH]);
    else t.gpu.device.queue.writeTexture({ texture: exact.texture }, d, { bytesPerRow: W * 4 }, [W, H]);
  };
  const tickParam = live ? 'liveTick' : 'rev';
  const source = (inputs: Record<string, unknown>, render: (ctx: never) => unknown) => {
    const type = `edges-src-${++kinds}`;
    t.registry.register({ id: type, title: type, category: 'input', description: 'test', inputs, outputs: { out: { type: 'image' } }, params: { [tickParam]: { type: 'string', default: '', label: 'Tick' } }, render } as never);
    const src = addNode(g, t.registry, type, { x: 0, y: 0 });
    g = src.graph;
    return src.node.id;
  };
  const picId = source({}, () => ({ out: pic }));
  const rough = first.rough;
  const depthId = source(rough ? { pic: { type: 'image' } } : {}, ((ctx: { gpu: never; in: { pic: ImageValue } }) => ({ out: rough ? enlargeDepth(ctx.gpu, small, { w: MW, h: MH }, ctx.in.pic, { edge: 0.5, edgeReach: 1, snapLong: 960 }) : exact })) as never);
  if (rough) g = connect(g, t.registry, { node: picId, port: 'out' }, { node: depthId, port: 'pic' });
  g = connect(g, t.registry, { node: picId, port: 'out' }, { node: id, port: 'image' });
  g = connect(g, t.registry, { node: depthId, port: 'out' }, { node: id, port: 'depth' });
  paint();
  await t.evalGraph(g, id, { port: 'image' });
  clearRainRuns(t.gpu.device);
  const view = liveViews.get(id)!;
  const start = reaim(view.camera!, view.centre);
  const render = async (cam: CameraValue, graph: GraphDoc = g) => t.pixels((await t.evalGraph(withWorkCamera(graph, id, cam, t.registry), id, { port: 'image', seconds: tick / 30 })) as ImageValue);
  /** The next picture from the source. */
  const show = async (next: Scene, cam: CameraValue) => {
    scene = next;
    paint();
    tick++;
    for (const s of [picId, depthId]) g = setParam(g, s, tickParam, String(tick));
    return render(cam);
  };
  const memory = () => rainRunsOf(t.gpu.device)[0].edges as EdgeMemory | null;
  /** The kept depth (0..255) as bytes, 4 per texel, and its size. */
  const kept = async () => {
    const m = memory()!;
    return { data: await t.gpu.read({ texture: m.kept, width: m.width, height: m.height }, false), width: m.width, height: m.height };
  };
  return { id, start, render, show, memory, kept, g: () => g };
}

function png(p: Pixels, path: string): void {
  const { width, height, data } = p;
  const chunk = (type: string, body: Buffer) => {
    const head = Buffer.alloc(4);
    head.writeUInt32BE(body.length);
    const all = Buffer.concat([Buffer.from(type), body]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(all) >>> 0);
    return Buffer.concat([head, all, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr.set([8, 6, 0, 0, 0], 8);
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) Buffer.from(data.buffer, data.byteOffset + y * width * 4, width * 4).copy(raw, y * (width * 4 + 1) + 1);
  writeFileSync(path, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
}
const shot = (p: Pixels, name: string) => {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  png(p, `${SHOTS}/${name}.png`);
};

/** Person coloured pixels (the wall is blue or grey). */
function personMask(p: Pixels): Uint8Array {
  const m = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) m[i] = p.data[i * 4] > p.data[i * 4 + 2] + 40 ? 1 : 0;
  return m;
}
/** Pixels within r of a change in the mask. */
function nearEdge(m: Uint8Array, r: number): Uint8Array {
  const out = new Uint8Array(W * H);
  for (let y = 0; y < H - 1; y++)
    for (let x = 0; x < W - 1; x++) {
      const i = y * W + x;
      if (m[i] === m[i + 1] && m[i] === m[i + W]) continue;
      for (let j = -r; j <= r; j++) for (let k = -r; k <= r; k++) if (x + k >= 0 && x + k < W && y + j >= 0 && y + j < H) out[(y + j) * W + x + k] = 1;
    }
  return out;
}
/** Length of the outline. */
function outlineOf(m: Uint8Array): number {
  let n = 0;
  for (let i = 0; i < W * H - W; i++) if (m[i] !== m[i + 1] || m[i] !== m[i + W]) n++;
  return n;
}
/** Connected person coloured bits of fewer than 40 pixels. */
function islands(m: Uint8Array): number {
  const seen = new Uint8Array(W * H);
  let count = 0;
  for (let s = 0; s < W * H; s++) {
    if (!m[s] || seen[s]) continue;
    const stack = [s];
    seen[s] = 1;
    let n = 0;
    while (stack.length) {
      const i = stack.pop()!;
      n++;
      for (const j of [i - 1, i + 1, i - W, i + W]) if (j >= 0 && j < W * H && m[j] && !seen[j]) (seen[j] = 1), stack.push(j);
    }
    if (n < 40) count++;
  }
  return count;
}

const still = (n: number, rough: boolean): Scene => ({ dx: 0.006 * Math.sin(n * 0.8), hand: [0.72 + 0.004 * Math.sin(n * 1.3), 0.42], rough, n });
const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);

interface Numbers {
  /** How much longer the outline is than the exact scene's, in %: saw teeth and spikes. */
  teeth: number;
  /** Pixels of person or wall more than a pixel from where the exact scene has them, per 100 pixels of outline. */
  off: number;
  /** Pixels along the outline whose being right or wrong changes from one picture to the next, per 100 pixels of outline. */
  flicker: number;
  /** Wall pixels (away from the outline) that change by more than 20 from one picture to the next beyond what the exact scene does. */
  wall: number;
  /** Pixels away from the outline unlike the exact scene's by more than 30. */
  stray: number;
  islands: number;
}

async function measure(live: boolean, degrees: number): Promise<Numbers> {
  const exact = await rig(live, still(0, false));
  const cam = orbitBy(exact.start, degrees, 0);
  const truth: Pixels[] = [];
  for (let n = 0; n < FRAMES; n++) truth.push(await exact.show(still(n, false), cam));
  const s = await rig(live, still(0, true));
  const got: Pixels[] = [];
  for (let n = 0; n < FRAMES; n++) got.push(await s.show(still(n, true), cam));
  const r: number[] = [];
  const fl: number[] = [];
  const wa: number[] = [];
  const st: number[] = [];
  const is: number[] = [];
  const of: number[] = [];
  let before: { err: Uint8Array; edge: Uint8Array } | null = null;
  for (let n = 0; n < FRAMES; n++) {
    const a = got[n];
    const b = truth[n];
    const m = personMask(a);
    const want = personMask(b);
    const edge = nearEdge(want, 8);
    const wide = nearEdge(want, 3);
    const outline = outlineOf(want);
    // wrong = unlike the exact scene by more than a pixel
    const err = m.map((v, i) => {
      if (v === want[i]) return 0;
      for (const j of [i - 1, i + 1, i - W, i + W, i - W - 1, i - W + 1, i + W - 1, i + W + 1]) if (want[j] === v) return 0;
      return 1;
    });
    let off = 0;
    for (const v of err) off += v;
    of.push((100 * off) / outline);
    let changes = 0;
    let stray = 0;
    let wall = 0;
    for (let i = 0; i < W * H; i++) {
      const d = (c: number) => a.data[i * 4 + c] - b.data[i * 4 + c];
      if (!wide[i] && !want[i] && Math.abs(d(0)) + Math.abs(d(1)) + Math.abs(d(2)) > 90) stray++;
      if (!before) continue;
      if (edge[i] && err[i] !== before.err[i]) changes++;
      if (!edge[i] && !want[i] && !before.edge[i]) {
        const own = (p: Pixels, q: Pixels) => Math.abs(p.data[i * 4] - q.data[i * 4]) + Math.abs(p.data[i * 4 + 1] - q.data[i * 4 + 1]) + Math.abs(p.data[i * 4 + 2] - q.data[i * 4 + 2]);
        if (own(a, got[n - 1]) > own(b, truth[n - 1]) + 60) wall++;
      }
    }
    r.push(100 * (outlineOf(m) / outline - 1));
    if (before) fl.push((100 * changes) / outline), wa.push(wall);
    st.push(stray);
    if (n === FRAMES - 1 && SHOTS) {
      const data = Uint8ClampedArray.from(a.data);
      for (let i = 0; i < W * H; i++) {
        const d = Math.abs(a.data[i * 4] - b.data[i * 4]) + Math.abs(a.data[i * 4 + 1] - b.data[i * 4 + 1]) + Math.abs(a.data[i * 4 + 2] - b.data[i * 4 + 2]);
        if (d > 90) data.set([!wide[i] && !want[i] ? 255 : 0, 255, 0, 255], i * 4);
      }
      shot({ ...a, data } as unknown as Pixels, `diff-${degrees}`);
    }
    is.push(Math.max(0, islands(m) - islands(want)));
    before = { err, edge };
    if (n === FRAMES - 1 || (n >= FRAMES - 4 && degrees === 45)) shot(a, `${live ? 'live' : 'still'}-${degrees}-${n}`);
  }
  shot(truth[FRAMES - 1], `exact-${degrees}`);
  return { teeth: mean(r), off: mean(of), flicker: mean(fl), wall: mean(wa), stray: mean(st), islands: mean(is) };
}

describe('Rain through a camera: the edges of a person on a live camera', () => {
  // (before the edges were cleaned, 25 and 45 degrees: off 8.5 and 18, flicker 15 and 32, islands 12 and 22, wall 400 and 1130)
  it('turned, the outline is calm and the wall has no specks', T, async () => {
    for (const [degrees, off, flicker, wall] of [[25, 3, 6, 150], [45, 13, 25, 400]]) {
      const n = await measure(true, degrees);
      console.log(`${degrees} degrees: ${Object.entries(n).map(([k, v]) => `${k} ${v.toFixed(2)}`).join(', ')}`);
      expect(n.off).toBeLessThan(off);
      expect(n.flicker).toBeLessThan(flicker);
      expect(n.wall).toBeLessThan(wall);
      expect(n.islands).toBeLessThan(1);
      expect(n.teeth).toBeLessThan(8);
    }
  });

  it('a fast hand leaves no trail in the kept depth, and drawing a picture again takes nothing in', T, async () => {
    const at = (n: number): Scene => ({ dx: 0, hand: [0.66 + 0.07 * n, 0.3], rough: true, n });
    const s = await rig(true, at(0));
    const cam = orbitBy(s.start, 30, 0);
    for (let n = 0; n < 3; n++) await s.show({ ...at(0), n }, cam);
    for (let n = 1; n < 4; n++) {
      await s.show(at(n), cam);
      const k = await s.kept();
      let left = 0;
      let stale = 0;
      let come = 0;
      let missing = 0;
      for (let y = 0; y < k.height; y++)
        for (let x = 0; x < k.width; x++) {
          const u = (x + 0.5) / k.width;
          const v = (y + 0.5) / k.height;
          // well inside or well outside (beyond where the soft, wobbling edge can reach)
          const all = (sc: Scene, want: boolean) => [[0, 0], [-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, 1], [-1, 1], [1, -1]].every(([i, j]) => !!partAt(sc, u + i * 0.012, v + j * 0.02) === want);
          const z = k.data[(y * k.width + x) * 4] / 255;
          if (all(at(n), false) && partAt(at(n - 1), u, v)) (left++, z > 0.45 && stale++);
          if (all(at(n), true) && !partAt(at(n - 1), u, v)) (come++, z < 0.45 && missing++);
        }
      console.log(`picture ${n}: where the hand left ${stale} of ${left} still near, where it came ${missing} of ${come} still far`);
      expect(left).toBeGreaterThan(150);
      expect(stale / left).toBeLessThan(0.02);
      expect(missing / Math.max(1, come)).toBeLessThan(0.02);
    }
    const before = Buffer.from((await s.kept()).data.buffer);
    await s.render(orbitBy(s.start, 10, 0));
    await s.render(orbitBy(s.start, 45, 10));
    expect(Buffer.from((await s.kept()).data.buffer).equals(before)).toBe(true);
    await s.show(at(3), cam);
    expect(Buffer.from((await s.kept()).data.buffer).equals(before)).toBe(false);
  });

  it('turned far, past the frame is a soft quiet colour, not black, without a line', T, async () => {
    const s = await rig(false, still(0, false));
    let p = await s.show(still(0, false), s.start);
    const luma = (q: Pixels, i: number) => 0.2126 * q.data[i * 4] + 0.7152 * q.data[i * 4 + 1] + 0.0722 * q.data[i * 4 + 2];
    let picture = 0;
    for (let i = 0; i < W * H; i++) picture += luma(p, i) / (W * H);
    for (const [yaw, pitch] of [[45, 0], [90, 0], [0, 45], [60, 30]]) {
      p = await s.render(orbitBy(s.start, yaw, pitch));
      let darkest = 255;
      for (let i = 0; i < W * H; i++) darkest = Math.min(darkest, luma(p, i));
      // the outermost strip of the side the camera turned away from
      let side = 0;
      let step = 0;
      const wide = Math.round(W * 0.1);
      for (let y = 0; y < H; y++)
        for (let x = 0; x < wide; x++) {
          const i = y * W + x;
          side += luma(p, i) / (wide * H);
          if (x + 1 < wide && y + 1 < H) step = Math.max(step, Math.abs(luma(p, i) - luma(p, i + 1)), Math.abs(luma(p, i) - luma(p, i + W)));
        }
      shot(p, `around-${yaw}-${pitch}`);
      console.log(`${yaw}/${pitch} degrees: picture ${picture.toFixed(0)}, darkest ${darkest.toFixed(0)}, outer strip ${side.toFixed(0)}, largest step there ${step.toFixed(1)}`);
      expect(darkest).toBeGreaterThan(picture * 0.3);
      if (yaw === 45 && pitch === 0) {
        expect(side).toBeGreaterThan(picture * 0.45);
        expect(side).toBeLessThan(picture * 0.95);
        expect(step).toBeLessThan(8);
      }
    }
  });
});
