/**
 * A realistic big live project for the speed benchmarks (docs: the owner's rule that editing a live graph of 200+ nodes must not lag).
 *
 * Lanes: every lane starts at a source (still noise / gradient / shape / pattern, an animated noise, or the bench "live camera" stand-in) and runs
 * through a chain of common 2D nodes (colour, blur, pixel, transform). Some lanes split in two for a few nodes and merge again, and the lanes are
 * joined pairwise through Merge nodes into one Image Out. Pure: no GPU, deterministic (a seeded generator, fixed ids).
 */
import { defineNode } from '../engine/define';
import { defaultParams } from '../engine/engine';
import type { Registry } from '../engine/define';
import type { AnyNodeDef, Edge, GraphDoc, NodeInstance } from '../engine/types';
import { DEFAULT_PROJECT } from '../engine/types';

/** Type id of the stand-in live source: declares the hidden `liveTick` param the player stamps (see src/io/live-stamp.ts) and draws a flat colour from it. */
export const BENCH_LIVE_TYPE = 'bench-live';

export function benchLiveDef(): AnyNodeDef {
  return defineNode({
    id: BENCH_LIVE_TYPE,
    title: 'Bench live source',
    category: 'input',
    description: 'Benchmark stand-in for a live camera: a picture that changes whenever the player stamps a new tick.',
    inputs: {},
    outputs: { image: { type: 'image', label: 'Image' } },
    params: { liveTick: { type: 'string', default: '', label: 'Live tick', visibleIf: () => false } },
    render(ctx) {
      const tick = Number(ctx.params.liveTick) || 0;
      const t = (tick % 60) / 60;
      const image = ctx.gpu.pass({
        label: 'bench-live',
        size: ctx.canvas,
        uniforms: { t },
        wgsl: /* wgsl */ `fn fx(uv: vec2f, px: vec2f) -> vec4f { return vec4f(uv.x * (0.4 + 0.6 * u.t), uv.y, 1.0 - u.t, 1.0); }`,
      });
      return { image };
    },
  }) as AnyNodeDef;
}

/** Common 2D nodes with one picture in and one out, run on their default settings (cheap to medium cost). */
export const CHAIN_TYPES = [
  'color-adjust', 'levels', 'saturation', 'exposure', 'tint', 'blur', 'sharpen', 'pixelate', 'posterize', 'invert', 'bloom', 'glow', 'transform', 'flip', 'white-balance', 'curves',
] as const;

export interface BigGraphOptions {
  /** Total node count to aim for (default 200; the result is within a few nodes of it). */
  nodes?: number;
  width?: number;
  height?: number;
  fps?: number;
  seed?: number;
  /** No animated and no live source (every lane is still): the whole graph can come from the cache, so an edit shows what it costs on top of that. */
  still?: boolean;
}

function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >> 17;
    s ^= s << 5; s >>>= 0;
    return s / 0x100000000;
  };
}

export interface BigGraph {
  graph: GraphDoc;
  /** The Image Out node. */
  out: string;
  /** Ids of the animated or live sources. */
  animated: string[];
  live: string[];
  /** Id of a node in the middle of a still lane (good for "edit something unrelated to the live part"). */
  stillMid: string;
  /** Id of a node in the middle of a lane that starts at the live source. */
  liveMid: string;
}

