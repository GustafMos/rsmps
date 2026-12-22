/**
 * Page-time and memory-churn benchmark for a long chain of simple effects on an animated source (docs/SPEED.md).
 *
 *   CHAIN_BENCH=1 VK_ICD_FILENAMES=/opt/lavapipe/lvp_icd.json npx vitest run src/bench/chain-bench.test.ts \
 *     --pool=forks --execArgv=--expose-gc --execArgv=--min-semi-space-size=256 --execArgv=--max-semi-space-size=256
 *
 * Reports per frame: page (CPU) time of one evaluate (median, p95), real queue submits, and bytes allocated. The allocation number is the
 * total of a sampling heap profile over another run of the same frames (it counts objects that were collected too); the plain heap growth
 * and the number of collections seen during the timed frames are printed next to it. Normal timing: the node does not wait for the graphics card.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { Session } from 'node:inspector/promises';
import { performance, PerformanceObserver } from 'node:perf_hooks';
import { describe, expect, it } from 'vitest';
import { defaultParams } from '../engine/engine';
import type { Registry } from '../engine/define';
import { harness } from '../engine/testing';
import type { Edge, GraphDoc, NodeInstance } from '../engine/types';
import { DEFAULT_PROJECT } from '../engine/types';
import { benchLiveDef, bigGraph } from './big-graph';

const FRAMES = Number(process.env.CHAIN_FRAMES) || 120;
const WARM = 12;

/** Animated noise, then 60 simple effects (some with a mask and Mix below 100%), then Image Out. */
function chainGraph(registry: Registry, count = 60): { graph: GraphDoc; out: string } {
  const nodes: NodeInstance[] = [];
  const edges: Edge[] = [];
  let n = 0;
  const add = (type: string, params: Record<string, unknown> = {}): string => {
    const def = registry.get(type);
    if (!def) throw new Error(`unknown node type ${type}`);
    const id = `c${String(++n).padStart(3, '0')}`;
    nodes.push({ id, type, x: n * 200, y: 0, params: { ...defaultParams(def), ...params } });
    return id;
  };
  const wire = (from: string, to: string, port = 'image') => void edges.push({ id: `e${edges.length + 1}`, from: { node: from, port: from.startsWith('m') ? 'mask' : 'image' }, to: { node: to, port } });
  let prev = add('noise', { evolution: 2, scale: 80 });
  const maskNode = add('gradient-mask');
  // ids starting with "m" are not used for masks: name it explicitly below
  nodes.find((x) => x.id === maskNode)!.id = 'mask1';
  const types: [string, () => Record<string, unknown>][] = [
    ['levels', () => ({ gamma: 1 + 0.02 * (n % 7) })],
    ['color-adjust', () => ({ hue: (n * 7) % 60, contrast: 1 + 0.01 * (n % 5) })],
    ['blur', () => ({ radius: 1 + (n % 3) })],
    ['pixelate', () => ({})],
    ['saturation', () => ({})],
    ['exposure', () => ({})],
    ['tint', () => ({})],
    ['posterize', () => ({})],
    ['invert', () => ({})],
  ];
  for (let i = 0; i < count; i++) {
    const [type, params] = types[i % types.length];
    const masked = i % 15 === 7;
    const id = add(type, { ...params(), ...(masked ? { mix: 0.6 } : {}) });
    edges.push({ id: `e${edges.length + 1}`, from: { node: prev, port: 'image' }, to: { node: id, port: 'image' } });
    if (masked) edges.push({ id: `e${edges.length + 1}`, from: { node: 'mask1', port: 'mask' }, to: { node: id, port: 'mask' } });
    prev = id;
  }
  const out = add('image-out');
  edges.push({ id: `e${edges.length + 1}`, from: { node: prev, port: 'image' }, to: { node: out, port: 'image' } });
  void wire;
  return { graph: { schema: 'rsmps/graph', version: 2, name: 'Bench: chain', project: { ...DEFAULT_PROJECT, width: 640, height: 360, fps: 24, duration: 600, loop: false }, nodes, edges, frames: [] }, out };
}

const pct = (v: number[], p: number) => [...v].sort((a, b) => a - b)[Math.min(v.length - 1, Math.floor(v.length * p))];

