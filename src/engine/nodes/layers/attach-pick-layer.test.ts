/**
 * Attach Layer and Pick Layer: attach then pick gives the same texels, a missing layer gives null and the line, other layers stay,
 * layers survive colour work, and every texture is free again after the cache is cleared. GPU tests.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { Engine } from '../../engine';
import { addNode, connect, createGraph } from '../../graph';
import { layersOf } from '../../lib/layers';
import { harness, type Harness } from '../../testing';
import type { AnyNodeDef, GraphDoc, ImageValue } from '../../types';

let t: Harness;
let engine: Engine;
const host = { assetInfo: () => null, assetFrame: async () => null };
const SIDE = 16;

/** A picture drawn by the pool; `shift` makes two sources differ. */
const source = (id: string, wgsl: string): AnyNodeDef =>
  ({
    id,
    title: id,
    category: 'input',
    description: 'test',
    inputs: {},
    outputs: { out: { type: 'image' } },
    params: { side: { type: 'number', default: SIDE, min: 1, max: 64 } },
    render: (ctx: any) => ({ out: ctx.gpu.pass({ label: id, size: { width: ctx.params.side, height: ctx.params.side }, wgsl }) }),
  }) as never;

beforeAll(async () => {
  t = await harness([
    source('tp-pic', 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return vec4f(uv.x, uv.y, 0.25, 1.0); }'),
    source('tp-lay', 'fn fx(uv: vec2f, px: vec2f) -> vec4f { let d = uv.x * 0.5 + uv.y * 0.5; return vec4f(d, d, d, 1.0); }'),
    source('tp-lay2', 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return vec4f(0.8, 0.4, 0.2, 1.0); }'),
  ]);
  engine = new Engine(t.gpu, t.registry, host);
});

const refsOf = (tex: GPUTexture): number => ((t.gpu as unknown as { refs: Map<GPUTexture, number> }).refs.get(tex) ?? 0);

interface Built {
  graph: GraphDoc;
  ids: Record<string, string>;
}
/** pic -> attach(depth from lay) [-> attach(matte from lay2)] -> exposure -> pick */
function build(opts: { layerSide?: number; second?: boolean; pickLayer?: string; attachLayer?: string } = {}): Built {
  let g = createGraph('t');
  g.project = { ...g.project, width: SIDE, height: SIDE, referenceSide: SIDE };
  const ids: Record<string, string> = {};
  const add = (key: string, type: string, params?: Record<string, unknown>) => {
    const a = addNode(g, t.registry, type, { x: 0, y: 0 }, params);
    g = a.graph;
    ids[key] = a.node.id;
  };
  const wire = (from: string, fromPort: string, to: string, toPort: string) => {
    g = connect(g, t.registry, { node: ids[from], port: fromPort }, { node: ids[to], port: toPort });
  };
  add('pic', 'tp-pic');
  add('lay', 'tp-lay', opts.layerSide ? { side: opts.layerSide } : undefined);
  add('att', 'attach-layer', { layer: opts.attachLayer ?? 'depth' });
  wire('pic', 'out', 'att', 'image');
  wire('lay', 'out', 'att', 'layerPicture');
  let last = 'att';
  if (opts.second) {
    add('lay2', 'tp-lay2');
    add('att2', 'attach-layer', { layer: 'matte' });
    wire('att', 'image', 'att2', 'image');
    wire('lay2', 'out', 'att2', 'layerPicture');
    last = 'att2';
  }
  add('exp', 'exposure', { stops: 0 });
  wire(last, 'image', 'exp', 'image');
  add('pick', 'pick-layer', { layer: opts.pickLayer ?? 'depth' });
  wire('exp', 'image', 'pick', 'image');
  return { graph: g, ids };
}

const evalAt = async (b: Built, node: string, port = 'image') => {
  const r = await engine.evaluate({ graph: b.graph, node: b.ids[node], port });
  expect(r.errors.size).toBe(0);
  return r;
};

