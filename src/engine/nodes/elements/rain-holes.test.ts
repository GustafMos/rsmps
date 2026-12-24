/**
 * A person seen through a turned camera stays whole (lib/rain-depth/silhouette.ts, draw3d.ts). The person has relief like a real one (a round
 * head, neck, shirt, an arm across the torso about 0.1 nearer), and the depth comes as a live AI model gives it: the whole map shifts and
 * rescales from picture to picture, it wobbles inside the body, its edges are soft and displaced, with noise on top. The head and the raised
 * hand move, the torso holds still. A HOLE is a pixel well inside the person's true turned outline that shows the wall or the fill.
 * RAIN_SHOTS=<folder> also saves pictures (holes-*: the holes in green); RAIN_W sets the width of the small run.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { deflateSync, crc32 } from 'node:zlib';
import { afterAll, describe, expect, it } from 'vitest';
import { orbitBy, withWorkCamera } from '../../../ui/viewer/orbitView';
import { addNode, connect, createGraph, setParam } from '../../graph';
import { enlargeDepth } from '../../lib/depth-show';
import { liveViews, reaim } from '../../lib/live-view';
import { cameraProjector } from '../../lib/node-camera';
import { RAIN_HEIGHT } from '../../lib/rain-depth/draw3d';
import { clearRainRuns } from '../../lib/rain-depth/sim';
import { harness, type Harness, type Pixels } from '../../testing';
import type { CameraValue, GraphDoc, ImageValue } from '../../types';

const SHOTS = process.env.RAIN_SHOTS;
const MW = 392;
const MH = 224;
const A = 16 / 9;
const RELIEF = 0.6;
const DIST = 4.5;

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

function seg(x: number, y: number, ax: number, ay: number, bx: number, by: number): number {
  const t = Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2)));
  return Math.hypot(x - ax - (bx - ax) * t, y - ay - (by - ay) * t);
}

const headShift = (n: number) => 0.01 * Math.sin(n * 1.1);
const handShift = (n: number) => 0.015 * Math.sin(n * 1.7);

interface Part {
  /** 0 wall, 1 skin, 2 shirt. */
  kind: number;
  /** Nearness. */
  z: number;
  /** Where on the thing this is (moves with it): for its texture. */
  local: [number, number];
  /** Part of an arm (the arms person only). */
  arm?: boolean;
  /** For a round limb: how far behind its ridge this place is. */
  dip?: number;
  /** The forearm held in front of the chest (the arms person only). */
  forearm?: boolean;
}

/** Leaves the forearm in front of the chest out of the arms person, to ask what is behind it. */
let bare = false;

/** Nearness of the wall behind the arms person. */
let wallAt = 0.1;

/** 0..1 along the segment a..b, and the distance to it. */
function along(x: number, y: number, ax: number, ay: number, bx: number, by: number): [number, number] {
  const t = Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2)));
  return [t, Math.hypot(x - ax - (bx - ax) * t, y - ay - (by - ay) * t)];
}
/** How much farther a round limb is at `d` from its middle line. */
const round = (d: number, half: number) => 0.08 * (1 - Math.sqrt(Math.max(0, 1 - (d / half) ** 2)));

/**
 * A person reaching toward the camera: a lower forearm that slopes in depth along its length (0.8 to 0.55) and is round across, from the torso
 * out over the wall, with a sleeve edge that is a step; a raised hand (0.8) on a narrow wrist, its forearm sloping back to 0.5, then a sleeve a
 * step behind (0.42). Torso 0.45..0.55, wall 0.1. Depths are shifted up with the wall when the person stands close to it.
 */
