/**
 * Project bench: PROJECT_BENCH=path/to/project.json plays any saved project headless the way the player does (live nodes get a new tick
 * every frame, preview quality, `playing`) and prints ms per frame and a per-node table. Live pictures come from a moving stand-in.
 * Options: BENCH_FRAMES (default 24), BENCH_PROXY (default 1), BENCH_BYPASS=type,type (skip node types), BENCH_VIEW=node id.
 * Skipped in the normal test run. Numbers from a software graphics card are only relative (docs/SPEED.md).
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { harness } from '../engine/testing';
import { goldenHost } from '../golden/golden-lib';
import type { GraphDoc, Host } from '../engine/types';
import { liveNodeIds, stampLive } from '../io/live-stamp';

const file = process.env.PROJECT_BENCH;

describe('project bench', () => {
  it.skipIf(!file)('plays the project and times every node', async () => {
    const frames = Number(process.env.BENCH_FRAMES ?? 24);
    const proxy = Number(process.env.BENCH_PROXY ?? 1);
    const bypass = new Set((process.env.BENCH_BYPASS ?? '').split(',').filter(Boolean));
    let liveTex: { texture: GPUTexture; width: number; height: number } | null = null;
    let liveAsks = 0;
    const host: Host = {
      ...goldenHost,
      liveFrame: async () => {
        liveAsks++;
        return liveTex;
      },
    };
    const h = await harness([], host);
    const doc = JSON.parse(readFileSync(file!, 'utf8')) as GraphDoc;
    const graph: GraphDoc = { ...doc, nodes: doc.nodes.map((n) => (bypass.has(n.type) ? { ...n, bypass: true } : n)) };
    const reg = h.registry;
    const out = process.env.BENCH_VIEW ?? (graph.nodes.find((n) => reg.get(n.type)?.category === 'output' && reg.get(n.type)?.inputs.image) ?? graph.nodes.find((n) => reg.get(n.type)?.category === 'output'))!.id;
    const live = liveNodeIds(graph, reg);
    const still = h.fromFn(640, 360, (x, y) => [(x * 255) / 640, (y * 255) / 360, ((x >> 4) ^ (y >> 4)) & 1 ? 220 : 40, 255]);
    liveTex = { texture: still.texture, width: 640, height: 360 };
    console.log(`project ${graph.name}: ${graph.nodes.length} nodes, ${graph.project.width}x${graph.project.height} @ ${graph.project.fps} fps, proxy ${proxy}, live nodes ${live.size}`);

    let tick = 0;
    const run = async (measureGpu: boolean, n: number) => {
      h.engine.measureGpu = measureGpu;
      const perNode = new Map<string, { ms: number; n: number }>();
      const ms: number[] = [];
      const errors = new Map<string, string>();
      for (let f = 0; f < n; f++) {
        const g = stampLive(graph, live, ++tick);
        const t0 = performance.now();
        const r = await h.engine.evaluate({ graph: g, node: out, seconds: f / graph.project.fps, proxy, quality: 'preview', asPicture: true, playing: true });
        const evalMs = performance.now() - t0;
        await h.gpu.device.queue.onSubmittedWorkDone();
        ms.push(performance.now() - t0);
        void evalMs;
        for (const [id, e] of r.errors) errors.set(id, e);
        for (const [id, t] of r.timings) {
          const e = perNode.get(id) ?? { ms: 0, n: 0 };
          e.ms += t;
          e.n++;
          perNode.set(id, e);
        }
      }
      h.engine.measureGpu = false;
      return { perNode, ms, errors };
    };

    await run(false, 4); // warm: shaders compile here
    const cpu = await run(false, frames);
    const all = await run(true, frames);
    const avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
    const typeOf = (id: string) => graph.nodes.find((n) => n.id === id)?.type ?? id;
    for (const [id, e] of all.errors) console.log(`ERROR ${typeOf(id)} ${id}: ${e}`);
    console.log(`frame: ${avg(cpu.ms).toFixed(1)} ms (page + card, normal), ${avg(all.ms).toFixed(1)} ms (measure mode); page-only sum ${[...cpu.perNode.values()].reduce((s, e) => s + e.ms, 0) / frames | 0} ms; live asks ${liveAsks}`);
    const rows = [...all.perNode].map(([id, a]) => ({ id, type: typeOf(id), total: a.ms / frames, cpu: (cpu.perNode.get(id)?.ms ?? 0) / frames, renders: a.n }));
    rows.sort((a, b) => b.total - a.total);
    console.log(['node'.padEnd(22) + 'id'.padEnd(18) + 'total ms'.padStart(10) + 'page ms'.padStart(10) + 'renders'.padStart(9), ...rows.map((r) => r.type.padEnd(22) + r.id.padEnd(18) + r.total.toFixed(2).padStart(10) + r.cpu.toFixed(2).padStart(10) + `${r.renders}/${frames}`.padStart(9))].join('\n'));
    expect(rows.length).toBeGreaterThan(0);
  }, 1200000);
});
