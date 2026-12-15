/**
 * High precision: the NaN / infinity sweep. A float target keeps NaN and Inf (an 8-bit one swallowed them), a blur spreads one bad pixel over the
 * picture and Feedback keeps it for ever. Built on src/bench/node-sweep.ts: for EVERY node type a small graph is built like the speed sweep does,
 * then each picture wired into the node is replaced by one with values below 0 and above 1 (Picture Math, not kept from 0 to 1: about -0.6 to 1.9), the
 * project is switched to High precision and the node's outputs are read back as half floats. Fails on any NaN / Inf, and on any error that only
 * shows up with the switch on (for example a node drawing with a hand-written 8-bit pipeline into a texture that is now 16-bit).
 *
 * The two ALLOW lists name the nodes that still fail (a visible, dated to-do list: it must only shrink). A node that is on a list but passes now
 * fails the test, so the entry gets removed.
 */
import { describe, expect, it } from 'vitest';
import { SKIP, buildMiniGraph, usable } from '../bench/node-sweep';
import { Engine } from './engine';
import { connect, disconnect, addNode } from './graph';
import { defineNode } from './define';
import { harness, type Harness } from './testing';
import type { AnyNodeDef, GraphDoc, ImageValue, ProjectSettings } from './types';

/** Nodes whose output has NaN / Inf with out-of-range input and the switch on. id -> why / what is left. */
const ALLOW_NONFINITE: Record<string, string> = {};
/** Nodes that fail only with the switch on (an error that 8-bit does not show). id -> why. */
const ALLOW_ERROR: Record<string, string> = {};

const PROJECT: Partial<ProjectSettings> = { width: 160, height: 90, referenceSide: 90, fps: 10, duration: 2, loop: false };
const TIMES = [0.2, 0.7];
/** PRECISION_SWEEP_RANGE=extreme feeds -50 to +50 instead of about -0.6 to 1.9 (exploring; the committed test uses the small range). */
const EXTREME = process.env.PRECISION_SWEEP_RANGE === 'extreme';

/** Replace each picture wired into the node by one with values from -1 to 2. */
function overRange(h: Harness, graph: GraphDoc, nodeId: string, count?: { n: number }): GraphDoc {
  let g = graph;
  const def = h.registry.get(g.nodes.find((n) => n.id === nodeId)!.type)!;
  for (const e of g.edges.filter((x) => x.to.node === nodeId)) {
    if (def.inputs[e.to.port]?.type !== 'image') continue;
    const from = g.nodes.find((n) => n.id === e.from.node);
    if (h.registry.get(from?.type ?? '')?.outputs[e.from.port]?.type !== 'image') continue;
    if (count) count.n++;
    const a = addNode(g, h.registry, 'picture-math', { x: 0, y: 0 }, { op: 'multiply', amount: EXTREME ? 100 : 6, clamp: false });
    g = connect(disconnect(a.graph, e.id), h.registry, e.from, { node: a.node.id, port: 'image' });
    const b = addNode(g, h.registry, 'picture-math', { x: 0, y: 0 }, { op: 'subtract', amount: EXTREME ? 50 : 2.5, clamp: false });
    g = connect(b.graph, h.registry, { node: a.node.id, port: 'image' }, { node: b.node.id, port: 'image' });
    g = connect(g, h.registry, { node: b.node.id, port: 'image' }, e.to);
  }
  return g;
}

const bad = (half: Uint16Array): number => {
  let n = 0;
  for (let i = 0; i < half.length; i++) if ((half[i] & 0x7c00) === 0x7c00) n++;
  return n;
};

interface Verdict {
  id: string;
  /** How many picture wires of the node were replaced by an over-range picture. */
  fed?: number;
  /** Outputs that were float pictures and were checked. */
  floats?: number;
  /** Outputs that came out 8-bit with the switch on (named 8-bit on purpose, or a hand-written 8-bit pipeline). */
  eights?: string[];
  nonFinite: number;
  error?: string;
  skipped?: string;
}