function armsAt(n: number, u: number, v: number): Part {
  const sway = Math.sin(n * 0.8);
  // near the wall the whole person keeps its shape and stands closer: the torso's rim is wallAt + 0.35 away from the wall at 0.1
  const up = wallAt - 0.1;
  const at = (z: number) => z + up;
  const hx = (u - 0.76 - 0.015 * sway) * A;
  const hy = v - 0.36;
  let hand = Math.hypot(hx / 0.05, hy / 0.06) < 1;
  for (let k = 0; k < 4 && !hand; k++) hand = seg(hx, hy, (k - 1.5) * 0.028, -0.03, (k - 1.5) * 0.045, -0.14) < 0.014;
  if (hand) return { kind: 1, z: at(0.8), local: [hx, hy], arm: true };
  {
    const [s, d] = along(hx, hy, 0, 0.04, 0.07, 0.34);
    const half = 0.022 + 0.026 * s;
    if (d < half) return { kind: 1, z: at(0.76 - 0.26 * s - round(d, half)), dip: round(d, half), local: [hx, hy], arm: true };
  }
  const x = (u - 0.5) * A;
  const t = (v - 0.56) / 0.44;
  const half = 0.12 + 0.3 * Math.sin((Math.min(1, Math.max(0, t)) * Math.PI) / 2) ** 0.6;
  const torso = t > 0 && Math.abs(x) < half;
  // the lower forearm: from in front of the chest out over the torso's side and the wall, to a sleeve
  {
    const [s, d] = along(x, v - 0.01 * sway, 0.1, 0.74, -0.62, 0.9);
    const w = s < 0.62 ? 0.034 + 0.02 * s : 0.062;
    if (d < w && !bare) return s < 0.62 ? { forearm: true, kind: 1, z: at(0.82 - 0.28 * s - round(d, w)), dip: round(d, w), local: [x, v - 0.01 * sway], arm: true } : { forearm: true, kind: 2, z: at(0.57 - 0.22 * (s - 0.62) - round(d, w)), dip: round(d, w), local: [x, v - 0.01 * sway], arm: true };
  }
  const fx = (u - 0.5 - headShift(n)) * A;
  const r = Math.hypot(fx / 0.14, (v - 0.34) / 0.19);
  if (r < 1) return { kind: 1, z: at(0.5 + 0.14 * Math.sqrt(1 - r * r)), local: [fx, v] };
  if (torso) return { kind: 2, z: at(0.45 + 0.1 * Math.sqrt(Math.max(0, 1 - (x / half) ** 2))), local: [x, v] };
  if (Math.abs(x) < 0.06 && v > 0.45 && v < 0.62) return { kind: 1, z: at(0.48 + 0.04 * Math.sqrt(Math.max(0, 1 - (x / 0.06) ** 2))), local: [x, v] };
  // the sleeve of the raised arm, a step behind the forearm
  if (seg(hx, hy, 0.07, 0.34, 0.11, 0.68) < 0.06) return { kind: 2, z: at(0.42), local: [hx, hy], arm: true };
  return { kind: 0, z: wallAt, local: [u, v] };
}

let person: (n: number, u: number, v: number) => Part;
const partAt = (n: number, u: number, v: number) => person(n, u, v);

function standingAt(n: number, u: number, v: number): Part {
  // the raised hand and its arm
  const hx = (u - 0.76 - handShift(n)) * A;
  const hy = v - 0.42;
  let finger = Math.hypot(hx / 0.055, hy / 0.065) < 1;
  for (let k = 0; k < 4 && !finger; k++) finger = seg(hx, hy, (k - 1.5) * 0.028, -0.03, (k - 1.5) * 0.045, -0.15) < 0.014;
  if (finger) return { kind: 1, z: 0.76, local: [hx, hy] };
  const x = (u - 0.5) * A;
  const t = (v - 0.56) / 0.44;
  const half = 0.12 + 0.36 * Math.sin((Math.min(1, Math.max(0, t)) * Math.PI) / 2) ** 0.6;
  const torso = t > 0 && Math.abs(x) < half;
  const chest = torso ? 0.6 + 0.14 * Math.sqrt(Math.max(0, 1 - (x / half) ** 2)) : 0;
  // the forearm across the torso, nearer than it
  if (seg(x, v, -0.3, 0.97, 0.12, 0.74) < 0.055) return { kind: 1, z: (torso ? chest : 0.66) + 0.1, local: [x, v] };
  // the head (it moves), with a nose
  const fx = (u - 0.5 - headShift(n)) * A;
  const r = Math.hypot(fx / 0.155, (v - 0.34) / 0.2);
  if (r < 1) return { kind: 1, z: 0.62 + 0.14 * Math.sqrt(1 - r * r) + 0.05 * Math.max(0, 1 - Math.hypot(fx / 0.035, (v - 0.37) / 0.055)), local: [fx, v] };
  if (torso) return { kind: 2, z: chest, local: [x, v] };
  if (Math.abs(x) < 0.07 && v > 0.45 && v < 0.62) return { kind: 1, z: 0.6 + 0.04 * Math.sqrt(Math.max(0, 1 - (x / 0.07) ** 2)), local: [x, v] };
  if (seg(hx, hy, 0, 0.05, 0.12, 0.6) < 0.045) return { kind: 2, z: 0.66, local: [hx, hy] };
  return { kind: 0, z: 0.1, local: [u, v] };
}

