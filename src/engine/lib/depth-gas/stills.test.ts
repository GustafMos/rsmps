/**
 * Looking at Depth Fire & Smoke: renders PNG stills. Only runs when asked:
 *   GAS_STILLS=out/dir [GAS_ONLY=front,fire-1] [GAS_DETAIL=phone] npx vitest run src/engine/lib/depth-gas/stills.test.ts
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'vitest';
import { addNode, connect, createGraph } from '../../graph';
import { harness } from '../../testing';
import type { ImageValue } from '../../types';
import { pngBytes } from '../gen-3d-testutil';
import { setMotionHook } from './input';
import { clearGasRuns } from './sim';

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
      const h = await harness();
      clearGasRuns(h.gpu.device);
      let g = createGraph('t');
      g.project = { ...g.project, width: W, height: H, referenceSide: 720, fps: FPS, duration: 20, loop: false };
      const node = addNode(g, h.registry, 'depth-fire-smoke', { x: 0, y: 0 }, { detail: env.GAS_DETAIL ?? 'phone', ...(shot.hand ? { far: 0.5 } : {}), ...shot.params, ...extra });
      g = node.graph;
      const last = shot.frame ?? 24;
      let graphs = [g];
      if (shot.hand) {
        const speed = 0.9;
        const at = (f: number) => -0.55 + (speed * f) / FPS;
        graphs = [];
        for (let f = 0; f <= last; f++) {
          const src = h.source(h.fromFn(W >> 1, H >> 1, (x, y) => {
            const d = Math.round(handDepth(x * 2 + 1, y * 2 + 1, at(f)) * 255);
            return [d, d, d, 255];
          }));
          const s = addNode(node.graph, h.registry, src, { x: 0, y: 0 });
          graphs.push(connect(s.graph, h.registry, { node: s.node.id, port: 'out' }, { node: node.node.id, port: 'depth' }));
        }
        const data = new Float32Array(16 * 16 * 4);
        for (let i = 0; i < data.length; i += 4) data.set([speed, 0, 0, 1], i);
        setMotionHook(() => ({ data, width: 16, height: 16 }));
      }
      let out: ImageValue | null = null;
      const t0 = Date.now();
      // the start is warmed up by itself; then play, so the gas has time to move
      for (let f = 0; f <= last; f++) out = (await h.evalGraph(graphs[shot.hand ? f : 0], node.node.id, { seconds: f / FPS, port: 'image' })) as ImageValue;
      setMotionHook(null);
      const p = await h.pixels(out!);
      mkdirSync(env.GAS_STILLS!, { recursive: true });
      writeFileSync(join(env.GAS_STILLS!, `${shot.name}.png`), pngBytes(p, false));
      console.log(shot.name, p.width, p.height, `${((Date.now() - t0) / 1000).toFixed(1)} s`);
    });
  }
});
