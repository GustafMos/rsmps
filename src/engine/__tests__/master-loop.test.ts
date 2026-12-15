import { describe, expect, it } from 'vitest';
import { defineNode } from '../define';
import { addNode, connect, createGraph } from '../graph';
import { sampleAt, sourceChain } from '../lib/util-testsource';
import type { Harness } from '../testing';
import type { GraphDoc } from '../types';
import { harness } from '../testing';

/** Brightness = one clock number / 10, picked by the `what` param. */
const clockProbe = defineNode({
  id: 'clock-probe',
  title: 'clock-probe',
  category: 'input',
  description: 'test: shows a clock number',
  inputs: {},
  outputs: { image: { type: 'image' } },
  params: { what: { type: 'string', default: 'phase' } },
  render(ctx) {
    const t = ctx.time;
    const v = ({ phase: t.phase, loopSeconds: t.loopSeconds / 10, loopFrames: t.loopFrames / 100, duration: t.duration / 100 } as Record<string, number>)[ctx.params.what as string];
    return { image: ctx.gpu.pass({ size: { width: 4, height: 4 }, uniforms: { v }, wgsl: 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return vec4f(u.v, u.v, u.v, 1.0); }' }) };
  },
});
/** probe on its own (no input), or probe -> repeat. */
function probeGraph(t: Harness, what: string, project: Partial<GraphDoc['project']>, repeatLength?: number): { graph: GraphDoc; node: string } {
  let g = createGraph('master-loop');
  g.project = { ...g.project, fps: 10, loop: true, width: 4, height: 4, ...project };
  const a = addNode(g, t.registry, 'clock-probe', { x: 0, y: 0 }, { what });
  if (repeatLength === undefined) return { graph: a.graph, node: a.node.id };
  const r = addNode(a.graph, t.registry, 'repeat', { x: 0, y: 0 }, { length: repeatLength });
  return { graph: connect(r.graph, t.registry, { node: a.node.id, port: 'image' }, { node: r.node.id, port: 'image' }), node: r.node.id };
}
const px = (v: number) => Math.round(255 * v);
const near = (a: number, b: number) => expect(Math.abs(a - b)).toBeLessThanOrEqual(1);

describe('master loop in the engine', () => {
  it('absent loopLength: phase and loop numbers are the project length (as before the split)', async () => {
    const t = await harness([clockProbe]);
    const base = { fps: 10, duration: 4 };
    const phase = probeGraph(t, 'phase', base);
    near(await sampleAt(t, phase.graph, phase.node, 1), px(0.25));
    const len = probeGraph(t, 'loopSeconds', base);
    near(await sampleAt(t, len.graph, len.node, 1), px(0.4));
  });
  it('phase is the position in the master loop; duration stays the project length', async () => {
    const t = await harness([clockProbe]);
    const base = { fps: 10, duration: 8, loopLength: 2 };
    const phase = probeGraph(t, 'phase', base);
    near(await sampleAt(t, phase.graph, phase.node, 0.5), px(0.25));
    near(await sampleAt(t, phase.graph, phase.node, 2.5), px(0.25)); // the second loop
    near(await sampleAt(t, phase.graph, phase.node, 7.5), px(0.75));
    const frames = probeGraph(t, 'loopFrames', base);
    near(await sampleAt(t, frames.graph, frames.node, 0), px(0.2));
    const dur = probeGraph(t, 'duration', base);
    near(await sampleAt(t, dur.graph, dur.node, 0), px(0.08));
  });
  it('changing loopLength re-renders (the cache key carries it)', async () => {
    const t = await harness([clockProbe]);
    const a = probeGraph(t, 'phase', { duration: 8, loopLength: 2 });
    const b = { ...a.graph, project: { ...a.graph.project, loopLength: 4 } };
    near(await sampleAt(t, a.graph, a.node, 1), px(0.5));
    near(await sampleAt(t, b, a.node, 1), px(0.25));
  });
  it('a Repeat still gives its input its own loop: inside it the repeat length IS the loop', async () => {
    const t = await harness([clockProbe]);
    // in the master loop of 2 s, 1.5 s would be phase 0.75; inside the Repeat the loop is 1 s, so 1.5 s is 0.5 into it
    const probe = probeGraph(t, 'phase', { duration: 8, loopLength: 2 }, 1);
    near(await sampleAt(t, probe.graph, probe.node, 1.5), px(0.5));
  });
});