function pictureAt(n: number, u: number, v: number): [number, number, number] {
  const p = partAt(n, u, v);
  const s = 22 * Math.sin(p.local[0] * 95) * Math.sin(p.local[1] * 80);
  if (p.kind === 1) return [222 + s, 165 + s, 130 + s];
  if (p.kind === 2) return [200 + s, 90 + s / 2, 35];
  const row = Math.floor(v * 14);
  const col = u * 13 + (row % 2) * 0.5;
  if (v * 14 - row < 0.09 || col - Math.floor(col) < 0.04) return [175, 175, 165];
  const k = ((Math.floor(col) * 7 + row * 13) % 5) * 7;
  return [45 + k, 95 + k, 160 - k];
}

/** The model's idea of the nearness at model place (x, y): this picture's wobble inside the body, and the whole map's shift and scale. */
function modelNear(n: number, u: number, v: number): number {
  const p = partAt(n, u, v);
  const z = p.kind ? p.z + wobble(u * MW, v * MH, n * 9 + 5, 22) * 0.04 : p.z;
  const off = (hash(n, 3, 11) - 0.5) * 0.09;
  const scale = 1 + (hash(n, 5, 23) - 0.5) * 0.11;
  return Math.min(1, Math.max(0, off + scale * z));
}

function modelMap(n: number): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(MW * MH * 4);
  const share = new Float32Array(MW * MH);
  for (let y = 0; y < MH; y++)
    for (let x = 0; x < MW; x++) {
      const du = wobble(x, y, n * 4 + 1, 7) * 2 + wobble(x, y, n * 4 + 3, 3) * 0.8;
      const dv = wobble(x, y, n * 4 + 2, 7) * 2 + wobble(x, y, n * 4 + 4, 3) * 0.8;
      share[y * MW + x] = modelNear(n, (x + 0.5 + du) / MW, (y + 0.5 + dv) / MH);
    }
  const k = [1, 4, 6, 4, 1];
  for (let y = 0; y < MH; y++)
    for (let x = 0; x < MW; x++) {
      let v = 0;
      for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) v += share[Math.min(MH - 1, Math.max(0, y + j)) * MW + Math.min(MW - 1, Math.max(0, x + i))] * k[i + 2] * k[j + 2];
      const d = Math.min(255, Math.max(0, Math.round((v / 256) * 255 + Math.floor(hash(x, y, n + 977) * 5) - 2)));
      out.set([d, d, d, 255], (y * MW + x) * 4);
    }
  return out;
}

