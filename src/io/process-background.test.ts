/**
 * Background process jobs (docs/ENGINE.md, "Background jobs and backgroundInLive"): the runtime never holds the player or clears its
 * cache for them, playback does not hold them, they wait for spare time at every yield, the node sees `ctx.process.background` (and shows
 * the "caching" card), and the pure rules for which nodes start by themselves in a Live project.
 */
import { describe, expect, it } from 'vitest';
import { defineNode } from '../engine/define';
import { addNode, connect, createGraph } from '../engine/graph';
import { backgroundCandidates } from '../engine/process';
import { liveNote } from '../engine/lib/work-mode';
import { harness } from '../engine/testing';
import type { GraphDoc, Host, ProcessLive } from '../engine/types';
import { EvalGate } from './gate';
import { MemoryProcessLibrary, ProcessRuntime } from './processes';

const flush = async () => {
  for (let i = 0; i < 20; i++) await new Promise<void>((r) => setTimeout(r, 0));
};

const seen: { background: boolean; state: string }[] = [];

const cached = defineNode({
  id: 'bgtest-sim',
  title: 'Sim',
  category: 'generate',
  description: 'test',
  inputs: {},
  outputs: { image: { type: 'image' } },
  params: { v: { type: 'number', default: 1 }, simulation: { type: 'string', default: 'live' } },
  process: {
    title: 'Cache it',
    standIn: 'preview',
    backgroundInLive: true,
    required: 'never',
    paramsOnDone: { simulation: 'cache' },
    signature: (p) => `${p.v}`,
    async run(job) {
      for (let i = 0; i < 3; i++) {
        await job.yield();
        job.progress((i + 1) / 3);
      }
      job.store.json('x', { ok: 1 });
    },
  },
  async render(ctx) {
    const ps = ctx.process!;
    seen.push({ background: ps.background, state: ps.state });
    if (ps.background) return ps.standIn();
    return { image: ctx.gpu.pass({ size: { width: 8, height: 8, unit: 1 }, wgsl: 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return vec4f(0.5, 0.5, 0.5, 1.0); }' }) };
  },
});

async function setup() {
  const lib = new MemoryProcessLibrary();
  const calls = { hold: 0, unhold: 0, invalidate: 0, spare: [] as number[], busyFn: null as null | (() => boolean), keyFn: null as null | ((s: ReadonlySet<string>) => string) };
  let playing = false;
  const grants: (() => void)[] = [];
  const player = {
    get isPlaying() {
      return playing;
    },
    hold: () => {
      calls.hold++;
      return () => void calls.unhold++;
    },
    invalidate: () => void calls.invalidate++,
    setBackgroundKey: (fn: ((s: ReadonlySet<string>) => string) | null) => void (calls.keyFn = fn),
    setBackgroundBusy: (fn: (() => boolean) | null) => void (calls.busyFn = fn),
    waitForSpareTime: (ms: number) => {
      calls.spare.push(ms);
      return new Promise<void>((r) => grants.push(r));
    },
  };
  const host: Host = {
    assetInfo: (id) => lib.assetInfo(id),
    assetFrame: (id, s) => lib.assetFrame(id, s),
    assetBytes: (id) => lib.assetBytes(id),
    processLive: (n): ProcessLive | null => rt.live(n),
  };
  const t = await harness([cached], host);
  lib.gpu = t.gpu;
  const rt: ProcessRuntime = new ProcessRuntime({ engine: t.engine, gpu: t.gpu, registry: t.registry, gate: new EvalGate(t.engine), library: lib, host, player, activeProject: async () => 'p' });
  rt.setActiveProject('p');
  const a = addNode(createGraph('bg'), t.registry, 'bgtest-sim');
  return { t, rt, lib, calls, grants, g: a.graph, id: a.node.id, setPlaying: (v: boolean) => (playing = v) };
}

describe('background process jobs', () => {
  it('works in spare time while playing, never holds the player, and the node shows the caching card', async () => {
    const { t, rt, calls, grants, g, id, setPlaying } = await setup();
    setPlaying(true);
    const job = rt.run(g, id, { background: true });
    await flush();
    expect(rt.job(id)).toMatchObject({ state: 'running', background: true });
    expect(calls.busyFn?.()).toBe(true); // Fill cache waits
    expect(calls.spare).toEqual([30]);
    expect(rt.live(id)).toMatchObject({ state: 'running', background: true });

    // the node does not render its expensive version while the job runs
    seen.length = 0;
    const r = await t.engine.evaluate({ graph: g, node: id, seconds: 0 });
    expect(r.errors.size).toBe(0);
    expect(seen.at(-1)).toEqual({ background: true, state: 'running' });
    expect(rt.status(g, id)?.key).toContain('|bg');
    // the player draws the viewed picture again when the job feeding it changes step; another branch's frames are left alone
    expect(calls.keyFn?.(new Set([id]))).toBe(`${id}:0`);
    expect(calls.keyFn?.(new Set(['somewhere-else']))).toBe('');

    for (let i = 0; i < 4; i++) {
      grants.shift()?.();
      await flush();
    }
    const result = await job;
    expect(result.items.x).toBeDefined();
    expect(calls.hold).toBe(0); // never took the player
    expect(calls.busyFn?.()).toBe(false);
    // once done the node is live/served again
    seen.length = 0;
    await t.engine.evaluate({ graph: g, node: id, seconds: 0 });
    expect(rt.status(g, id)?.live).toBeNull();
  });

  it('a normal job still holds the player', async () => {
    const { rt, calls, grants, g, id } = await setup();
    const job = rt.run(g, id);
    await flush();
    expect(calls.hold).toBe(1);
    expect(calls.spare).toEqual([]);
    expect(grants).toHaveLength(0);
    await job;
    expect(calls.unhold).toBe(1);
  });
});

describe('which nodes start by themselves in a Live project', () => {
  it('only nodes that feed something shown, only when they have no or an old result', async () => {
    const t = await harness([cached]);
    let g: GraphDoc = createGraph('c');
    const a = addNode(g, t.registry, 'bgtest-sim');
    const b = addNode(a.graph, t.registry, 'bgtest-sim'); // feeds nothing
    const out = addNode(b.graph, t.registry, 'image-out');
    g = connect(out.graph, t.registry, { node: a.node.id, port: 'image' }, { node: out.node.id, port: 'image' });
    const status = (state: string) => () => ({ state }) as never;
    expect(backgroundCandidates(g, t.registry, status('none'), null)).toEqual([a.node.id]);
    expect(backgroundCandidates(g, t.registry, status('stale'), null)).toEqual([a.node.id]);
    expect(backgroundCandidates(g, t.registry, status('done'), null)).toEqual([]);
    expect(backgroundCandidates(g, t.registry, status('running'), null)).toEqual([]);
    // viewing a disconnected node counts as "shown"
    expect(backgroundCandidates(g, t.registry, status('none'), b.node.id).sort()).toEqual([a.node.id, b.node.id].sort());
    // bypassed or output switched off: nothing
    expect(backgroundCandidates({ ...g, nodes: g.nodes.map((n) => (n.id === a.node.id ? { ...n, bypass: true } : n)) }, t.registry, status('none'), null)).toEqual([]);
    expect(backgroundCandidates({ ...g, nodes: g.nodes.map((n) => (n.id === out.node.id ? { ...n, params: { ...n.params, enabled: false } } : n)) }, t.registry, status('none'), null)).toEqual([]);
    // no warning for a node that is being cached in the background
    const def = t.registry.get('bgtest-sim')!;
    const node = a.node;
    expect(liveNote(node, def, { state: 'running', live: { state: 'running', progress: 0.2, background: true } } as never)).toBeNull();
  });
});
