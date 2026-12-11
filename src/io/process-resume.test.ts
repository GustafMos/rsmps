/**
 * Process jobs that survive being cut short: the unfinished data a job keeps (`ProcessCtx.partial`) is stored under the node, read back only
 * by a run with the same signature, dropped when the job finishes or is cancelled, and kept when it fails. Also: jobs wait while the page is
 * hidden (every job on a phone, background jobs elsewhere) and go on when it is shown again.
 */
import { describe, expect, it } from 'vitest';
import { defineNode } from '../engine/define';
import { addNode, createGraph } from '../engine/graph';
import { harness } from '../engine/testing';
import type { Host, ProcessLive } from '../engine/types';
import { EvalGate } from './gate';
import { MemoryProcessLibrary, ProcessRuntime } from './processes';
import { ManualVisibility } from './visibility';

const flush = async () => {
  for (let i = 0; i < 20; i++) await new Promise<void>((r) => setTimeout(r, 0));
};

const log: string[] = [];
let failAt = -1;
/** Called after piece `i` of a job was done (a test hides the page or cancels from here). */
let after: ((i: number) => void) | null = null;

const node = defineNode({
  id: 'resume-test',
  title: 'Resumable',
  category: 'generate',
  description: 'test',
  inputs: {},
  outputs: { image: { type: 'image' } },
  params: { v: { type: 'number', default: 1 } },
  process: {
    title: 'Do it',
    standIn: 'preview',
    required: 'never',
    signature: (p) => `${p.v}`,
    async run(job) {
      const p = job.partial!;
      const done = p.names().includes('upto') ? new Uint8Array((await p.read('upto'))!)[0] : 0;
      log.push(`start at ${done}`);
      for (let i = done; i < 5; i++) {
        await job.yield();
        if (i === failAt) throw new Error('the card was lost');
        await p.write('upto', new Uint8Array([i + 1]));
        log.push(`did ${i}`);
        after?.(i);
      }
      job.store.json('x', { ok: 1 });
    },
  },
  async render(ctx) {
    return { image: ctx.gpu.pass({ size: { width: 8, height: 8, unit: 1 }, wgsl: 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return vec4f(0.5, 0.5, 0.5, 1.0); }' }) };
  },
});

async function setup(visibility?: ManualVisibility) {
  const lib = new MemoryProcessLibrary();
  const host: Host = {
    assetInfo: (id) => lib.assetInfo(id),
    assetFrame: (id, s) => lib.assetFrame(id, s),
    assetBytes: (id) => lib.assetBytes(id),
    processLive: (n): ProcessLive | null => rt.live(n),
  };
  const t = await harness([node], host);
  lib.gpu = t.gpu;
  const rt: ProcessRuntime = new ProcessRuntime({ engine: t.engine, gpu: t.gpu, registry: t.registry, gate: new EvalGate(t.engine), library: lib, host, activeProject: async () => 'p', visibility: visibility ?? null });
  rt.setActiveProject('p');
  const a = addNode(createGraph('resume'), t.registry, 'resume-test');
  return { t, rt, lib, g: a.graph, id: a.node.id };
}

const kept = (lib: MemoryProcessLibrary) => [...lib.assets.values()].filter((a) => a.info.slot?.startsWith('partial:')).length;

describe('unfinished data of a job', () => {
  it('a failed job keeps what it did and the next run of the same job goes on from there; finishing drops it', async () => {
    log.length = 0;
    failAt = 3;
    const { rt, lib, g, id } = await setup();
    await expect(rt.run(g, id)).rejects.toThrow('the card was lost');
    expect(log).toEqual(['start at 0', 'did 0', 'did 1', 'did 2']);
    expect(kept(lib)).toBe(1);
    failAt = -1;
    log.length = 0;
    const result = await rt.run(g, id);
    expect(log).toEqual(['start at 3', 'did 3', 'did 4']);
    expect(result.items.x).toBeDefined();
    expect(kept(lib)).toBe(0);
  });

  it('another signature (the node was changed) does not see it', async () => {
    log.length = 0;
    failAt = 2;
    const { rt, lib, g, id, t } = await setup();
    await expect(rt.run(g, id)).rejects.toThrow();
    expect(kept(lib)).toBe(1);
    failAt = -1;
    log.length = 0;
    const changed = { ...g, nodes: g.nodes.map((n) => (n.id === id ? { ...n, params: { ...n.params, v: 2 } } : n)) };
    void t;
    await rt.run(changed, id);
    expect(log[0]).toBe('start at 0');
    expect(kept(lib)).toBe(0);
  });

  it('a job the user cancels leaves nothing behind', async () => {
    log.length = 0;
    failAt = -1;
    const { rt, lib, g, id } = await setup();
    after = (i) => void (i === 1 && rt.cancel(id));
    const job = rt.run(g, id);
    await expect(job).rejects.toMatchObject({ name: 'AbortError' });
    after = null;
    expect(log).toEqual(['start at 0', 'did 0', 'did 1']);
    expect(kept(lib)).toBe(0);
  });
});

describe('jobs wait while the page is hidden', () => {
  it('on a phone every job waits at its next yield and goes on when the page is shown again', async () => {
    log.length = 0;
    failAt = -1;
    const vis = new ManualVisibility(true);
    const { rt, g, id } = await setup(vis);
    vis.set(true);
    const job = rt.run(g, id);
    await flush();
    expect(rt.job(id)).toMatchObject({ state: 'queued', pausedFor: 'the app is in the background' });
    expect(log).toEqual([]);
    vis.set(false);
    await job;
    expect(log).toEqual(['start at 0', 'did 0', 'did 1', 'did 2', 'did 3', 'did 4']);
  });

  it('a job that is running pauses at its next piece when the page is hidden', async () => {
    log.length = 0;
    failAt = -1;
    const vis = new ManualVisibility(true);
    const { rt, g, id } = await setup(vis);
    after = (i) => void (i === 1 && vis.set(true));
    const job = rt.run(g, id);
    await flush();
    after = null;
    expect(log).toEqual(['start at 0', 'did 0', 'did 1']); // the piece in hand was finished, the next one waits
    expect(rt.job(id)).toMatchObject({ state: 'paused', pausedFor: 'the app is in the background' });
    await flush();
    expect(log.length).toBe(3);
    vis.set(false);
    await job;
    expect(log).toEqual(['start at 0', 'did 0', 'did 1', 'did 2', 'did 3', 'did 4']);
  });

  it('on a computer only background jobs wait (a bake carries on in another tab)', async () => {
    log.length = 0;
    failAt = -1;
    const vis = new ManualVisibility(false);
    const { rt, g, id } = await setup(vis);
    vis.set(true);
    const job = rt.run(g, id);
    await job;
    expect(log.at(-1)).toBe('did 4');
    log.length = 0;
    const bg = rt.run(g, id, { background: true });
    await flush();
    expect(rt.job(id)).toMatchObject({ pausedFor: 'the app is in the background' });
    expect(log).toEqual([]);
    vis.set(false);
    await bg;
    expect(log.at(-1)).toBe('did 4');
  });
});
