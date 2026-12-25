/**
 * Looking at Depth Fire & Smoke: renders PNG stills. Only runs when asked:
 *   GAS_STILLS=out/dir [GAS_ONLY=front,fire-1] [GAS_DETAIL=phone] [GAS_FRAME=60] npx vitest run src/engine/lib/depth-gas/stills.test.ts
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'vitest';
import { addNode, connect, createGraph } from '../../graph';
import { harness } from '../../testing';
import type { ImageValue } from '../../types';
import { pngBytes } from '../gen-3d-testutil';
import { clearGasRuns } from './sim';
import { headPixel } from '../smoke-depth/test-head';
import { framesNode, setFrames } from './test-frames';

const env = process.env;
const W = Number(env.GAS_W ?? 960);
const H = Math.round((W * 9) / 16);
const FPS = 30;

/** A made-up hand (palm and four fingers) in front of the bust, moving to the right. */
const handDepth = (x: number, y: number, at: number) => {
  const u = (x / W - 0.5) * (W / H) - at;
  const v = y / H - 0.5;
  let d = 0;
  const ball = (cx: number, cy: number, rx: number, ry: number) => {
    const q = 1 - ((u - cx) / rx) ** 2 - ((v - cy) / ry) ** 2;
    if (q > 0) d = Math.max(d, 0.78 + 0.12 * Math.sqrt(q));
  };
  ball(0, 0.16, 0.1, 0.12);
  for (let i = 0; i < 4; i++) ball(-0.072 + i * 0.048, 0.01 - (i === 1 || i === 2 ? 0.025 : 0), 0.022, 0.11);
  ball(-0.12, 0.14, 0.055, 0.028);
  ball(0.01, 0.37, 0.055, 0.2);
  return d;
};

interface Shot {
  name: string;
  params?: Record<string, unknown>;
  frame?: number;
  hand?: boolean;
}

const SHOTS: Shot[] = [
  { name: 'front' },
  { name: 'back-lit', params: { lightDir: 180, lightHeight: 30, fire: 0 } },
  { name: 'fire-035', params: { fire: 0.35 }, frame: 30 },
  { name: 'fire-1', params: { fire: 1 }, frame: 30 },
  { name: 'turn-60', params: { turn: 60, tilt: 8 } },
  { name: 'turn-180', params: { turn: 180, tilt: 8 } },
  { name: 'heavy-later', params: { fire: 0 }, frame: 90 },
  { name: 'moving-hand', params: { fire: 0 }, frame: 24, hand: true },
];

describe.runIf(!!env.GAS_STILLS)('Depth Fire & Smoke stills', () => {
  const only = env.GAS_ONLY?.split(',');
  const extra = env.GAS_PARAMS ? (JSON.parse(env.GAS_PARAMS) as Record<string, unknown>) : {};
  for (const shot of SHOTS.filter((s) => !only || only.includes(s.name))) {
    it(shot.name, { timeout: 900_000 }, async () => {
      const h = await harness([framesNode]);
      clearGasRuns(h.gpu.device);
      let g = createGraph('t');
      g.project = { ...g.project, width: W, height: H, referenceSide: 720, fps: FPS, duration: 20, loop: false };
      const node = addNode(g, h.registry, 'depth-fire-smoke', { x: 0, y: 0 }, { detail: env.GAS_DETAIL ?? 'phone', ...(shot.hand ? { far: 0.5 } : {}), ...shot.params, ...extra });
      g = node.graph;
      const last = Number(env.GAS_FRAME ?? shot.frame ?? 24);
      if (shot.hand) {
        const at = (f: number) => -0.3 + (0.7 * f) / FPS;
        const hands = Array.from({ length: last + 1 }, (_, f) =>
          h.fromFn(W, H, (x, y) => {
            const d = Math.round(handDepth(x, y, at(f)) * 255);
            return [d, d, d, 255];
          }),
        );
        setFrames((f) => hands[f]);
        const s = addNode(g, h.registry, 'test-depth-frames', { x: 0, y: 0 });
        g = connect(s.graph, h.registry, { node: s.node.id, port: 'image' }, { node: node.node.id, port: 'depth' });
      }
      let out: ImageValue | null = null;
      const t0 = Date.now();
      // the start is warmed up by itself; then play, so the gas has time to move
      for (let f = 0; f <= last; f++) out = (await h.evalGraph(g, node.node.id, { seconds: f / FPS, port: 'image' })) as ImageValue;
      const p = await h.pixels(out!);
      mkdirSync(env.GAS_STILLS!, { recursive: true });
      writeFileSync(join(env.GAS_STILLS!, `${shot.name}.png`), pngBytes(p, false));
      console.log(shot.name, p.width, p.height, `${((Date.now() - t0) / 1000).toFixed(1)} s`);
    });
  }
});

