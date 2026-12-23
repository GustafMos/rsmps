/** Every preset loads: its nodes and settings exist, values are in range, the graph validates and its output fits its kind. */
import { expect, it } from 'vitest';
import { createRegistry } from '../../cli/nodes';
import { connectError, createGraph } from '../graph';
import { defOf, groupData, validateGroupNode } from '../group';
import { harness } from '../testing';
import type { ImageValue, MaterialValue, ParamDef } from '../types';
import { lookParams } from '../../mcp/looks';
import { presetLook } from '../../mcp/scene-preset';
import { makeScene } from '../../mcp/scene-tool';
import { buildGraph, listPresetsText } from '../../mcp/tools';
import { visibleParams } from '../../ui/lib/layout';
import { findPreset, listPresets, PRESET_KINDS, presetGroup, searchPresets, splitRef } from '.';

const registry = createRegistry();
const ctx = { registry, appUrl: 'https://example.test/' };

it('has unique ids and ids that never change', () => {
  const keys = listPresets().map((p) => `${p.kind}:${p.id}`);
  expect(new Set(keys).size).toBe(keys.length);
  for (const p of listPresets()) expect(p.id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
  expect(listPresets('material').map((p) => p.id)).toEqual(expect.arrayContaining(['oak', 'brick', 'grip-tape', 'wet-asphalt', 'clear-glass', 'car-paint']));
});

it.each(listPresets().map((p) => [p.id, p] as const))('%s', (_id, p) => {
  const kind = PRESET_KINDS[p.kind];
  expect(kind).toBeDefined();
  expect(p.title.length).toBeLessThanOrEqual(18);
  expect(p.title).not.toMatch(/[()]/);
  expect(p.title + p.description + p.keywords.join(' ')).not.toMatch(/blender|substance|houdini|unreal|unity|photoshop/i);
  const ids = p.nodes.map((n) => n.id);
  expect(new Set(ids).size).toBe(ids.length);
  for (const n of p.nodes) {
    const def = registry.get(n.type)!;
    expect(def, `${n.id}: ${n.type}`).toBeDefined();
    expect(def.hidden ?? false).toBe(false);
    for (const [key, v] of Object.entries(n.params ?? {})) {
      const d = (def.params as Record<string, ParamDef>)[key];
      expect(d, `${n.type}.${key}`).toBeDefined();
      expect((d as { remote?: boolean }).remote ?? false).toBe(false);
      if (d.type === 'number') expect(v as number >= (d.min ?? -Infinity) && (v as number) <= (d.max ?? Infinity), `${n.id}.${key} = ${v}`).toBe(true);
      if (d.type === 'enum') expect(d.options.map((o) => o.value), `${n.id}.${key}`).toContain(v);
      if (d.type === 'color') expect((v as number[]).every((c) => c >= 0 && c <= 1), `${n.id}.${key}`).toBe(true);
    }
  }
  // wires, one at a time, through the same check the editor uses
  const g = presetGroup(p, registry);
  const data = groupData(g);
  const graph = { ...createGraph('t'), nodes: data.nodes, edges: [] as typeof data.edges };
  for (const w of p.wires) {
    const [from, to] = w.split('->').map((s) => splitRef(s.trim())).map(([node, port]) => ({ node, port }));
    expect(connectError(graph, registry, from, to), w).toBeNull();
    graph.edges.push({ id: w, from, to });
  }
  expect(validateGroupNode(g, registry)).toEqual([]);
  const [outNode, outPort] = splitRef(p.output);
  expect(defOf(registry, data.nodes.find((n) => n.id === outNode))!.outputs[outPort].type).toBe(kind.output);
  // the settings on the node: 3 to 6 up front (Size among them), the rest behind Advanced
  expect(data.exposed.length).toBe(p.show.length);
  const main = data.exposed.filter((x) => !x.advanced);
  expect(main.length).toBeGreaterThanOrEqual(3);
  expect(main.length).toBeLessThanOrEqual(6);
  expect(data.exposed.map((x) => x.label)).toContain('Size');
  expect(new Set(data.exposed.map((x) => x.label.toLowerCase())).size).toBe(data.exposed.length);
  for (const x of data.exposed) {
    expect(x.label.length, x.label).toBeLessThanOrEqual(18);
    const d = x.def as { min?: number; max?: number };
    const v = g.params[x.id];
    if (typeof v === 'number') expect(v >= (d.min ?? -Infinity) && v <= (d.max ?? Infinity), `${x.label} = ${v} in ${d.min}..${d.max}`).toBe(true);
  }
  // every node takes part
  for (const n of p.nodes) expect(p.wires.some((w) => w.includes(`${n.id}.`)) || n.id === outNode, `${n.id} is wired`).toBe(true);
});

it('relief follows Size: every material with a height or normal picture takes size over the usual size', () => {
  for (const p of listPresets('material')) {
    const relieved = p.nodes.filter((n) => n.type === 'material' && p.wires.some((w) => w.endsWith(`-> ${n.id}.heightMap`) || w.endsWith(`-> ${n.id}.normalMap`)));
    for (const m of relieved) expect(p.wires, p.id).toContain(`relief.value -> ${m.id}.reliefScale`);
    if (!relieved.length) continue;
    // 1 at the usual Size
    expect(p.nodes.find((n) => n.id === 'relief')!.params, p.id).toEqual({ op: 'divide', b: p.nodes.find((n) => n.id === 'size')!.params!.value });
    expect(p.wires, p.id).toContain('size.value -> relief.a');
  }
  expect(findPreset('material', 'brick')!.wires).toEqual(expect.arrayContaining(['relief.value -> brick.reliefScale', 'relief.value -> mortar.reliefScale']));
});

it('finds presets by plain words', () => {
  expect(searchPresets('sandpaper')[0].id).toBe('grip-tape');
  expect(searchPresets('oak')[0].id).toBe('oak');
  expect(searchPresets('jeans')[0].id).toBe('denim');
  expect(findPreset('material', 'nothing')).toBeUndefined();
});

it('works as a node of a graph spec, by setting names, and comes back as written', () => {
  const nodes = [
    { id: 'm', type: 'preset:oak', params: { Size: 2, color: '#884422' } },
    { id: 'o', type: 'object-3d' },
    { id: 'out', type: 'image-out' },
  ];
  const r = buildGraph(ctx, { nodes, wires: ['m.material -> o.material', 'o.image -> out.image'] });
  expect(r.ok ? [] : r.errors).toEqual([]);
  if (!r.ok) return;
  expect(r.spec.nodes[0]).toMatchObject({ type: 'preset:oak', params: { Size: 2 } });
  expect(r.spec.wires).toContain('m.material -> o.material');
  const again = buildGraph(ctx, { nodes: r.spec.nodes, wires: r.spec.wires });
  expect(again.ok).toBe(true);
  const bad = buildGraph(ctx, { nodes: [{ ...nodes[0], params: { Nope: 1 } }, ...nodes.slice(1)], wires: ['m.material -> o.material', 'o.image -> out.image'] });
  expect(bad.ok).toBe(false);
  expect(listPresetsText(ctx, { search: 'oak' })).toMatch(/- oak \(material\)/);
});

it('is a look in make_scene by name, and the old words keep their settings', async () => {
  expect(lookParams('grip tape')).toMatchObject({ preset: 'grip-tape' });
  expect(lookParams({ base: 'oak', color: '#aa7744' })).toMatchObject({ preset: 'oak', params: { color: '#aa7744' } });
  // the words become the preset's own settings
  expect(presetLook('oak', { color: '#aa7744' })).toMatchObject({ params: { Color: '#aa7744' }, warnings: [] });
  expect(lookParams('gold')).toMatchObject({ params: { model: 'metal' } });
  const r = await makeScene(ctx, { parts: { block: { recipe: 'box 1 1 1', look: 'oak' } }, picture: 'none' });
  expect(r.ok ? [] : r.errors).toEqual([]);
});

it('every setting a preset offers can be seen on the placed node, also one that needs a wire on the node inside', () => {
  for (const p of listPresets()) {
    const g = presetGroup(p, registry);
    const seen = new Set(visibleParams(defOf(registry, g)!, g.params).map(([, d]) => d.label));
    expect([...p.show.map((s) => s.label)].filter((l) => l && !seen.has(l)), p.id).toEqual([]);
  }
});

// Old plaster: the amounts mean what they say. The inner pictures are read, not the lit wall.
it('old plaster: no brick shows at Fallen off 0, almost no plaster is left at 1, and 0 means no cracks or lip', async () => {
  const h = await harness();
  const data = groupData(presetGroup(findPreset('material', 'old-plaster')!, registry));
  /** The share of an inner picture that is white, with inner settings changed. */
  const share = async (node: string, set: Record<string, number>): Promise<{ on: number; max: number }> => {
    const nodes = data.nodes.map((n) => ({ ...n, params: { ...n.params, ...(n.id in set ? { [n.id === 'cracked' ? 'amount' : 'value']: set[n.id] } : {}) } }));
    const graph = { ...createGraph('t'), nodes, edges: data.edges.filter((e) => nodes.some((n) => n.id === e.to.node) && nodes.some((n) => n.id === e.from.node)) };
    const r = await h.engine.evaluate({ graph, node, port: 'image' });
    expect([...r.errors.values()]).toEqual([]);
    const px = (await h.pixels(r.value as ImageValue)).data;
    let on = 0;
    let max = 0;
    for (let i = 0; i < px.length; i += 4) {
      on += px[i] / 255;
      max = Math.max(max, px[i]);
    }
    return { on: on / (px.length / 4), max };
  };
  expect((await share('hole', { fallen: 0 })).max).toBe(0);
  expect((await share('bare', { fallen: 0 })).max).toBe(0);
  expect((await share('bare', { fallen: 1 })).on).toBeGreaterThan(0.97);
  const usual = (await share('hole', {})).on;
  expect(usual).toBeGreaterThan(0.1);
  expect(usual).toBeLessThan(0.45);
  expect((await share('cracked', { cracked: 0 })).max).toBe(0);
  expect((await share('raise', { raised: 0 })).max).toBe(0);
  expect((await share('lipmask', { raised: 0 })).max).toBe(0);
}, 300_000);

it('old plaster: Damp 0 and Rain streaks 0 change nothing', async () => {
  const h = await harness();
  // room for every picture: what a full cache drops depends on how long each took, and a dropped material comes back as a new object
  h.engine.cacheBudget = 4 * 1024 ** 3;
  const data = groupData(presetGroup(findPreset('material', 'old-plaster')!, registry));
  const material = async (node: string, set: Record<string, number>): Promise<MaterialValue> => {
    const nodes = data.nodes.map((n) => (n.id in set ? { ...n, params: { ...n.params, value: set[n.id] } } : n));
    const graph = { ...createGraph('t'), nodes, edges: data.edges.filter((e) => nodes.some((n) => n.id === e.to.node) && nodes.some((n) => n.id === e.from.node)) };
    const r = await h.engine.evaluate({ graph, node, port: 'material' });
    expect([...r.errors.values()]).toEqual([]);
    return r.value as MaterialValue;
  };
  const off = { damp: 0, rain: 0 };
  // the very material of the wall before any water: no layer, so the same shaders on the same mesh
  expect(await material('streaked', off)).toBe(await material('m', off));
  expect((await material('streaked', {})).layers?.length).toBe(4);
  expect((await material('streaked', { damp: 0 })).layers?.length).toBe(1);
  expect((await material('streaked', { rain: 0 })).layers?.length).toBe(3);
}, 300_000);
