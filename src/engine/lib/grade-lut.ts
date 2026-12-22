/**
 * "Export LUT": a grade (a straight line of pure per-pixel colour nodes) as one .cube file. The line is fed the identity table
 * (nodes/input/lut-identity.node.ts) instead of its picture, evaluated once at the current time, and read back. Everything wired
 * into number settings stays wired, so those values are the ones of that moment.
 *
 * The grade's own nodes are used (rewired in a throwaway copy of the document), so bypass, group settings and wires behave exactly
 * as in the graph.
 */
import type { Registry } from '../define';
import { defaultParams } from '../engine';
import { inputType, outputType } from '../graph';
import { defOf, levelGraph, withLevel } from '../group';
import type { GraphDoc, NodeInstance, Value } from '../types';
import { writeCube } from './color-math';
import { halfToFloat } from './depth-ai-math';

export const LUT_SIZE = 33;
const SOURCE_ID = 'lut-identity-source';
const SOURCE_TYPE = 'lut-identity';

/** Why this node, set like this, is not a pure colour change (null = it is). */
type Check = (p: Record<string, unknown>) => string | null;
const always: Check = () => null;
const grain = (stepped: unknown, p: Record<string, unknown>): string | null => (!stepped && p.blend === 'grain' ? 'uses a grainy dissolve, which depends on where a pixel is' : null);
const usesAlpha = (v: unknown) => v === 'a';

/**
 * Nodes whose result at a pixel depends only on that pixel's colour: no position, no neighbours, no statistics, no randomness.
 * A test (grade-lut.test.ts) makes every node of nodes/color appear here or in `NOT_PURE`.
 */
export const PURE_COLOR: Record<string, Check> = {
  'white-balance': (p) => (p.mode === 'auto' ? 'is on Automatic, which measures the picture' : null),
  exposure: always,
  'color-wheels': always,
  curves: always,
  levels: always,
  saturation: always,
  'color-adjust': always,
  'color-space': always,
  lut: always,
  'film-stock': always,
  invert: always,
  posterize: always,
  threshold: always,
  tint: always,
  'gradient-map': (p) => grain(p.stepped, p),
  'color-cycle': (p) => grain(p.hard, p),
  recolor: (p) => (p.mode === 'ink' && p.transparentPaper ? 'makes the paper see-through' : null),
  'remove-guide': (p) => (p.output === 'ink' ? 'makes the paper see-through' : null),
  'bit-crush': (p) => ((p.dither as number) > 0 ? 'has Dither noise on, which depends on where a pixel is (set it to 0)' : null),
  channels: (p) =>
    p.operation === 'luma-to-alpha' || p.operation === 'alpha-to-luma' || (p.operation === 'extract' && usesAlpha(p.channel)) || (p.operation === 'pack' && ([p.outR, p.outG, p.outB].some(usesAlpha) || p.outA !== 'a'))
      ? 'works on see-through parts, which a LUT cannot hold'
      : null,
  'picture-math': (p) => (p.alpha ? 'changes see-through parts, which a LUT cannot hold' : null),
};
/** Colour nodes that can never go into a LUT. */
export const NOT_PURE: readonly string[] = ['hsl-qualifier', 'match-colors', 'paper-clean', 'scope', 'split-channels', 'join-channels'];

export type LutChain = { ok: true; chain: string[] } | { ok: false; reason: string };

const PICTURE = new Set(['image', 'mask']);

/**
 * The single straight picture line through `ids` (a frame's nodes or a selection), first to last. Nodes that only make values
 * (numbers, colours) are left out; bypassed nodes belong to the line but are not checked, as the graph skips them.
 */