/** Where the person would be in the turned view, every part of them joined to the next (from the shapes, not from what is drawn). */
function trueMask(n: number, cam: CameraValue, W: number, H: number, opts: { seen?: number; armsOnly?: boolean; forearmOnly?: boolean; noArms?: boolean; apart?: boolean; ridge?: boolean } = {}): Uint8Array {
  const seen = opts.seen ?? n;
  const nx = Math.min(W, 960);
  const ny = Math.round(nx / A);
  const project = cameraProjector(cam, W, H);
  const px = new Float32Array((nx + 1) * (ny + 1));
  const py = new Float32Array((nx + 1) * (ny + 1));
  const inside = new Uint8Array((nx + 1) * (ny + 1));
  const near = new Float32Array((nx + 1) * (ny + 1));
  // the depth it is drawn with is that of picture `seen`
  const off = (hash(seen, 3, 11) - 0.5) * 0.09;
  const scale = 1 + (hash(seen, 5, 23) - 0.5) * 0.11;
  for (let j = 0; j <= ny; j++)
    for (let i = 0; i <= nx; i++) {
      const u = i / nx;
      const v = j / ny;
      const p = partAt(n, u, v);
      if (!p.kind || (opts.armsOnly && !p.arm) || (opts.forearmOnly && !p.forearm) || (opts.noArms && p.arm)) continue;
      const k = j * (nx + 1) + i;
      inside[k] = 1;
      const zp = p.z + (opts.ridge ? (p.dip ?? 0) : 0);
      near[k] = zp;
      const z = off + scale * (zp + wobble(u * MW, v * MH, n * 9 + 5, 22) * 0.04);
      const d = DIST + (0.5 - z) * RELIEF * RAIN_HEIGHT;
      const s = (RAIN_HEIGHT * d) / DIST;
      const at = project([(u - 0.5) * (W / H) * s, (0.5 - v) * s, d - DIST]);
      px[k] = W / 2 + at.x * H;
      py[k] = H / 2 + at.y * H;
    }
  const mask = new Uint8Array(W * H);
  const triangle = (a: number, b: number, c: number) => {
    const area = (px[b] - px[a]) * (py[c] - py[a]) - (py[b] - py[a]) * (px[c] - px[a]);
    if (!area) return;
    for (let y = Math.max(0, Math.floor(Math.min(py[a], py[b], py[c]))); y <= Math.min(H - 1, Math.max(py[a], py[b], py[c])); y++)
      for (let x = Math.max(0, Math.floor(Math.min(px[a], px[b], px[c]))); x <= Math.min(W - 1, Math.max(px[a], px[b], px[c])); x++) {
        const cx = x + 0.5;
        const cy = y + 0.5;
        const e = (p: number, q: number) => ((px[q] - px[p]) * (cy - py[p]) - (py[q] - py[p]) * (cx - px[p])) / area;
        if (e(a, b) >= -1e-3 && e(b, c) >= -1e-3 && e(c, a) >= -1e-3) mask[y * W + x] = 1;
      }
  };
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const k = j * (nx + 1) + i;
      const zs = [near[k], near[k + 1], near[k + nx + 1], near[k + nx + 2]];
      // (no skin across a step between two things: turned, what is behind really shows there)
      if (inside[k] && inside[k + 1] && inside[k + nx + 1] && inside[k + nx + 2] && !(opts.apart && Math.max(...zs) - Math.min(...zs) > 0.05)) {
        triangle(k, k + 1, k + nx + 1);
        triangle(k + nx + 1, k + 1, k + nx + 2);
      }
    }
  return mask;
}

/** The mask without its outer `r` pixels. */
function shrink(m: Uint8Array, W: number, H: number, r: number): Uint8Array {
  const sum = new Int32Array((W + 1) * (H + 1));
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) sum[(y + 1) * (W + 1) + x + 1] = sum[y * (W + 1) + x + 1] + sum[(y + 1) * (W + 1) + x] - sum[y * (W + 1) + x] + m[y * W + x];
  const out = new Uint8Array(W * H);
  for (let y = r; y < H - r; y++)
    for (let x = r; x < W - r; x++) {
      const n = sum[(y + r + 1) * (W + 1) + x + r + 1] - sum[(y - r) * (W + 1) + x + r + 1] - sum[(y + r + 1) * (W + 1) + x - r] + sum[(y - r) * (W + 1) + x - r];
      out[y * W + x] = n === (2 * r + 1) ** 2 ? 1 : 0;
    }
  return out;
}

let t: Harness;
let kinds = 0;
afterAll(() => t && clearRainRuns(t.gpu.device));