async function run(name: string, build: (r: Registry) => { graph: GraphDoc; out: string }) {
  const h = await harness([benchLiveDef()]);
  const { graph, out } = build(h.registry);
  const go = async (i: number) => {
    const res = await h.engine.evaluate({ graph, node: out, seconds: i / graph.project.fps, proxy: 1 });
    if (res.errors.size) throw new Error(`${name}: ${[...res.errors.entries()].slice(0, 2).join(' | ')}`);
  };
  for (let i = 0; i < WARM; i++) await go(i);
  await h.gpu.device.queue.onSubmittedWorkDone();
  const gcAvail = typeof (globalThis as { gc?: () => void }).gc === 'function';
  if (gcAvail) (globalThis as unknown as { gc: () => void }).gc();
  let gcs = 0;
  const kinds: Record<string, number> = {};
  const obs = new PerformanceObserver((l) => { for (const e of l.getEntries()) { gcs++; const k = String((e as unknown as { detail?: { kind?: number } }).detail?.kind); kinds[k] = (kinds[k] ?? 0) + 1; } });
  obs.observe({ entryTypes: ['gc'] });
  const subs0 = h.gpu.queueSubmits;
  const c0 = { ...(h.gpu as unknown as { counters: Record<string, number> }).counters };
  const heap0 = process.memoryUsage().heapUsed;
  const ms: number[] = [];
  for (let i = 0; i < FRAMES; i++) {
    const t = performance.now();
    await go(WARM + i);
    ms.push(performance.now() - t);
    await h.gpu.device.queue.onSubmittedWorkDone(); // outside the timing: the next frame must not start behind this one's graphics work
  }
  const heap1 = process.memoryUsage().heapUsed;
  const subs1 = h.gpu.queueSubmits;
  const per: Record<string, number> = {};
  for (const [k, v] of Object.entries((h.gpu as unknown as { counters: Record<string, number> }).counters)) if (typeof v === 'number' && v !== c0[k as keyof typeof c0]) per[k] = +((v - (c0[k as keyof typeof c0] as number)) / FRAMES).toFixed(2);
  await new Promise((r) => setTimeout(r, 20)); // let the observer deliver
  obs.disconnect();
  // Bytes allocated per frame: the sampling heap profiler also counts what was already collected, so it does not depend on when a collection ran.
  const ses = new Session();
  ses.connect();
  if (process.env.CHAIN_IDLE) {
    // What waiting for the graphics card alone allocates (no evaluation): the floor under the number printed below.
    await ses.post('HeapProfiler.enable');
    await ses.post('HeapProfiler.startSampling', { samplingInterval: 512, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true } as never);
    for (let i = 0; i < FRAMES; i++) await h.gpu.device.queue.onSubmittedWorkDone();
    const idle = (await ses.post('HeapProfiler.stopSampling')).profile;
    let t = 0;
    const w = (n: { selfSize: number; children: unknown[] }): void => { t += n.selfSize; (n.children as { selfSize: number; children: unknown[] }[]).forEach(w); };
    w(idle.head as never);
    process.stderr.write(`CHAIN-BENCH idle floor: ${(t / FRAMES / 1024).toFixed(0)}KiB per wait\n`);
  }
  const cpuDir = process.env.CHAIN_PROF_DIR;
  if (cpuDir) {
    // A CPU profile of the same frames, so the page time can be broken down by function (summarise by self time).
    await ses.post('Profiler.enable');
    await ses.post('Profiler.setSamplingInterval', { interval: 200 });
    await ses.post('Profiler.start');
    for (let i = 0; i < FRAMES; i++) await go(WARM + FRAMES + i);
    await h.gpu.device.queue.onSubmittedWorkDone();
    const cpu = await ses.post('Profiler.stop');
    mkdirSync(cpuDir, { recursive: true });
    writeFileSync(`${cpuDir}/${name}.cpuprofile`, JSON.stringify(cpu.profile));
  }
  await ses.post('HeapProfiler.enable');
  await ses.post('HeapProfiler.startSampling', { samplingInterval: 512, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true } as never);
  for (let i = 0; i < FRAMES; i++) await go(WARM + 2 * FRAMES + i);
  await h.gpu.device.queue.onSubmittedWorkDone();
  const { profile } = await ses.post('HeapProfiler.stopSampling');
  ses.disconnect();
  let sampled = 0;
  const walk = (n: { selfSize: number; children: unknown[] }): void => {
    sampled += n.selfSize;
    (n.children as { selfSize: number; children: unknown[] }[]).forEach(walk);
  };
  walk(profile.head as never);
  if (process.env.CHAIN_PROF_DIR) {
    mkdirSync(process.env.CHAIN_PROF_DIR, { recursive: true });
    writeFileSync(`${process.env.CHAIN_PROF_DIR}/${name}.heapprofile`, JSON.stringify(profile));
  }
  if (process.env.CHAIN_DUMP) process.stderr.write(ms.map((x) => x.toFixed(0)).join(' ') + '\n');
  const line = `CHAIN-BENCH ${name}: nodes=${graph.nodes.length} median=${pct(ms, 0.5).toFixed(2)}ms p95=${pct(ms, 0.95).toFixed(2)}ms submits/frame=${((subs1 - subs0) / FRAMES).toFixed(2)} alloc/frame=${(sampled / FRAMES / 1024).toFixed(0)}KiB (heap growth ${((heap1 - heap0) / FRAMES / 1024).toFixed(0)}KiB) gcs=${gcs} (kinds ${JSON.stringify(kinds)})`;
  process.stderr.write(line + '\n');
  process.stderr.write(`CHAIN-BENCH ${name} counters per frame: ${JSON.stringify(per)}\n`);
  return ms;
}

describe('chain benchmark (manual: CHAIN_BENCH=1)', () => {
  it.skipIf(process.env.CHAIN_BENCH !== '1')('60 simple effects on animated noise', async () => {
    const ms = await run('chain60', (r) => chainGraph(r));
    expect(ms.length).toBe(FRAMES);
  }, 300000);
  it.skipIf(process.env.CHAIN_BENCH !== '1')('200 node big graph', async () => {
    const ms = await run('big200', (r) => {
      const b = bigGraph(r, { still: false });
      return { graph: b.graph, out: b.out };
    });
    expect(ms.length).toBe(FRAMES);
  }, 300000);
});