export function lutChain(g: GraphDoc, registry: Registry, ids: readonly string[]): LutChain {
  const no = (reason: string): LutChain => ({ ok: false, reason });
  const name = (n: NodeInstance) => n.label || defOf(registry, n)?.title || n.type;
  const members = g.nodes.filter((n) => {
    if (!ids.includes(n.id)) return false;
    const def = defOf(registry, n);
    return !def || [...Object.values(def.inputs as Record<string, { type: string }>), ...Object.values(def.outputs as Record<string, { type: string }>)].some((p) => PICTURE.has(p.type));
  });
  if (!members.length) return no('There are no color nodes here.');
  const byId = new Map(members.map((n) => [n.id, n]));
  const mainInput = (n: NodeInstance): string | undefined => {
    const inputs = (defOf(registry, n)?.inputs ?? {}) as Record<string, { type: string }>;
    return inputs.image ? 'image' : Object.keys(inputs).find((k) => inputs[k].type === 'image');
  };

  for (const n of members) {
    if (n.bypass) continue;
    const def = defOf(registry, n);
    const check = def ? PURE_COLOR[n.type] : undefined;
    if (!def || !check) return no(`${name(n)} is not a plain color change, so it cannot go into a LUT.`);
    const why = check({ ...defaultParams(def), ...n.params });
    if (why) return no(`${name(n)} ${why}. It cannot go into a LUT.`);
    for (const e of g.edges) {
      if (e.to.node !== n.id || e.to.port === mainInput(n)) continue;
      if (e.to.port === 'mask') return no(`${name(n)} has a mask wired in. A LUT cannot hold a mask.`);
      const port = (def.inputs as Record<string, { type: string; label?: string }>)[e.to.port];
      const param = def.params[e.to.port] as { perPixel?: boolean; label?: string } | undefined;
      const from = outputType(g, registry, e.from.node, e.from.port);
      const takesPicture = (port && PICTURE.has(port.type)) || param?.perPixel || PICTURE.has(String(inputType(g, registry, n.id, e.to.port)));
      if (takesPicture && from && PICTURE.has(from)) return no(`${name(n)} has a picture wired into ${param?.label ?? port?.label ?? e.to.port}. A LUT cannot hold that.`);
    }
  }

  // the picture wires between the members
  const links = g.edges.filter((e) => byId.has(e.from.node) && byId.has(e.to.node) && e.to.port === mainInput(byId.get(e.to.node)!) && outputType(g, registry, e.from.node, e.from.port) === 'image');
  const after = (id: string) => links.filter((e) => e.from.node === id).map((e) => e.to.node);
  const starts = members.filter((n) => !links.some((e) => e.to.node === n.id));
  const ends = members.filter((n) => !after(n.id).length);
  if (ends.length > 1 && starts.length === 1) return no(`There is more than one end (${ends.map(name).join(' and ')}). A LUT needs one straight line.`);
  if (starts.length !== 1) return no(`The line is broken: ${starts.map(name).join(' and ')} each start on their own. Wire them one after another.`);
  const chain: string[] = [];
  for (let id: string | undefined = starts[0].id; id && !chain.includes(id); ) {
    chain.push(id);
    const next: string[] = [...new Set(after(id))];
    if (next.length > 1) return no(`${name(byId.get(id)!)} feeds more than one node of the grade. A LUT needs one straight line.`);
    id = next[0];
  }
  if (chain.length !== members.length) return no('The line is broken: not every node is on one straight line.');
  if (chain.every((id) => byId.get(id)!.bypass)) return no('Every node of the grade is bypassed.');
  return { ok: true, chain };
}

export interface LutEvalOptions {
  seconds: number;
  item: number;
  canvas: { width: number; height: number };
  /** Reads the result while the engine still holds it. */
  use(value: Value | null): Promise<void>;
}

export interface LutDeps {
  evaluate(graph: GraphDoc, node: string, opts: LutEvalOptions): Promise<unknown>;
  gpu: {
    read(image: { texture: GPUTexture; width: number; height: number }): Promise<Uint8ClampedArray>;
    readFloat(image: { texture: GPUTexture; width: number; height: number }): Promise<Uint16Array>;
  };
}

/** The .cube text of a checked chain. `highPrecision` is false when the device could only draw 8-bit pictures. */
export async function gradeLutText(
  deps: LutDeps,
  req: { graph: GraphDoc; path: readonly string[]; chain: readonly string[]; registry: Registry; seconds: number; item: number; title: string; size?: number },
): Promise<{ text: string; highPrecision: boolean }> {
  const n = req.size ?? LUT_SIZE;
  const level = levelGraph(req.graph, req.path);
  const first = level.nodes.find((x) => x.id === req.chain[0])!;
  const inputs = (defOf(req.registry, first)?.inputs ?? {}) as Record<string, { type: string }>;
  const port = inputs.image ? 'image' : Object.keys(inputs).find((k) => inputs[k].type === 'image')!;
  const temp: GraphDoc = {
    ...level,
    nodes: [...level.nodes, { id: SOURCE_ID, type: SOURCE_TYPE, x: first.x, y: first.y, params: { size: n } }],
    edges: [...level.edges.filter((e) => !(e.to.node === first.id && e.to.port === port)), { id: `${SOURCE_ID}-wire`, from: { node: SOURCE_ID, port: 'image' }, to: { node: first.id, port } }],
  };
  const root = withLevel(req.graph, req.path, temp);
  const doc: GraphDoc = { ...root, project: { ...root.project, precision: 'high' } };
  const canvas = { width: n * n, height: n };
  let rgb: Float32Array | null = null;
  let highPrecision = false;
  let seeThrough = false;
  await deps.evaluate(doc, [...req.path, req.chain[req.chain.length - 1]].join('/'), {
    seconds: req.seconds,
    item: req.item,
    canvas,
    use: async (v) => {
      if (!v || typeof v !== 'object' || !('kind' in v) || v.kind !== 'image' || v.width !== canvas.width || v.height !== canvas.height) return;
      highPrecision = v.texture.format === 'rgba16float';
      // the table is opaque, so straight and premultiplied values are the same unless a node made parts see-through
      let px: ArrayLike<number>;
      if (highPrecision) px = Float32Array.from(await deps.gpu.readFloat(v), halfToFloat);
      else px = Float32Array.from(await deps.gpu.read(v), (b) => b / 255);
      rgb = new Float32Array(n * n * n * 3);
      for (let y = 0; y < n; y++)
        for (let x = 0; x < n * n; x++) {
          const i = (y * n * n + x) * 4;
          if (px[i + 3] < 0.999) seeThrough = true;
          const o = ((x % n) + y * n + Math.floor(x / n) * n * n) * 3;
          rgb[o] = px[i];
          rgb[o + 1] = px[i + 1];
          rgb[o + 2] = px[i + 2];
        }
    },
  });
  if (!rgb) throw new Error('The grade did not make a picture. Check its nodes for errors.');
  if (seeThrough) throw new Error('The grade makes parts see-through. A LUT holds colors only.');
  return { text: writeCube(rgb, n, req.title), highPrecision };
}
