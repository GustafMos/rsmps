import { describe, expect, it } from 'vitest';
import { addNode, connect, createGraph, setParam } from './graph';
import { cleanGroupParams, defOf, flattenGraph, groupData, GROUP_ICONS, GROUP_TYPE, snapshotParamDef } from './group';
import { isAdvancedParam } from './lib/advanced';
import { makeNode, makeNodeProblem, settingChoices, settingKey, settingNames, suggestCategory } from './make-node';
import { harness } from './testing';
import type { GraphDoc } from './types';

/** "Make it a node": the pre-tick rule, the names, the Main / Advanced split, and that the picture does not change. */

type T = Awaited<ReturnType<typeof harness>>;

function build(t: T, shiftParams: Record<string, unknown> = {}) {
  let g: GraphDoc = createGraph('p');
  g = { ...g, project: { ...g.project, width: 192, height: 192, fps: 10, duration: 2, loop: true } };
  const ids: Record<string, string> = {};
  const add = (name: string, type: string, params: Record<string, unknown> = {}) => {
    const r = addNode(g, t.registry, type, { x: Object.keys(ids).length * 200, y: 0 }, params);
    g = r.graph;
    ids[name] = r.node.id;
  };
  add('src', 'gradient', { kind: 'radial' });
  add('rows', 'bands', { count: 12 });
  add('a', 'shift', { shiftX: 90, ...shiftParams });
  add('b', 'shift', { shiftX: -50, onlyR: false });
  add('out', 'image-out');
  g = connect(g, t.registry, { node: ids.src, port: 'image' }, { node: ids.a, port: 'image' });
  g = connect(g, t.registry, { node: ids.rows, port: 'image' }, { node: ids.a, port: 'map' });
  g = connect(g, t.registry, { node: ids.a, port: 'image' }, { node: ids.b, port: 'image' });
  g = connect(g, t.registry, { node: ids.b, port: 'image' }, { node: ids.out, port: 'image' });
  return { g, ids };
}

describe('make it a node: settings list', () => {
  it('pre-ticks what the user changed and leaves the rest', async () => {
    const t = await harness();
    const { g, ids } = build(t);
    const c = settingChoices(g, t.registry, [ids.rows, ids.a, ids.b]);
    const pick = (node: string, param: string) => c.find((x) => x.node === node && x.param === param)!;
    expect(pick(ids.a, 'shiftX')).toMatchObject({ changed: true, ticked: true });
    expect(pick(ids.a, 'shiftY')).toMatchObject({ changed: false, ticked: false });
    // the Only affect switches set up the part itself: changed, but not ticked
    expect(pick(ids.b, 'onlyR')).toMatchObject({ changed: true, ticked: false });
    expect(pick(ids.rows, 'count')).toMatchObject({ changed: true, ticked: true });
    expect(pick(ids.rows, 'seed')).toMatchObject({ changed: false, ticked: false });
  });

  it('a setting set back to its default is not changed (also for arrays and colors, compared by content)', async () => {
    const t = await harness();
    let { g, ids } = build(t);
    const pdef = t.registry.get('pattern')!.params as Record<string, { default: unknown }>;
    const p = addNode(g, t.registry, 'pattern', { x: 0, y: 300 });
    g = setParam(p.graph, p.node.id, 'colorA', structuredClone(pdef.colorA.default));
    const c = settingChoices(g, t.registry, [p.node.id, ids.a]);
    expect(c.find((x) => x.node === p.node.id && x.param === 'colorA')!.changed).toBe(false);
    g = setParam(g, p.node.id, 'colorA', [0.1, 0.2, 0.3, 1]);
    expect(settingChoices(g, t.registry, [p.node.id, ids.a]).find((x) => x.node === p.node.id && x.param === 'colorA')!.changed).toBe(true);
  });

  it('a wired setting is listed as wired and is not ticked (the wire wins over a value on the node)', async () => {
    const t = await harness();
    let { g, ids } = build(t);
    const add = addNode(g, t.registry, 'random-bursts', { x: 0, y: 200 });
    g = connect(add.graph, t.registry, { node: add.node.id, port: 'value' }, { node: ids.a, port: 'shiftX' });
    const c = settingChoices(g, t.registry, [ids.a, ids.b, add.node.id]);
    expect(c.find((x) => x.node === ids.a && x.param === 'shiftX')).toMatchObject({ wired: true, ticked: false });
    expect(c.find((x) => x.node === add.node.id && x.param === 'rate')!.wired).toBe(false);
  });

  it('names: the setting label, then "<node> <setting>" on a clash, then a number', () => {
    const items = [
      { key: 'a', label: 'Move right', nodeLabel: 'Red moves' },
      { key: 'b', label: 'Move right', nodeLabel: 'Blue moves' },
      { key: 'c', label: 'Rows', nodeLabel: 'Bands' },
      { key: 'd', label: 'Rows', nodeLabel: 'Bands' },
      { key: 'e', label: 'Edge shows', nodeLabel: 'Shift' },
    ];
    const n = settingNames(items);
    expect(n.get('a')).toBe('Red moves Move right'.slice(0, 32));
    expect(n.get('b')).toBe('Blue moves Move right'.slice(0, 32));
    expect(n.get('c')).toBe('Bands Rows');
    expect(n.get('d')).toBe('Bands Rows 2');
    expect(n.get('e')).toBe('Edge shows');
    for (const v of n.values()) expect(v.length).toBeLessThanOrEqual(32);
  });

  it('suggests the category of the node that gives the result', async () => {
    const t = await harness();
    const { g, ids } = build(t);
    expect(suggestCategory(g, t.registry, [ids.rows, ids.a, ids.b])).toBe('transform');
    expect(makeNodeProblem(g, t.registry, [ids.a])).toMatch(/two or more/);
  });
});