async function rig(W: number, lag = 0) {
  const H = (W * 9) / 16;
  t ??= await harness();
  clearRainRuns(t.gpu.device);
  liveViews.clear();
  let picture = 0;
  let tick = 0;
  let g: GraphDoc = createGraph('t');
  g.project = { ...g.project, width: W, height: H, referenceSide: H, fps: 30, duration: 20, loop: false };
  const node = addNode(g, t.registry, 'rain-on-depth', { x: 300, y: 0 }, { amount: 4000, opacity: 0, relief: RELIEF });
  g = node.graph;
  const id = node.node.id;
  const keep = (w: number, h: number) => {
    const img = t.gpu.upload(new Uint8Array(w * h * 4), w, h, 1);
    t.gpu.retain(img.texture);
    return img;
  };
  const pic = keep(W, H);
  const small = keep(MW, MH);
  const paint = () => {
    const c = new Uint8Array(W * H * 4);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) c.set([...pictureAt(picture, (x + 0.5) / W, (y + 0.5) / H), 255], (y * W + x) * 4);
    t.gpu.device.queue.writeTexture({ texture: pic.texture }, c, { bytesPerRow: W * 4 }, [W, H]);
    t.gpu.device.queue.writeTexture({ texture: small.texture }, modelMap(Math.max(0, picture - lag)), { bytesPerRow: MW * 4 }, [MW, MH]);
  };
  const source = (inputs: Record<string, unknown>, render: (ctx: never) => unknown) => {
    const type = `holes-src-${++kinds}`;
    t.registry.register({ id: type, title: type, category: 'input', description: 'test', inputs, outputs: { out: { type: 'image' } }, params: { liveTick: { type: 'string', default: '', label: 'Tick' } }, render } as never);
    const src = addNode(g, t.registry, type, { x: 0, y: 0 });
    g = src.graph;
    return src.node.id;
  };
  const picId = source({}, () => ({ out: pic }));
  const depthId = source({ pic: { type: 'image' } }, ((ctx: { gpu: never; in: { pic: ImageValue } }) => ({ out: enlargeDepth(ctx.gpu, small, { w: MW, h: MH }, ctx.in.pic, { edge: 0.5, edgeReach: 1, snapLong: 960 }) })) as never);
  g = connect(g, t.registry, { node: picId, port: 'out' }, { node: depthId, port: 'pic' });
  g = connect(g, t.registry, { node: picId, port: 'out' }, { node: id, port: 'image' });
  g = connect(g, t.registry, { node: depthId, port: 'out' }, { node: id, port: 'depth' });
  paint();
  await t.evalGraph(g, id, { port: 'image' });
  clearRainRuns(t.gpu.device);
  const view = liveViews.get(id)!;
  const start = reaim(view.camera!, view.centre);
  /** Picture number n from the live source, seen by cam. */
  const show = async (n: number, cam: CameraValue) => {
    picture = n;
    paint();
    tick++;
    for (const s of [picId, depthId]) g = setParam(g, s, 'liveTick', String(tick));
    return t.pixels((await t.evalGraph(withWorkCamera(g, id, cam, t.registry), id, { port: 'image', seconds: tick / 30 })) as ImageValue);
  };
  return { start, show, W, H };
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

/**
 * Holes per picture, as a share (%) of the person's inside: `edge` counted from 6 pixels (at 640 wide) inside the true outline, `deep` from 14.
 * The band between them is where the drawn outline may run short of the true one (a round head's steep rim is flattened a little).
 */
async function holes(W: number, degrees: number, frames: number) {
  person = standingAt;
  const s = await rig(W);
  const cam = orbitBy(s.start, degrees, 0);
  const counts: number[][] = [[], []];
  const shares: number[][] = [[], []];
  for (let n = 0; n < frames; n++) {
    const p = await s.show(n, cam);
    const truth = trueMask(n, cam, s.W, s.H);
    const marked = Uint8ClampedArray.from(p.data);
    [6, 14].forEach((r, at) => {
      const inside = shrink(truth, s.W, s.H, Math.round((r * W) / 640));
      let holes = 0;
      let all = 0;
      for (let i = 0; i < s.W * s.H; i++) {
        if (!inside[i]) continue;
        all++;
        if (p.data[i * 4] <= p.data[i * 4 + 2] + 30) {
          holes++;
          marked.set([0, 255, 0, 255], i * 4);
        }
      }
      counts[at].push(holes);
      shares[at].push((100 * holes) / all);
    });
    if (SHOTS) {
      mkdirSync(SHOTS, { recursive: true });
      png(p, `${SHOTS}/frame-${W}-${degrees}-${n}.png`);
      png({ ...p, data: marked } as Pixels, `${SHOTS}/holes-${W}-${degrees}-${n}.png`);
    }
  }
  ['edge', 'deep'].forEach((name, at) => {
    process.stdout.write(`\n${W} wide, ${degrees} degrees, ${name}: hole pixels per picture ${counts[at].join(' ')} (mean ${(shares[at].reduce((a, b) => a + b, 0) / frames).toFixed(2)}%, worst ${Math.max(...shares[at]).toFixed(2)}%)\n`);
  });
  return { edge: Math.max(...shares[0]), deep: Math.max(...shares[1]) };
}

