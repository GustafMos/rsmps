import { describe, expect, it } from 'vitest';
import { Registry } from '../engine/define';
import { addNode, connect, createGraph } from '../engine/graph';
import { defOf, exposeParam, groupData, makeGroup } from '../engine/group';
import { makeNode, settingChoices, settingKey } from '../engine/make-node';
import { registerBuiltins } from '../engine/nodes';
import type { NodeInstance } from '../engine/types';
import { NodePresetStore, parseNodePresetFile, type NodePreset, type NodePresetStorage } from './node-presets';
import { madeNodeTemplates } from './templates-made';

/** Saved nodes made with "Make it a node": save to My nodes, the file round trip with icon / color / guide / Main-Advanced, old files, hostile files. */
const registry = new Registry();
registerBuiltins(registry);

function memoryStorage(): NodePresetStorage & { map: Map<string, NodePreset> } {
  const map = new Map<string, NodePreset>();
  return { map, all: async () => [...map.values()], put: async (p) => void map.set(p.id, structuredClone(p)), delete: async (id) => void map.delete(id) };
}

function madeNode(): NodeInstance {
  let g = createGraph('p');
  const a = addNode(g, registry, 'noise');
  const b = addNode(a.graph, registry, 'shift', { x: 300, y: 0 }, { shiftX: 30 });
  const c = addNode(b.graph, registry, 'blur', { x: 600, y: 0 }, { radius: 5 });
  g = connect(c.graph, registry, { node: a.node.id, port: 'image' }, { node: b.node.id, port: 'image' });
  g = connect(g, registry, { node: b.node.id, port: 'image' }, { node: c.node.id, port: 'image' });
  const sel = [b.node.id, c.node.id];
  const settings = settingChoices(g, registry, sel).filter((x) => x.ticked).map((x) => ({ node: x.node, param: x.param, label: x.label, advanced: x.param === 'radius' }));
  return makeNode(g, registry, sel, { title: 'Soft slide', category: 'filter', icon: 'brush', does: 'Slides and softens.', steps: ['Wire a picture in.', 'Change Move right.'], settings }).group;
}

describe('made nodes in My nodes and files', () => {
  it('Make node saves to My nodes with icon, color, guide and the Main / Advanced split, and survives a file round trip', async () => {
    const store = new NodePresetStore(registry, memoryStorage());
    const preset = await store.save(madeNode(), { name: 'Soft slide', category: 'filter', description: 'Slides and softens.' });
    expect(store.list().map((p) => p.name)).toEqual(['Soft slide']);
    const text = store.toFile(preset);
    const file = store.parse(text);
    const d = groupData({ params: file.group.params });
    expect(d).toMatchObject({ icon: 'brush', color: 'filter', title: 'Soft slide' });
    expect(d.guide).toEqual({ does: 'Slides and softens.', steps: ['Wire a picture in.', 'Change Move right.'] });
    expect(d.exposed.map((x) => !!x.advanced).sort()).toEqual([false, true]);
    // an added copy shows the guide and keeps radius behind Advanced
    const inst = store.instantiate(file);
    const def = defOf(registry, inst)!;
    expect(def.guide!.does).toBe('Slides and softens.');
    const imported = await store.importFile(text);
    expect(groupData(imported.group).guide!.steps.length).toBe(2);
  });

  it('files from before this version (no icon, color, guide, advanced) still import and keep their look', async () => {
    let g = createGraph('p');
    const a = addNode(g, registry, 'noise');
    const b = addNode(a.graph, registry, 'color-adjust', { x: 300, y: 0 });
    g = connect(b.graph, registry, { node: a.node.id, port: 'image' }, { node: b.node.id, port: 'image' });
    const made = makeGroup(g, registry, [b.node.id], { title: 'Old' });
    const exposed = exposeParam(made.graph, made.group.id, b.node.id, 'hue', registry, 'Hue');
    const node = exposed.nodes.find((n) => n.id === made.group.id)!;
    const file = JSON.stringify({ schema: 'rsmps/node', version: 1, name: 'Old', category: 'color', keywords: [], description: 'Old one', group: { type: 'group', params: node.params } });
    const store = new NodePresetStore(registry, memoryStorage());
    const p = await store.importFile(file);
    const d = groupData(p.group);
    expect(d.guide).toBeUndefined();
    expect(d.icon).toBeUndefined();
    expect(d.exposed[0].advanced).toBeUndefined();
    expect(Object.keys(defOf(registry, store.instantiate(p))!.params)).toContain(d.exposed[0].id);
  });

  it('hostile files: huge words are cut, a bad icon and color are dropped, many steps are cut, unknown node types are still refused', () => {
    const store = new NodePresetStore(registry, memoryStorage());
    const good = JSON.parse(store.toFile(madeNode(), { name: 'S' }));
    const evil = structuredClone(good);
    Object.assign(evil.group.params, {
      title: 'T'.repeat(20000), description: 'D'.repeat(20000), icon: '../../etc/passwd', color: '__proto__',
      guide: { does: 'x'.repeat(20000), steps: Array.from({ length: 500 }, () => 'y'.repeat(1000)) },
    });
    evil.group.params.exposed[0].label = 'L'.repeat(20000);
    evil.name = 'N'.repeat(20000);
    const parsed = parseNodePresetFile(JSON.stringify(evil), registry);
    const d = groupData({ params: parsed.group.params });
    expect(parsed.name.length).toBeLessThanOrEqual(60);
    expect(d.icon).toBeUndefined();
    expect(d.color).toBeUndefined();
    expect(d.title!.length).toBeLessThanOrEqual(60);
    expect(d.description!.length).toBeLessThanOrEqual(600);
    expect(d.guide!.steps.length).toBe(4);
    expect(d.guide!.does.length).toBeLessThanOrEqual(200);
    expect(d.exposed[0].label.length).toBeLessThanOrEqual(32);
    const huge = structuredClone(good);
    huge.name = 'N'.repeat(3 * 1024 * 1024);
    expect(() => parseNodePresetFile(JSON.stringify(huge), registry)).toThrow(/too large/);
    const unknown = structuredClone(good);
    unknown.group.params.nodes[0].type = 'someone/missing-plugin';
    expect(() => parseNodePresetFile(JSON.stringify(unknown), registry)).toThrow(/unknown node type/);
  });

  it('the four built-in made nodes export as ordinary node files', () => {
    const store = new NodePresetStore(registry, memoryStorage());
    for (const t of madeNodeTemplates()) {
      const fx = t.graph.nodes.find((n) => n.id === 'fx')!;
      const parsed = store.parse(store.toFile(fx, { name: t.title }));
      expect(groupData({ params: parsed.group.params }).guide!.steps.length).toBeGreaterThan(1);
    }
    void settingKey;
  });
});