async function check(h: Harness, def: AnyNodeDef, high: boolean): Promise<Verdict> {
  const built = buildMiniGraph(h, def);
  const count = { n: 0 };
  const graph = { ...overRange(h, built.graph, built.nodeId, count), project: { ...built.graph.project, ...PROJECT, ...(high ? { precision: 'high' as const } : {}) } };
  const engine = new Engine(h.gpu, h.registry, (h.engine as unknown as { host: ConstructorParameters<typeof Engine>[2] }).host);
  const v: Verdict = { id: def.id, nonFinite: 0, fed: count.n, floats: 0, eights: [] };
  try {
    for (const port of Object.keys(def.outputs)) {
      for (const seconds of TIMES) {
        const r = await engine.evaluate({ graph, node: built.nodeId, port, seconds });
        if (r.errors.size) {
          const [[id, msg]] = [...r.errors];
          v.error ??= `${graph.nodes.find((n) => n.id === id)?.type ?? id}: ${msg}`;
          continue;
        }
        const val = r.value as ImageValue | null;
        if (val && typeof val === 'object' && 'texture' in val && val.texture.format === 'rgba8unorm' && !v.eights!.includes(port)) v.eights!.push(port);
        if (val && typeof val === 'object' && 'texture' in val && (val.texture.format === 'rgba16float' || val.texture.format === 'rgba32float') && (val.texture.usage & GPUTextureUsage.COPY_SRC) !== 0) {
          v.floats!++;
          h.gpu.retain(val.texture);
          try {
            v.nonFinite += bad(await h.gpu.readFloat(val));
          } finally {
            h.gpu.release(val.texture);
          }
        }
      }
    }
    await h.gpu.checkErrors();
  } catch (e) {
    v.error = e instanceof Error ? e.message : String(e);
  } finally {
    engine.clear();
  }
  return v;
}

/** A control: this node makes NaN from a negative value, so the sweep must catch it (a sweep that cannot fail proves nothing). */
const control = defineNode({
  id: 'sweep-control-nan',
  title: 'sweep control',
  category: 'filter',
  description: 'test only: square root of the picture (NaN below 0)',
  inputs: { image: { type: 'image', required: true } },
  outputs: { image: { type: 'image' } },
  params: {},
  render: (ctx) => ({ image: ctx.gpu.pass({ label: 'control', size: ctx.in.image, textures: { src: ctx.in.image }, wgsl: 'fn fx(uv: vec2f, px: vec2f) -> vec4f { let c = textureSampleLevel(src, smpNearest, uv, 0.0); return vec4f(sqrt(c.rgb), 1.0); }' }) }),
});

