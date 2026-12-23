import { describe, expect, it } from 'vitest';
import { harness } from '../testing';
import { createGraph } from '../graph';
import type { GraphDoc } from '../types';

/**
 * "Caching in the wrong order, playback jumps back and forth": a frame must look the same however it was reached (in order, scrubbed,
 * shuffled, reversed, or asked while another frame is being rendered). Pictures inside 3D models (material maps, Image to 3D, Picture on
 * Surface) used to be keyed as plain numbers, so a 3D Scene showed one cached picture for every frame.
 */
const FPS = 8;
const FRAMES = 8;
const SIZE = 48;

type Spec = {
  name: string;
  nodes: Record<string, [string, Record<string, unknown>?]>;
  edges?: [string, string, string, string][];
  out: string;
  port?: string;
  /** Simulations step from the previous frame: out-of-order rendering may differ legitimately (reported, not asserted). */
  stateful?: boolean;
  /** The graph is expected to change from frame to frame. */
  moves?: boolean;
};

const specs: Spec[] = [
  // a Material whose pictures animate, riding on a model part (valueSig used to look at colorMap only)
  ...(['colorMap', 'normalMap', 'roughnessMap', 'emissionMap', 'matcap'] as const).map((port): Spec => ({
    name: `animated ${port} -> material -> object-3d -> scene-3d`,
    nodes: { n: ['gradient', { animate: 'rotate', cycles: 1 }], m: ['material', port === 'emissionMap' ? { emissionStrength: 2 } : port === 'roughnessMap' ? { model: 'pbr' } : port === 'matcap' ? { model: 'matcap' } : {}], o: ['object-3d', {}], s: ['scene-3d', {}] },
    edges: [['n', 'image', 'm', port], ['m', 'material', 'o', 'material'], ['o', 'model', 's', 'models']],
    out: 's',
    moves: true,
  })),
  { name: 'object-3d spin -> scene-3d', nodes: { o: ['object-3d', { shape: 'torus', spinX: 1 }], s: ['scene-3d', {}] }, edges: [['o', 'model', 's', 'models']], out: 's', moves: true },
  { name: 'animated picture -> image-to-3d model -> scene-3d', nodes: { n: ['gradient', { animate: 'rotate', cycles: 1 }], i: ['image-to-3d', {}], s: ['scene-3d', {}] }, edges: [['n', 'image', 'i', 'image'], ['i', 'model', 's', 'models']], out: 's', moves: true },
  { name: 'animated picture -> picture-on-surface model -> scene-3d', nodes: { n: ['gradient', { animate: 'rotate', cycles: 1 }], o: ['object-3d', { shape: 'sphere' }], p: ['picture-on-surface', { size: 1 }], s: ['scene-3d', {}] }, edges: [['o', 'model', 'p', 'surface'], ['n', 'image', 'p', 'picture'], ['p', 'model', 's', 'models']], out: 's', moves: true },
  // what leaves marks behind keeps where its Motion was at earlier moments (lib/past-motion.ts)
  { name: 'walking character -> footprints and drips -> scene-3d', nodes: { p: ['path-3d', { shape: 'points', points: '0, 0, 0\n0, 0, 1.2' }], w: ['follow-path', { mode: 'once' }], a: ['action-sequence', { actions: '0 walk' }], c: ['character-3d', {}], f: ['footprints', {}], d: ['drips', { every: 0.1 }], s: ['scene-3d', {}] }, edges: [['p', 'path', 'w', 'path'], ['w', 'motion', 'a', 'motion'], ['a', 'body', 'c', 'pose'], ['w', 'motion', 'c', 'motion'], ['c', 'leftFoot', 'f', 'leftFoot'], ['c', 'rightFoot', 'f', 'rightFoot'], ['w', 'motion', 'd', 'motion'], ['c', 'model', 's', 'models'], ['f', 'model', 's', 'models'], ['d', 'model', 's', 'models']], out: 's', moves: true },
  // a Sky made of a moving picture: everything taken from it (light on matte, haze, the mirrored and the traced picture) follows the frame
  ...([['classic', {}, false], ['matched', { skyLight: 'matched' }, false], ['matched, haze', { skyLight: 'matched' }, true], ['matched, floor reflections', { skyLight: 'matched', reflections: 'floor' }, false], ['raytraced', { raytraced: true, rtViewSamples: 2, rtRenderSamples: 2 }, false]] as const).map(([what, scene, haze]): Spec => ({
    name: `moving sky picture and brightness, ${what} -> scene-3d`,
    // (in "classic" only the picture moves, the brightness stands: a sky kept from the first frame would leave every frame alike)
    nodes: {
      n: ['gradient', { animate: 'rotate', cycles: 1 }],
      b: ['keyframes', { curve: { keys: [{ t: 0, v: 0.2, interp: 'linear' }, { t: 1, v: 1.6, interp: 'linear' }] } }],
      k: ['sky', { sky: 'own' }],
      o: ['object-3d', { shape: 'sphere' }],
      floor: ['object-3d', { shape: 'plane', posY: -0.6, objectScale: 3 }],
      s: ['scene-3d', scene],
      ...(haze ? { h: ['fog-3d', { density: 0.4 }] as [string, Record<string, unknown>] } : {}),
    },
    edges: [['n', 'image', 'k', 'picture'], ...(what === 'classic' ? [] : [['b', 'value', 'k', 'brightness'] as [string, string, string, string]]), ['k', 'sky', 's', 'sky'], ['o', 'model', 's', 'models'], ['floor', 'model', 's', 'models'], ...(haze ? [['s', 'image', 'h', 'picture'], ['s', 'depth', 'h', 'depth']] as [string, string, string, string][] : [])],
    out: haze ? 'h' : 's',
    moves: true,
  })),
];

