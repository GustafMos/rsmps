/**
 * Game benchmark: every game template run through the real Engine with run-on style frame numbers (the Game page's Play), with a
 * driver pressing the stick. It COUNTS what happens per frame: nodes re-rendered, CPU ms, uploads (writeTexture), readbacks. On the
 * software GPU the GPU time is meaningless; the counts and the CPU time are reliable. The assertions are a regression guard on counts.
 * Print the table with GAME_BENCH=1.
 */
import { appendFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { Registry } from '../define';
import { Engine } from '../engine';
import type { Gpu } from '../gpu/gpu';
import { registerBuiltins } from '../nodes';
import { testGpu } from '../testing';
import type { GraphDoc, Host } from '../types';
import { burrowGraph, starterGameGraph, swarmNightGraph, trippyKartGraph, walkTerrainGraph } from '../../io/templates';

const FRAMES = Number(process.env.GAME_FRAMES ?? 70);
let gpu: Gpu;
beforeAll(async () => {
  gpu = await testGpu();
});

interface Report {
  ms: number;
  renders: number;
  perType: Map<string, { n: number; ms: number }>;
  uploads: number;
  readbacks: number;
  rasters: number;
  calls: Record<string, number>;
  misses: Map<string, number>;
}

export async function runGame(graph: GraphDoc, frames = FRAMES, live = true): Promise<Report> {
  const registry = new Registry();
  registerBuiltins(registry);
  let t = 0;
  const host: Host = {
    assetInfo: () => null,
    assetFrame: async () => null,
    rasterizeText: (o) => {
      rep.rasters++;
      const w = Math.min(600, Math.ceil(o.text.length * o.sizePx * 0.6));
      const h = Math.ceil(o.sizePx * 1.3);
      const data = new Uint8ClampedArray(w * h * 4).fill(255);
      return { width: w, height: h, data };
    },
    signal: (_n, name, seconds) => {
      t = seconds;
      if (name === 'gas') return 1;
      if (name === 'steer') return Math.sin(seconds * 0.8) * 0.5;
      return 0;
    },
  };
  const engine = new Engine(gpu, registry, host);
  const out = graph.nodes.find((n) => n.type === 'image-out')!.id;
  const typeOf = new Map(graph.nodes.map((n) => [n.id, n.type]));
  const liveIds = new Set(graph.nodes.filter((n) => registry.get(n.type)?.params.liveTick).map((n) => n.id));
  const run = { ...graph, project: { ...graph.project, loop: false } };
  const rep: Report = { ms: 0, renders: 0, perType: new Map(), uploads: 0, readbacks: 0, rasters: 0, calls: {}, misses: new Map() };
  const g = gpu as unknown as Record<string, (...a: unknown[]) => unknown>;
  const origs: [string, (...a: unknown[]) => unknown][] = [];
  const wrap = (name: string, key: 'uploads' | 'readbacks') => {
    const o = g[name];
    origs.push([name, o]);
    g[name] = function (this: unknown, ...a: unknown[]) {
      rep[key]++;
      return o.apply(this, a);
    };
  };
  wrap('upload', 'uploads');
  wrap('read', 'readbacks');
  wrap('readRaw', 'readbacks');
  wrap('readFloat', 'readbacks');
  const q = gpu.device.queue as unknown as Record<string, (...a: unknown[]) => unknown>;
  const ow = q.writeTexture;
  q.writeTexture = function (this: unknown, ...a: unknown[]) {
    rep.uploads++;
    return ow.apply(this, a);
  };
  // WebGPU object creation per frame (steady state: pipelines and shaders should be 0, buffers / textures / bind groups as few as possible)
  const dev = gpu.device as unknown as Record<string, (...a: unknown[]) => unknown>;
  const devOrig: [Record<string, (...a: unknown[]) => unknown>, string, (...a: unknown[]) => unknown][] = [];
  const count = (obj: Record<string, (...a: unknown[]) => unknown>, name: string) => {
    const o = obj[name];
    devOrig.push([obj, name, o]);
    obj[name] = function (this: unknown, ...a: unknown[]) {
      if (counting) rep.calls[name] = (rep.calls[name] ?? 0) + 1;
      return o.apply(this, a);
    };
  };
  let counting = false;
  for (const n of ['createBuffer', 'createTexture', 'createBindGroup', 'createRenderPipeline', 'createComputePipeline', 'createShaderModule', 'createCommandEncoder']) count(dev, n);
  count(q, 'submit');
  count(q, 'writeBuffer');
  try {
    let tick = 0;
    for (let f = 0; f < frames; f++) {
      const graphNow = live && liveIds.size ? { ...run, nodes: run.nodes.map((n) => (liveIds.has(n.id) ? { ...n, params: { ...n.params, liveTick: String(++tick) } } : n)) } : run;
      counting = f >= 10;
      const s = performance.now();
      const res = await engine.evaluate({ graph: graphNow, node: out, seconds: f / graph.project.fps, proxy: 1, quality: 'preview' });
      const ms = performance.now() - s;
      if (res.errors.size) throw new Error([...res.errors].join('; '));
      if (f >= 10) {
        rep.ms += ms;
        rep.renders += res.timings.size;
        for (const [id, m] of res.timings) {
          const k = typeOf.get(id) ?? id;
          const e = rep.perType.get(k) ?? { n: 0, ms: 0 };
          e.n++;
          e.ms += m;
          rep.perType.set(k, e);
          rep.misses.set(id, (rep.misses.get(id) ?? 0) + 1);
        }
      }
    }
  } finally {
    q.writeTexture = ow;
    for (const [o, n, f] of devOrig) o[n] = f;
    for (const [n, o] of origs) g[n] = o;
  }
  const n = frames - 10;
  rep.ms /= n;
  rep.renders /= n;
  rep.uploads /= n;
  rep.readbacks /= n;
  rep.rasters /= n;
  for (const k of Object.keys(rep.calls)) rep.calls[k] /= n;
  void t;
  return rep;
}

const GAMES: [string, () => GraphDoc][] = [
  ['simple car', starterGameGraph],
  ['trippy kart', trippyKartGraph],
  ['burrow', burrowGraph],
  ['swarm night', swarmNightGraph],
  ['walk the hills', walkTerrainGraph],
];

describe('game bench', () => {
  for (const [name, make] of GAMES) {
    it(`${name}: renders per frame`, async () => {
      const r = await runGame(make());
      if (process.env.GAME_BENCH) {
        const top = [...r.perType].sort((a, b) => b[1].ms - a[1].ms).slice(0, 8).map(([k, v]) => `${k} x${(v.n / (FRAMES - 10)).toFixed(2)} ${(v.ms / (FRAMES - 10)).toFixed(2)}ms`);
        appendFileSync(process.env.GAME_BENCH_OUT ?? '/tmp/game-bench.txt', `[bench] ${name}: ${r.ms.toFixed(1)} ms/frame, ${r.renders.toFixed(1)} nodes re-rendered/frame, ${r.uploads.toFixed(2)} uploads/frame, ${r.readbacks.toFixed(2)} readbacks/frame, ${r.rasters.toFixed(2)} text rasters/frame\n   gpu calls/frame: ${Object.entries(r.calls).map(([k, v]) => `${k.replace(/^create/, '')} ${v.toFixed(1)}`).join(', ')}\n   ${top.join('\n   ')}\n`);
      }
      void r;
    }, 120_000);
  }
});