describe('attach-layer and pick-layer', () => {
  it('attach then pick returns the same texels as the layer picture', async () => {
    engine.clear();
    const b = build();
    const lay = (await evalAt(b, 'lay', 'out')).value as ImageValue;
    const picked = (await evalAt(b, 'pick')).value as ImageValue;
    expect(picked.kind).toBe('image');
    expect(picked.layers).toBeUndefined();
    expect(picked.width).toBe(SIDE);
    const a = await t.pixels(lay);
    const p = await t.pixels(picked);
    expect(Array.from(p.data)).toEqual(Array.from(a.data));
  });

  it('attach adds the layer to a new value and keeps the picture as it was', async () => {
    engine.clear();
    const b = build();
    const pic = (await evalAt(b, 'pic', 'out')).value as ImageValue;
    const att = (await evalAt(b, 'att')).value as ImageValue;
    expect(att).not.toBe(pic);
    expect(pic.layers).toBeUndefined();
    expect(att.texture).toBe(pic.texture);
    expect(layersOf(att).depth).toBeDefined();
  });

  it('attach keeps the other layers', async () => {
    engine.clear();
    const b = build({ second: true });
    const att2 = (await evalAt(b, 'att2')).value as ImageValue;
    expect(Object.keys(layersOf(att2)).sort()).toEqual(['depth', 'matte']);
  });

  it('layers survive attach, Exposure and pick, and a second pick of another layer gets its own picture', async () => {
    engine.clear();
    const b = build({ second: true, pickLayer: 'matte' });
    const exp = (await evalAt(b, 'exp')).value as ImageValue;
    expect(Object.keys(layersOf(exp)).sort()).toEqual(['depth', 'matte']);
    const picked = (await evalAt(b, 'pick')).value as ImageValue;
    const m = await t.pixels(picked);
    expect(m.at(3, 3)[0]).toBeGreaterThan(190); // 0.8 of 255 in red
  });

  it('a layer of another size is resampled once to the picture size', async () => {
    engine.clear();
    const b = build({ layerSide: 8 });
    const att = (await evalAt(b, 'att')).value as ImageValue;
    const d = att.layers!.depth!;
    expect(d.texture.width).toBe(SIDE);
    expect(d.texture.height).toBe(SIDE);
  });

  it('pick on a picture without the layer gives nothing and says so on the node', async () => {
    engine.clear();
    const b = build({ pickLayer: 'normal' });
    const r = await evalAt(b, 'pick');
    expect(r.value).toBeNull();
    expect(r.notes?.get(b.ids.pick)).toBe('This picture has no Normals layer');
  });

  it('summary lines say what the nodes do or miss', () => {
    const att = t.registry.get('attach-layer')!;
    const pick = t.registry.get('pick-layer')!;
    expect(att.summary!({ layer: 'depth' } as never, new Set(['image', 'layerPicture']))).toBe('Depth layer attached');
    expect(att.summary!({ layer: 'depth' } as never, new Set(['image']))).toBe('Wire a picture into Layer picture');
    expect(pick.summary!({ layer: 'normal' } as never, new Set(['image']))).toBe('Normals layer');
  });

  it('every texture is free after the cache is cleared', async () => {
    engine.clear();
    const b = build({ second: true });
    const exp = (await evalAt(b, 'exp')).value as ImageValue;
    await evalAt(b, 'pick');
    const texs = [exp.texture, exp.layers!.depth!.texture, exp.layers!.matte!.texture];
    expect(texs.every((x) => refsOf(x) > 0)).toBe(true);
    engine.clear();
    for (const x of texs) expect(refsOf(x)).toBe(0);
    expect((engine as unknown as { layerRefs: Map<unknown, number> }).layerRefs.size).toBe(0);
    expect((engine as unknown as { cacheBytes: number }).cacheBytes).toBe(0);
  });
});