export function bigGraph(registry: Registry, opts: BigGraphOptions = {}): BigGraph {
  const target = opts.nodes ?? 200;
  const rand = rng(opts.seed ?? 7);
  const nodes: NodeInstance[] = [];
  const edges: Edge[] = [];
  let n = 0;
  const add = (type: string, x: number, y: number, params: Record<string, unknown> = {}): string => {
    const def = registry.get(type);
    if (!def) throw new Error(`bigGraph: unknown node type "${type}"`);
    const id = `n${String(++n).padStart(4, '0')}`;
    nodes.push({ id, type, x, y, params: { ...defaultParams(def), ...params } });
    return id;
  };
  const wire = (from: string, to: string, port = 'image') => void edges.push({ id: `e${edges.length + 1}`, from: { node: from, port: 'image' }, to: { node: to, port } });
  const animated: string[] = [];
  const live: string[] = [];

  // lanes: each is source + chain; ~16 nodes per lane at 200 nodes (13 lanes: 13 sources + 12 merges + out + ~170 chain nodes)
  const lanes = Math.max(2, Math.round(target / 15.5));
  const chainTotal = Math.max(0, target - lanes - (lanes - 1) - 1);
  const perLane = Math.floor(chainTotal / lanes);
  let extra = chainTotal - perLane * lanes;
  const tails: string[] = [];
  const laneNodes: string[][] = [];
  let stillMid = '';
  let liveMid = '';
  for (let l = 0; l < lanes; l++) {
    const y = l * 190;
    const kind = opts.still && (l % 6 === 0 || l % 6 === 3) ? 5 : l % 6;
    let src: string;
    if (kind === 0) {
      src = add('noise', 0, y, { seed: 10 + l, scale: 90 + l * 11, evolution: 2, colorA: [0.05, 0.1, 0.3, 1], colorB: [0.9, 0.6, 0.2, 1] });
      animated.push(src);
    } else if (kind === 1) src = add('gradient', 0, y, { kind: 'linear', angle: l * 23 });
    else if (kind === 2) src = add('shape', 0, y, { kind: 'circle', fill: [rand(), rand(), rand(), 1] });
    else if (kind === 3) {
      src = add(BENCH_LIVE_TYPE, 0, y);
      live.push(src);
    } else if (kind === 4) src = add('pattern', 0, y);
    else src = add('noise', 0, y, { seed: 100 + l, scale: 60 + l * 7 });
    const mine = [src];
    let prev = src;
    const branches = l % 3 === 1;
    const len = perLane + (extra-- > 0 ? 1 : 0) - (branches ? 3 : 0);
    let x = 260;
    for (let i = 0; i < len; i++) {
      const type = CHAIN_TYPES[Math.floor(rand() * CHAIN_TYPES.length)];
      const id = add(type, x, y);
      wire(prev, id);
      mine.push(id);
      prev = id;
      x += 250;
      if (branches && i === Math.floor(len / 2)) {
        // a branch: two nodes on the side, joined back through a Merge (3 nodes)
        const a = add(CHAIN_TYPES[Math.floor(rand() * CHAIN_TYPES.length)], x, y + 90);
        wire(prev, a);
        const b = add(CHAIN_TYPES[Math.floor(rand() * CHAIN_TYPES.length)], x + 250, y + 90);
        wire(a, b);
        const m = add('merge', x + 500, y, { mode: 'screen', opacity: 0.5 });
        wire(prev, m, 'background');
        wire(b, m, 'foreground');
        mine.push(a, b, m);
        prev = m;
        x += 750;
      }
    }
    if (l === 2) stillMid = mine[Math.floor(mine.length / 2)];
    if (kind === 3 && !liveMid) liveMid = mine[Math.floor(mine.length / 2)];
    laneNodes.push(mine);
    tails.push(prev);
  }
  // join lanes pairwise (a balanced tree of Merge nodes)
  let level = tails;
  let col = 0;
  while (level.length > 1) {
    const next: string[] = [];
    for (let i = 0; i < level.length; i += 2) {
      if (i + 1 >= level.length) {
        next.push(level[i]);
        continue;
      }
      const m = add('merge', 4400 + col * 260, i * 95, { mode: 'normal', opacity: 0.6 });
      wire(level[i], m, 'background');
      wire(level[i + 1], m, 'foreground');
      next.push(m);
    }
    level = next;
    col++;
  }
  const out = add('image-out', 4400 + col * 260, 0);
  wire(level[0], out);
  const graph: GraphDoc = {
    schema: 'rsmps/graph',
    version: 2,
    name: 'Bench: big graph',
    project: { ...DEFAULT_PROJECT, width: opts.width ?? 640, height: opts.height ?? 360, fps: opts.fps ?? 24, duration: 4, loop: true },
    nodes,
    edges,
    frames: [],
  };
  return { graph, out, animated, live, stillMid, liveMid };
}
