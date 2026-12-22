import { describe, expect, it } from 'vitest';
import { defaultParams } from '../engine';
import { addNode, connect, createGraph } from '../graph';
import { harness, type Harness } from '../testing';
import type { CurveValue, GraphDoc, ImageValue } from '../types';
import { parseCube } from './color-math';
import { gradeLutText, lutChain, NOT_PURE, PURE_COLOR, type LutDeps } from './grade-lut';
import { gradeThis } from './grade-setup';

type Params = Record<string, unknown>;
const curve = (...p: [number, number][]): CurveValue => ({ keys: p.map(([t, v]) => ({ t, v, interp: 'linear' as const })) });

/** A colorful picture with plenty of mid tones. */
const picture = (t: Harness) => t.fromFn(96, 64, (x, y) => [40 + ((x * 2) % 190), 50 + y * 2.6, 200 - ((x + y) % 140), 255]);

/** source > the given color nodes, in a fresh document. */
function line(t: Harness, nodes: [string, Params?][]) {
  const s = addNode(createGraph('t'), t.registry, t.source(picture(t)), { x: 0, y: 0 });
  let g = s.graph;
  let from = { node: s.node.id, port: 'out' };
  const ids: string[] = [];
  for (const [type, params] of nodes) {
    const r = addNode(g, t.registry, type, { x: 0, y: 0 }, params);
    g = connect(r.graph, t.registry, from, { node: r.node.id, port: 'image' });
    ids.push(r.node.id);
    from = { node: r.node.id, port: 'image' };
  }
  return { g, ids, source: s.node.id };
}

const deps = (t: Harness): LutDeps => ({
  gpu: t.gpu,
  evaluate: async (graph, node, o) => {
    const res = await t.engine.evaluate({ graph, node, seconds: o.seconds, item: o.item, canvas: o.canvas, quality: 'final' });
    expect([...res.errors.values()]).toEqual([]);
    await o.use(res.value);
  },
});

const exportCube = async (t: Harness, g: GraphDoc, chain: string[]) => {
  const out = await gradeLutText(deps(t), { graph: g, path: [], chain, registry: t.registry, seconds: 0, item: 0, title: 'x grade' });
  return { ...out, cube: parseCube(out.text) };
};

const worstFromIdentity = (rgb: Float32Array, n: number) => {
  let worst = 0;
  for (let i = 0; i < n * n * n; i++) {
    const want = [i % n, Math.floor(i / n) % n, Math.floor(i / (n * n))];
    for (let c = 0; c < 3; c++) worst = Math.max(worst, Math.abs(rgb[i * 3 + c] - want[c] / (n - 1)));
  }
  return worst;
};

/** The LUT node with `text` on the same source, compared with the chain's own picture. */
async function compare(t: Harness, g: GraphDoc, ids: string[], source: { node: string; port: string }, text: string) {
  const bytes = new TextEncoder().encode(text).buffer as ArrayBuffer;
  t.engine.host.assetBytes = async () => bytes;
  const l = addNode(g, t.registry, 'lut', { x: 0, y: 0 }, { lut: ['cube'] });
  const g2 = connect(l.graph, t.registry, source, { node: l.node.id, port: 'image' });
  const read = async (node: string) => t.gpu.read((await t.evalGraph(g2, node)) as ImageValue, true);
  const a = await read(ids[ids.length - 1]);
  const b = await read(l.node.id);
  let sum = 0;
  let max = 0;
  for (let i = 0; i < a.length; i++) {
    const d = Math.abs(a[i] - b[i]);
    sum += d;
    max = Math.max(max, d);
  }
  return { mean: sum / a.length, max };
}

