import { describe, expect, it, vi } from 'vitest';
import { loopThroughEffect } from '../../lib/feedback-loop-setup';
import { addNode, connect, createGraph } from '../../graph';
import { harness } from '../../testing';
import { movingSquareSource } from '../../lib/video-art-testutil';
import type { GraphDoc } from '../../types';

/** Preview playback the way the player does it (quality 'preview', frames in order), on the beta graphs that were reported to freeze the phone. */
type H = Awaited<ReturnType<typeof harness>>;

function ringFeedback(t: H, fbParams: Record<string, unknown>, loop: boolean, through: boolean, moving = false) {
  let g = createGraph('freeze');
  g.project = { ...g.project, fps: 30, duration: 4, loop, width: 270, height: 480 };
  const ring = moving ? addNode(g, t.registry, 'va-sq', { x: 0, y: 0 }) : addNode(g, t.registry, 'shape', { x: 0, y: 0 }, { kind: 'ring', width: 0.3, height: 0.5, thickness: 30, fill: [1, 0.45, 0.2, 1] });
  const fb = addNode(ring.graph, t.registry, 'feedback', { x: 300, y: 0 }, { memory: 24, zoom: 1.03, rotate: 1, ...fbParams });
  g = connect(fb.graph, t.registry, { node: ring.node.id, port: 'image' }, { node: fb.node.id, port: 'image' });
  let node = fb.node.id;
  if (through) {
    const r = loopThroughEffect(g, t.registry, node);
    const hue = addNode(r.graph, t.registry, 'color-adjust', { x: 700, y: 500 }, { hue: 12 });
    let g2 = r.graph.edges.filter((e) => !(e.to.node === node && e.to.port === 'loopBack'));
    g = { ...hue.graph, edges: g2 };
    g = connect(g, t.registry, { node: r.effectId, port: 'image' }, { node: hue.node.id, port: 'image' });
    g = connect(g, t.registry, { node: hue.node.id, port: 'image' }, { node, port: 'loopBack' });
  }
  return { graph: g as GraphDoc, node };
}

async function play(label: string, mk: (t: H) => { graph: GraphDoc; node: string }, frames: number[]) {
  const t = await harness([movingSquareSource('va-sq', { n: 0 }, { dim: 512 })]);
  const { graph, node } = mk(t);
  const gpuErrors: string[] = [];
  t.gpu.device.addEventListener('uncapturederror', ((e: GPUUncapturedErrorEvent) => gpuErrors.push(e.error.message)) as unknown as EventListener);
  const passSpy = vi.spyOn(t.gpu, 'pass');
  const submitBefore = () => t.gpu.queueSubmits;
  const rows: { f: number; ms: number; passes: number; submits: number; bytes: number; tex: number }[] = [];
  for (const f of frames) {
    passSpy.mockClear();
    const s0 = submitBefore();
    const t0 = performance.now();
    const r = await Promise.race([
      t.engine.evaluate({ graph, node, seconds: f / graph.project.fps, quality: 'preview' }),
      new Promise<never>((_, rej) => setTimeout(() => rej(new Error(`HANG at frame ${f}`)), 30000)),
    ]);
    if (r.errors.size) throw new Error([...r.errors.values()].join(';'));
    const st = t.gpu.stats();
    rows.push({ f, ms: performance.now() - t0, passes: passSpy.mock.calls.length, submits: t.gpu.queueSubmits - s0, bytes: st.totalBytes, tex: st.objects.liveTextures });
  }
  await t.gpu.device.queue.onSubmittedWorkDone();
  expect(gpuErrors.slice(0, 3), 'GPU validation errors').toEqual([]);
  const max = (k: 'ms' | 'passes' | 'submits') => Math.max(...rows.map((r) => r[k]));
  const out = `${label}: maxMs ${max('ms').toFixed(0)} maxPasses ${max('passes')} maxSubmits ${max('submits')} bytes ${rows[0].bytes}->${rows.at(-1)!.bytes} tex ${rows[0].tex}->${rows.at(-1)!.tex}`;
  console.log(out);
  return rows;
}

const seq = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const jump = [...seq(0, 5), ...seq(40, 100)];
const skip = seq(0, 40).filter((f) => f % 3 === 0 || f % 7 === 0);

describe('feedback preview playback does not freeze', () => {
  for (const moving of [false, true]) {
    for (const loop of [false, true]) {
      for (const [name, fb, through] of [
        ['plain', {}, false],
        ['live', { live: true }, false],
        ['loopback', {}, true],
      ] as const) {
        it(`${moving ? 'moving' : 'still'} input, ${name}, loop ${loop}`, async () => {
          const mk = (t: H) => ringFeedback(t, fb, loop, through, moving);
          const tag = `${moving ? 'moving' : 'still'} ${name} loop=${loop}`;
          const all = [
            ...(await play(`${tag} 0..60`, mk, seq(0, 60))),
            ...(await play(`${tag} jump`, mk, jump)),
            ...(await play(`${tag} skip`, mk, skip)),
          ];
          for (const r of all) {
            expect(r.passes, `passes at ${r.f}`).toBeLessThan(200);
            expect(r.submits, `submits at ${r.f}`).toBeLessThan(40);
          }
        }, 300000);
      }
    }
  }
});