function build(t: Awaited<ReturnType<typeof harness>>, spec: Spec): GraphDoc {
  const nodes = Object.entries(spec.nodes).map(([id, [type, params]]) => {
    const def = t.registry.get(type);
    if (!def) throw new Error(`no node ${type}`);
    const full: Record<string, unknown> = {};
    for (const [k, p] of Object.entries(def.params as Record<string, { default: unknown }>)) full[k] = structuredClone(p.default);
    return { id, type, x: 0, y: 0, params: { ...full, ...(params ?? {}) } };
  });
  const edges = (spec.edges ?? []).map(([fn, fp, tn, tp], i) => ({ id: `e${i}`, from: { node: fn, port: fp }, to: { node: tn, port: tp } }));
  const base = createGraph(spec.name);
  return { ...base, project: { ...base.project, width: SIZE, height: SIZE, fps: FPS, duration: FRAMES / FPS, loop: true }, nodes, edges } as unknown as GraphDoc;
}

async function shot(t: Awaited<ReturnType<typeof harness>>, g: GraphDoc, spec: Spec, f: number, quality?: 'final'): Promise<string> {
  // a 3D Scene first answers with a quick picture (marked provisional) and sharpens it on later asks: compare what it settles on
  // (a traced picture in the view waits for its program to be built: ask for it as an export does)
  const ask = () => t.engine.evaluate({ graph: g, node: spec.out, port: spec.port, seconds: f / FPS, quality: spec.name.includes('raytraced') ? 'final' : quality });
  let r = await ask();
  for (let n = 0; r.provisional?.size && n < 20; n++) r = await ask();
  expect(r.provisional?.size ?? 0, 'the picture settles').toBe(0);
  if (r.errors.size) throw new Error([...r.errors.entries()].map(([k, v]) => `${k}: ${v}`).join(';'));
  if (!r.value) return 'null';
  const px = await t.pixels(r.value as never);
  let h = 0;
  for (let i = 0; i < px.data.length; i++) h = (Math.imul(h, 31) + px.data[i]) | 0;
  return `${h}`;
}

const SHUFFLED = [5, 2, 7, 0, 3, 6, 1, 4];
const REVERSED = [7, 6, 5, 4, 3, 2, 1, 0];
const only = process.env.ONLY ? new RegExp(process.env.ONLY) : null;
const report: string[] = [];

describe('frames do not depend on the order they are asked for', () => {
  for (const spec of specs) {
    if (only && !only.test(spec.name)) continue;
    it(spec.name, { timeout: 300_000 }, async () => {
      const A = await harness();
      const g = build(A, spec);
      const ref: string[] = [];
      for (let f = 0; f < FRAMES; f++) ref.push(await shot(A, g, spec, f));
      // truth: each frame on its own brand-new engine (no cache at all)
      const truth: string[] = [];
      if (!spec.stateful) for (let f = 0; f < FRAMES; f++) { const T = await harness(); truth.push(await shot(T, build(T, spec), spec, f)); }
      const distinct = new Set(truth.length ? truth : ref).size;
      const bad: string[] = [];
      // an export: every frame in order, final quality, on one engine, against that frame alone
      if (spec.name.startsWith('moving sky')) {
        const E = await harness();
        const gE = build(E, spec);
        for (let f = 0; f < FRAMES; f++) {
          const inOrder = await shot(E, gE, spec, f, 'final');
          if (f % 3) continue;
          const F = await harness();
          if (inOrder !== await shot(F, build(F, spec), spec, f, 'final')) bad.push(`final-in-order#${f}`);
        }
      }
      const note = (label: string, f: number, got: string) => {
        if (got !== ref[f]) bad.push(`${label}#${f}${ref.indexOf(got) >= 0 ? `(=in-order #${ref.indexOf(got)})` : ''}`);
      };
      if (truth.length) truth.forEach((h, f) => note('in-order-vs-fresh', f, h));
      // 1. same engine, now cached, shuffled
      for (const f of SHUFFLED) note('cached-shuffled', f, await shot(A, g, spec, f));
      // 2. fresh engine, shuffled
      const B = await harness();
      const gB = build(B, spec);
      for (const f of SHUFFLED) note('fresh-shuffled', f, await shot(B, gB, spec, f));
      // 3. fresh engine, reversed
      const C = await harness();
      const gC = build(C, spec);
      for (const f of REVERSED) note('fresh-reversed', f, await shot(C, gC, spec, f));
      // 4. fresh engine, overlapping (player + background fill)
      const D = await harness();
      const gD = build(D, spec);
      await Promise.all(SHUFFLED.map((f) => D.engine.evaluate({ graph: gD, node: spec.out, port: spec.port, seconds: f / FPS })));
      // settling takes turns: more standing pictures at once than the graphics card keeps never finish
      for (const f of SHUFFLED) note('overlap', f, await shot(D, gD, spec, f));
      const line = `${bad.length ? 'MISMATCH' : 'ok      '} | ${spec.name} | distinct frames ${distinct}/${FRAMES}${process.env.HASHES ? ` [truth ${truth.join(',')}] [inorder ${ref.join(',')}]` : ''}${spec.stateful ? ' | stateful' : ''}${bad.length ? ` | ${bad.join(' ')}` : ''}`;
      report.push(line);
      if (spec.moves) expect(distinct, 'the graph really moves').toBeGreaterThan(1);
      if (!spec.stateful) expect(bad, 'frames must match in-order render').toEqual([]);
    });
  }
});