describe('Export LUT', () => {
  it('every node of nodes/color is listed as pure or not', async () => {
    const t = await harness();
    const files = Object.keys(import.meta.glob('../nodes/color/*.node.ts')).map((f) => f.replace(/^.*\/(.*)\.node\.ts$/, '$1'));
    expect(files.length).toBeGreaterThan(20);
    for (const id of files) {
      expect(t.registry.get(id), id).toBeTruthy();
      expect(Number(id in PURE_COLOR) + Number(NOT_PURE.includes(id)), id).toBe(1);
      // the default settings of a pure node are accepted or refused with words, never a crash
      PURE_COLOR[id]?.(defaultParams(t.registry.get(id)!));
    }
  });

  it('a neutral chain gives an identity table', async () => {
    const t = await harness();
    const { g, ids } = line(t, [['white-balance'], ['exposure'], ['color-wheels'], ['curves']]);
    const { cube, highPrecision, text } = await exportCube(t, g, ids);
    expect(highPrecision).toBe(true);
    expect(text).toContain('TITLE "x grade"');
    expect(cube.size).toBe(33);
    expect(worstFromIdentity(cube.rgb, 33)).toBeLessThan(0.002);
  });

  it('a real grade looks the same through the LUT node', async () => {
    const t = await harness();
    // "Add grade" wants a node whose picture output is called image
    const image = picture(t);
    t.registry.register({ id: 'test-photo', title: 'Photo', category: 'input', description: 'photo', inputs: {}, outputs: { image: { type: 'image' } }, params: {}, render: () => ({ image }) });
    const s = addNode(createGraph('t'), t.registry, 'test-photo', { x: 0, y: 0 });
    const made = gradeThis(s.graph, t.registry, s.node.id);
    const set = (type: string, params: Params, g: GraphDoc) => ({ ...g, nodes: g.nodes.map((n) => (n.type === type ? { ...n, params: { ...n.params, ...params } } : n)) });
    let g = set('white-balance', { temperature: 5200, tint: 0.1 }, made.graph);
    g = set('exposure', { stops: 0.4 }, g);
    g = set('color-wheels', { contrast: 1.15, gainMaster: 0.05, liftColor: [0.45, 0.5, 0.58, 1], saturation: 1.2 }, g);
    g = set('curves', { master: curve([0, 0], [0.25, 0.2], [0.75, 0.82], [1, 1]) }, g);
    const found = lutChain(g, t.registry, made.ids);
    expect(found).toEqual({ ok: true, chain: made.ids });
    const { text } = await exportCube(t, g, made.ids);
    const d = await compare(t, g, made.ids, { node: s.node.id, port: 'image' }, text);
    console.log(`grade vs exported LUT: mean ${d.mean.toFixed(3)} / 255, max ${d.max}`);
    expect(d.mean).toBeLessThan(1);
  });

  it('counts a wired number and skips a bypassed node', async () => {
    const t = await harness();
    const { g, ids, source } = line(t, [['exposure'], ['invert'], ['levels', { gamma: 1.4 }]]);
    t.registry.register({ id: 'test-one', title: 'One', category: 'input', description: 'one', inputs: {}, outputs: { out: { type: 'number' } }, params: {}, render: () => ({ out: 1 }) });
    const num = addNode(g, t.registry, 'test-one', { x: 0, y: 0 });
    let g2 = connect(num.graph, t.registry, { node: num.node.id, port: 'out' }, { node: ids[0], port: 'stops' });
    g2 = { ...g2, nodes: g2.nodes.map((n) => (n.id === ids[1] ? { ...n, bypass: true } : n)) };
    const found = lutChain(g2, t.registry, [...ids, num.node.id]);
    expect(found).toEqual({ ok: true, chain: ids });
    const { text, cube } = await exportCube(t, g2, ids);
    // +1 stop brightens mid grey, and the bypassed Invert does not flip it
    const mid = 16 + 16 * 33 + 16 * 33 * 33;
    expect(cube.rgb[mid * 3]).toBeGreaterThan(0.65);
    expect((await compare(t, g2, ids, { node: source, port: 'out' }, text)).mean).toBeLessThan(1);
  });

  it('refuses in plain words', async () => {
    const t = await harness();
    const why = (g: GraphDoc, ids: string[]) => {
      const r = lutChain(g, t.registry, ids);
      return r.ok ? 'ok' : r.reason;
    };
    const blur = line(t, [['exposure'], ['blur']]);
    expect(why(blur.g, blur.ids)).toBe('Blur is not a plain color change, so it cannot go into a LUT.');
    const auto = line(t, [['white-balance', { mode: 'auto' }]]);
    expect(why(auto.g, auto.ids)).toBe('White Balance is on Automatic, which measures the picture. It cannot go into a LUT.');
    const two = line(t, [['exposure'], ['levels']]);
    const cut = { ...two.g, edges: two.g.edges.filter((e) => e.to.node !== two.ids[1]) };
    expect(why(cut, two.ids)).toBe('The line is broken: Exposure and Levels each start on their own. Wire them one after another.');
    const fork = addNode(two.g, t.registry, 'curves', { x: 0, y: 0 });
    const forked = connect(fork.graph, t.registry, { node: two.ids[0], port: 'image' }, { node: fork.node.id, port: 'image' });
    expect(why(forked, [...two.ids, fork.node.id])).toBe('There is more than one end (Levels and Curves). A LUT needs one straight line.');
    const mask = addNode(two.g, t.registry, t.source(t.maskFn(8, 8, () => 1)), { x: 0, y: 0 });
    const masked = connect(mask.graph, t.registry, { node: mask.node.id, port: 'out' }, { node: two.ids[1], port: 'mask' });
    expect(why(masked, two.ids)).toBe('Levels has a mask wired in. A LUT cannot hold a mask.');
    const tint = line(t, [['tint']]);
    const pic = addNode(tint.g, t.registry, t.source(picture(t)), { x: 0, y: 0 });
    expect(why(connect(pic.graph, t.registry, { node: pic.node.id, port: 'out' }, { node: tint.ids[0], port: 'color' }), tint.ids)).toBe('Tint has a picture wired into Color. A LUT cannot hold that.');
    expect(why(tint.g, [])).toBe('There are no color nodes here.');
  });
});