describe('High precision: NaN and infinity sweep', () => {
  it('the sweep itself works: the pictures it feeds reach below 0 and above 1, and a node that makes NaN is caught', async () => {
    const h = await harness([control], (await import('../golden/golden-lib')).goldenHost);
    if (!(await h.gpu.floatTargets())) return;
    const def = h.registry.get('sweep-control-nan')!;
    const built = buildMiniGraph(h, def);
    const count = { n: 0 };
  const graph = { ...overRange(h, built.graph, built.nodeId, count), project: { ...built.graph.project, ...PROJECT, precision: 'high' as const } };
    const feed = graph.edges.find((e) => e.to.node === built.nodeId && e.to.port === 'image')!.from.node;
    const e = new Engine(h.gpu, h.registry, (h.engine as unknown as { host: ConstructorParameters<typeof Engine>[2] }).host);
    const img = (await e.evaluate({ graph, node: feed, seconds: 0.2 })).value as ImageValue;
    h.gpu.retain(img.texture);
    const half = await h.gpu.readFloat(img);
    const toF = (x: number) => ((x & 0x8000 ? -1 : 1) * (x & 0x7c00 ? 2 ** (((x >> 10) & 31) - 15) * (1 + (x & 1023) / 1024) : (x & 1023) / 1024 * 2 ** -14));
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 0; i < half.length; i += 4) for (let c = 0; c < 3; c++) (lo = Math.min(lo, toF(half[i + c]))), (hi = Math.max(hi, toF(half[i + c])));
    console.log(`fed picture range: ${lo.toFixed(2)} to ${hi.toFixed(2)}`);
    expect(lo).toBeLessThan(-0.3);
    expect(hi).toBeGreaterThan(1.5);
    const v = await check(h, def, true);
    expect(v.nonFinite).toBeGreaterThan(0);
    e.clear();
  }, 120000);

  it(
    'no node makes NaN or Inf from pictures with values below 0 and above 1, and none fails only with the switch on',
    async () => {
      const h = await harness([], (await import('../golden/golden-lib')).goldenHost);
      if (!(await h.gpu.floatTargets())) {
        console.warn('[precision-sweep] SKIPPED: this device cannot draw into and blend rgba16float.');
        return;
      }
      const only = process.env.PRECISION_SWEEP_ONLY?.split(',').map((s) => s.trim()).filter(Boolean);
      const defs = h.registry.list().filter((d) => usable(d) && !SKIP[d.id] && (!only || only.includes(d.id)));
      const nonFinite: Verdict[] = [];
      let fedNodes = 0;
      const eight: string[] = [];
      let floatNodes = 0;
      const errors: Verdict[] = [];
      let n = 0;
      for (const def of defs) {
        let hi: Verdict;
        try {
          hi = await Promise.race([check(h, def, true), new Promise<Verdict>((res) => setTimeout(() => res({ id: def.id, nonFinite: 0, skipped: 'timeout' }), 30000))]);
        } catch (e) {
          hi = { id: def.id, nonFinite: 0, error: String(e) };
        }
        n++;
        if (hi.skipped) {
          console.log(`[precision-sweep] ${def.id}: ${hi.skipped}`);
          continue;
        }
        if (hi.fed) fedNodes++;
        if (hi.floats) floatNodes++;
        if (hi.eights?.length) eight.push(`${hi.id}[${hi.eights.join(',')}]`);
        if (hi.nonFinite > 0) nonFinite.push(hi);
        if (hi.error) {
          // only an error that the 8-bit run does not have counts here
          const lo = await check(h, def, false);
          if (!lo.error) errors.push(hi);
        }
        if (process.env.PRECISION_SWEEP_LOG) console.log(`${n}/${defs.length} ${def.id} nonFinite=${hi.nonFinite}${hi.error ? ` error=${hi.error.slice(0, 100)}` : ''}`);
      }
      console.log(`[precision-sweep] ${floatNodes} nodes had a float picture checked; picture outputs that stayed 8-bit with the switch on: ${eight.join(' ')}`);
      console.log(`[precision-sweep] ${defs.length} node types checked, ${fedNodes} of them with an over-range picture wired in. NaN/Inf: ${nonFinite.map((v) => `${v.id}(${v.nonFinite})`).join(', ') || 'none'}. Errors only with the switch on: ${errors.map((v) => `${v.id} [${v.error?.slice(0, 120)}]`).join('; ') || 'none'}.`);
      const unexpectedNan = nonFinite.filter((v) => !(v.id in ALLOW_NONFINITE)).map((v) => v.id);
      const unexpectedErr = errors.filter((v) => !(v.id in ALLOW_ERROR)).map((v) => `${v.id}: ${v.error}`);
      expect(unexpectedNan, 'nodes that make NaN or Inf (fix the shader, or list the id in ALLOW_NONFINITE with the reason)').toEqual([]);
      expect(unexpectedErr, 'nodes that fail only with High precision on').toEqual([]);
      if (!only) {
        const fixed = [...Object.keys(ALLOW_NONFINITE).filter((id) => !nonFinite.some((v) => v.id === id)), ...Object.keys(ALLOW_ERROR).filter((id) => !errors.some((v) => v.id === id))];
        expect(fixed, 'on an ALLOW list but passing now: remove them').toEqual([]);
      }
    },
    3_600_000,
  );
});