/**
 * A depth model on a live camera, imitated: the test head with 0.03 of noise per pixel, its picture only new every third frame.
 *   GAS_LIVE=out/dir: 60 frames of the head moving sideways (live-NN.png), and the flicker of a head that stands still: the mean absolute
 *   difference between neighbouring frames on the face (0..255), with Steady 0 and 0.7, and with no noise at all (the smoke's own motion).
 */
describe.runIf(!!env.GAS_LIVE)('Depth Fire & Smoke on a live-like depth picture', () => {
  it('moves and stands still', { timeout: 3_600_000 }, async () => {
    const h = await harness([framesNode]);
    mkdirSync(env.GAS_LIVE!, { recursive: true });
    const run = async (frames: number, noise: number, moving: boolean, params: Record<string, unknown>, each: (f: number, p: { width: number; height: number; data: ArrayLike<number> }) => void) => {
      clearGasRuns(h.gpu.device);
      const pictures = Array.from({ length: Math.ceil(frames / 3) }, (_, i) => {
        const shift = moving ? Math.round((-0.2 + (0.4 * i * 3) / frames) * H) : 0;
        const at = headPixel(W, H, noise, i * 3);
        return h.fromFn(W, H, (x, y) => at(x - shift, y));
      });
      setFrames((f) => pictures[Math.floor(f / 3)]);
      let g = createGraph('t');
      g.project = { ...g.project, width: W, height: H, referenceSide: 720, fps: FPS, duration: 20, loop: false };
      const node = addNode(g, h.registry, 'depth-fire-smoke', { x: 0, y: 0 }, { detail: env.GAS_DETAIL ?? 'phone', fire: 0, ...params });
      const s = addNode(node.graph, h.registry, 'test-depth-frames', { x: 0, y: 0 });
      g = connect(s.graph, h.registry, { node: s.node.id, port: 'image' }, { node: node.node.id, port: 'depth' });
      for (let f = 0; f < frames; f++) each(f, await h.pixels((await h.evalGraph(g, node.node.id, { seconds: f / FPS, port: 'image' })) as ImageValue));
    };
    await run(60, 0.03, true, {}, (f, p) => {
      if (f % 3 === 0 || (f >= 30 && f < 36)) writeFileSync(join(env.GAS_LIVE!, `live-${String(f).padStart(2, '0')}.png`), pngBytes(p as never, false));
    });
    for (const [name, noise, steady] of [['no noise', 0, 0.7], ['Steady 0', 0.03, 0], ['Steady 0.7', 0.03, 0.7]] as const) {
      let before: number[] | null = null;
      const diffs: number[] = [];
      // straight on, so the face is where the picture has it
      await run(36, noise, false, { steady, tilt: 0, zoom: 1 }, (f, p) => {
        const face: number[] = [];
        for (let y = Math.round(0.3 * p.height); y < 0.56 * p.height; y++) {
          for (let x = Math.round(p.width / 2 - 0.1 * p.height); x < p.width / 2 + 0.1 * p.height; x++) face.push(Number(p.data[(y * p.width + x) * 4]));
        }
        if (before && f >= 12) diffs.push(face.reduce((sum, v, i) => sum + Math.abs(v - before![i]), 0) / face.length);
        before = face;
        if (f === 35) writeFileSync(join(env.GAS_LIVE!, `still-${name.replace(/ /g, '-')}.png`), pngBytes(p as never, false));
      });
      console.log('flicker', name, (diffs.reduce((a, b) => a + b, 0) / diffs.length).toFixed(3), 'worst', Math.max(...diffs).toFixed(3));
    }
  });
});

/** GAS_CLIP=out/dir: four seconds at 640x360 of the made-up bust, Fire 0.35 for two seconds and then rising to 1; one PNG a frame. */
describe.runIf(!!env.GAS_CLIP)('Depth Fire & Smoke clip', () => {
  it('catches fire', { timeout: 3_600_000 }, async () => {
    const h = await harness([framesNode]);
    clearGasRuns(h.gpu.device);
    mkdirSync(env.GAS_CLIP!, { recursive: true });
    let g = createGraph('t');
    g.project = { ...g.project, width: 640, height: 360, referenceSide: 720, fps: FPS, duration: 20, loop: false };
    const node = addNode(g, h.registry, 'depth-fire-smoke', { x: 0, y: 0 }, { detail: env.GAS_DETAIL ?? 'phone' });
    g = node.graph;
    for (let f = 0; f < 4 * FPS; f++) {
      // up over 1.4 s, then held
      const t = Math.min(1, Math.max(0, (f / FPS - 2) / 1.4));
      const fire = 0.35 + 0.65 * t * t * (3 - 2 * t);
      g = { ...g, nodes: g.nodes.map((n) => (n.id === node.node.id ? { ...n, params: { ...n.params, fire } } : n)) };
      const out = (await h.evalGraph(g, node.node.id, { seconds: f / FPS, port: 'image' })) as ImageValue;
      writeFileSync(join(env.GAS_CLIP!, `clip-${String(f).padStart(3, '0')}.png`), pngBytes(await h.pixels(out), false));
    }
  });
});