/**
 * The arms person, per picture, at 640 wide; the depth is `lag` pictures older than the picture.
 * `short` = pixels of wall or fill inside the true turned arms (3 pixels from their outline). `slits` = those of them with the person again on
 * the other side within 10 pixels both ways: a slit through the arm or a strand beside it, not a rim drawn a little narrow. `loose` = person
 * coloured pixels more than 6 pixels outside the whole true person.
 */
async function arms(degrees: number, frames: number, lag: number, wall = 0.1, name = 'arms') {
  const W = 640;
  person = armsAt;
  wallAt = wall;
  const s = await rig(W, lag);
  const cam = orbitBy(s.start, degrees, 0);
  const short: number[] = [];
  const slits: number[] = [];
  const loose: number[] = [];
  for (let n = 0; n < frames; n++) {
    const p = await s.show(n, cam);
    const seen = Math.max(0, n - lag);
    // a round limb may be drawn anywhere between its round shape and a flat one at its ridge: a slit is inside both, loose outside both
    const round = trueMask(n, cam, s.W, s.H, { seen, armsOnly: true, apart: true });
    const flat = trueMask(n, cam, s.W, s.H, { seen, armsOnly: true, apart: true, ridge: true });
    const inArm = shrink(round.map((v, i) => v & flat[i]), s.W, s.H, 3);
    const all = trueMask(n, cam, s.W, s.H, { seen });
    const ridge = trueMask(n, cam, s.W, s.H, { seen, ridge: true });
    const outside = shrink(all.map((v, i) => 1 - (v | ridge[i])), s.W, s.H, 6);
    const marked = Uint8ClampedArray.from(p.data);
    let a = 0;
    let b = 0;
    let c = 0;
    for (let i = 0; i < s.W * s.H; i++) {
      // the wall and the fill are blue; skin and shirt are far redder than blue
      const isPerson = p.data[i * 4] > p.data[i * 4 + 2] + 30;
      if (inArm[i] && !isPerson) {
        c++;
        const reaches = (step: number) => {
          for (let k = 1; k <= 10; k++) if (p.data[(i + k * step) * 4] > p.data[(i + k * step) * 4 + 2] + 30) return true;
          return false;
        };
        const through = [1, s.W, s.W + 1, s.W - 1].some((step) => reaches(step) && reaches(-step));
        if (through) a++;
        marked.set(through ? [255, 255, 0, 255] : [0, 255, 0, 255], i * 4);
      }
      if (outside[i] && isPerson && i < s.W * s.H * 0.88) (b++, marked.set([255, 0, 255, 255], i * 4));
    }
    slits.push(a);
    short.push(c);
    loose.push(b);
    if (SHOTS) {
      mkdirSync(SHOTS, { recursive: true });
      png(p, `${SHOTS}/${name}-${degrees}-lag${lag}-${n}.png`);
      png({ ...p, data: marked } as Pixels, `${SHOTS}/${name}-marked-${degrees}-lag${lag}-${n}.png`);
    }
  }
  const sum = (v: number[]) => v.reduce((x, y) => x + y, 0);
  process.stdout.write(`\n${name} ${degrees} degrees, lag ${lag}, wall ${wall}: slits per picture ${slits.join(' ')} (total ${sum(slits)}) | short (total ${sum(short)}) | loose ${loose.join(' ')} (total ${sum(loose)})\n`);
  return { slits: sum(slits) / frames, loose: sum(loose) / frames };
}