describe('make it a node: the node', () => {
  it('replaces the selection in place, keeps the picture identical, and carries icon, color, guide, ports', async () => {
    const t = await harness();
    const { g, ids } = build(t);
    const sel = [ids.rows, ids.a, ids.b];
    const choices = settingChoices(g, t.registry, sel).filter((c) => c.ticked);
    const names = settingNames(choices.map((c) => ({ key: settingKey(c), label: c.label, nodeLabel: c.nodeLabel })));
    const r = makeNode(g, t.registry, sel, {
      title: ' Tape split ',
      category: 'transform',
      icon: 'swap',
      does: 'Splits and tears.',
      steps: ['One', 'Two', 'Three', 'Four', 'Five'],
      settings: choices.map((c) => ({ node: c.node, param: c.param, label: names.get(settingKey(c))!, advanced: c.param === 'count' })),
      inputNames: { in1: 'Your picture' },
    });
    expect(r.graph.nodes.map((n) => n.id).sort()).toEqual([ids.src, ids.out, r.group.id].sort());
    const d = groupData(r.group);
    expect(d).toMatchObject({ title: 'Tape split', color: 'transform', icon: 'swap', description: 'Splits and tears.' });
    expect(d.guide!.steps).toEqual(['One', 'Two', 'Three', 'Four']);
    expect(d.inputs.map((p) => p.name)).toEqual(['Your picture']);
    expect(d.exposed.map((x) => x.label)).toContain('Count');
    // the Main / Advanced split reaches the node's own definition
    const def = defOf(t.registry, r.group)!;
    const adv = d.exposed.find((x) => x.param === 'count')!;
    expect(adv.advanced).toBe(true);
    expect(isAdvancedParam(def.params[adv.id] as never)).toBe(true);
    const main = d.exposed.find((x) => x.param === 'shiftX')!;
    expect(isAdvancedParam(def.params[main.id] as never)).toBe(false);
    expect(def.guide!.does).toBe('Splits and tears.');
    expect(def.guide!.steps.length).toBe(4);
    // same picture
    const before = await t.evalGraph(g, ids.out);
    const after = await t.evalGraph(r.graph, ids.out);
    expect(before).toBeTruthy();
    expect(await t.diff(before as never, after as never)).toBe(0);
    // changing a setting on the node changes the picture the way changing it inside would
    const x = d.exposed.find((q) => q.param === 'shiftX' && q.node === ids.a)!;
    const moved = { ...r.graph, nodes: r.graph.nodes.map((n) => (n.id === r.group.id ? { ...n, params: { ...n.params, [x.id]: 0 } } : n)) };
    const changed = await t.evalGraph(moved, ids.out);
    expect(await t.diff(before as never, changed as never)).toBeGreaterThan(0);
    // flattening still names the inner nodes by path
    expect(flattenGraph(r.graph).graph.nodes.some((n) => n.id === `${r.group.id}/${ids.a}`)).toBe(true);
  });

  it('refuses a selection that cannot be grouped, with the plain reason', async () => {
    const t = await harness();
    const { g, ids } = build(t);
    expect(() => makeNode(g, t.registry, [ids.a, ids.out], { title: 'x', settings: [] })).toThrow();
  });
});

describe('made node words are cut and checked', () => {
  it('a bad icon or color is dropped, long text is cut, steps are capped, flags are booleans', () => {
    const p = cleanGroupParams({
      kind: 'group', title: 'T'.repeat(500), description: 'D'.repeat(5000), icon: '<script>', color: 'nope',
      guide: { does: 'x'.repeat(900), steps: Array.from({ length: 30 }, () => 'y'.repeat(900)) },
      exposed: [{ id: 'x1', label: 'L'.repeat(400), node: 'a', param: 'b', def: {}, advanced: 'yes' }],
      inputs: [{ id: 'in1', name: 'N'.repeat(300), type: 'image' }], nodes: [], edges: [], outputs: [],
    });
    expect(p.icon).toBeUndefined();
    expect(p.color).toBeUndefined();
    expect((p.title as string).length).toBe(60);
    expect((p.description as string).length).toBe(600);
    const guide = p.guide as { does: string; steps: string[] };
    expect(guide.does.length).toBe(200);
    expect(guide.steps.length).toBe(4);
    expect(guide.steps[0].length).toBe(160);
    const x = (p.exposed as { label: string; advanced?: boolean }[])[0];
    expect(x.label.length).toBe(32);
    expect(x.advanced).toBeUndefined();
    expect((p.inputs as { name: string }[])[0].name.length).toBe(32);
    expect(groupData({ params: { icon: 'nonsense', guide: 5 } }).icon).toBeUndefined();
    expect(groupData({ params: { icon: 'swap' } }).icon).toBe('swap');
  });

  it('every icon a made node can use is in the app icon set', async () => {
    const { Icon } = await import('../ui/components/Icon');
    expect(Icon).toBeTruthy();
    const src = (await import('node:fs')).readFileSync(new URL('../ui/components/Icon.tsx', import.meta.url), 'utf8');
    for (const i of GROUP_ICONS) expect(src.includes(`  ${i}: '`), i).toBe(true);
  });

  it('an old group with none of the new fields still reads and has no guide', async () => {
    const t = await harness();
    const { g, ids } = build(t);
    const made = (await import('./group')).makeGroup(g, t.registry, [ids.a, ids.b]);
    const d = groupData(made.group);
    expect(d.guide).toBeUndefined();
    expect(d.icon).toBeUndefined();
    expect(defOf(t.registry, made.group)!.guide).toBeUndefined();
    expect(made.group.type).toBe(GROUP_TYPE);
    void snapshotParamDef;
  });
});