/**
 * The arms person's forearm held in front of the chest, a large step nearer than it: per picture, the pixels of wall or fill inside the true
 * turned body (head and torso, as they are behind that forearm; 12 pixels from its outline, where a drawn rim may run short) within 60 pixels of the turned forearm. A window through the shirt.
 */
async function behindForearm(degrees: number, frames: number) {
  const W = 640;
  person = armsAt;
  wallAt = 0.1;
  const s = await rig(W);
  const cam = orbitBy(s.start, degrees, 0);
  const through: number[] = [];
  for (let n = 0; n < frames; n++) {
    const p = await s.show(n, cam);
    bare = true;
    const body = shrink(trueMask(n, cam, s.W, s.H, { noArms: true }), s.W, s.H, 12);
    bare = false;
    const fore = trueMask(n, cam, s.W, s.H, { forearmOnly: true });
    const away = shrink(fore.map((v) => 1 - v), s.W, s.H, 60);
    const marked = Uint8ClampedArray.from(p.data);
    let count = 0;
    for (let i = 0; i < s.W * s.H; i++) {
      if (!body[i] || away[i] || p.data[i * 4] > p.data[i * 4 + 2] + 30) continue;
      count++;
      marked.set([0, 255, 0, 255], i * 4);
    }
    through.push(count);
    if (SHOTS) {
      mkdirSync(SHOTS, { recursive: true });
      png(p, `${SHOTS}/chest-${degrees}-${n}.png`);
      png({ ...p, data: marked } as Pixels, `${SHOTS}/chest-marked-${degrees}-${n}.png`);
    }
  }
  process.stdout.write(`\nchest ${degrees} degrees: wall pixels in the body behind the forearm per picture ${through.join(' ')} (total ${through.reduce((a, b) => a + b, 0)})\n`);
  return Math.max(...through);
}

describe('Rain through a camera: an arm held in front of the chest is not cut from it', () => {
  const FRAMES = Number(process.env.RAIN_FRAMES ?? 12);
  it('no wall shows through the shirt behind the forearm', { timeout: 600_000 }, async () => {
    const worst = [];
    for (const degrees of [25, 45]) worst.push(await behindForearm(degrees, FRAMES));
    for (const count of worst) expect(count).toBeLessThan(10);
  });
});

describe('Rain through a camera: arms that slope in depth stay whole', () => {
  const FRAMES = Number(process.env.RAIN_FRAMES ?? 12);
  it('no slits in the arms and no slices of them on the wall', { timeout: 600_000 }, async () => {
    const got = [];
    for (const degrees of [25, 45]) got.push(await arms(degrees, FRAMES, 0));
    // means per picture (before the arms were kept whole, 25 and 45 degrees: slits 55 and 43)
    for (const mean of got) {
      expect(mean.slits).toBeLessThan(32);
      expect(mean.loose).toBeLessThan(100);
    }
  });
  it('nor when the depth is a picture or two behind', { timeout: 600_000 }, async () => {
    // (before: 200 and 255 one picture behind, 290 two behind; what lies beside the person then is the older depth's own outline)
    for (const lag of [1, 2])
      for (const degrees of [25, 45]) expect((await arms(degrees, FRAMES, lag)).slits).toBeLessThan(lag === 1 ? 190 : 270);
  });
  it('a person close to the wall', { timeout: 600_000 }, async () => {
    for (const wall of [0.3, 0.2]) for (const degrees of [25, 45]) await arms(degrees, 4, 0, wall, `close${wall}`);
  });
});

describe('Rain through a camera: a person stays whole on live depth that shifts and wobbles', () => {
  const W = Number(process.env.RAIN_W ?? 640);
  const check = async (width: number, frames: number) => {
    const got = [];
    for (const degrees of [25, 45]) got.push(await holes(width, degrees, frames));
    for (const worst of got) {
      expect(worst.deep).toBeLessThan(0.25);
      expect(worst.edge).toBeLessThan(4);
    }
  };
  it('turned 25 and 45 degrees, nothing shows through the body', { timeout: 600_000 }, () => check(W, Number(process.env.RAIN_FRAMES ?? 10)));
  it('nor at 1920 x 1080', { timeout: 600_000 }, () => check(1920, 3));
});
