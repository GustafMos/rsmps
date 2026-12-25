import { describe, expect, it } from 'vitest';
import { buildSite } from '../../io/site/model';
import * as web from '../../io/templates-web';
import { Registry } from '../define';
import { defaultParams } from '../engine';
import { addNode, connect, createGraph } from '../graph';
import { registerBuiltins } from '../nodes';
import type { GraphDoc } from '../types';
import { PAGE_TYPE } from './page-blocks';
import { inlineProjects } from './project-list-inline';
import { canMakeProjectList, makeProjectList } from './projects-setup';

const registry = new Registry();
registerBuiltins(registry);

/** Same settings on every node (the Page: same site), same wires. */
function same(after: GraphDoc, before: GraphDoc, label: string): void {
  const flat = inlineProjects(after, registry);
  expect(flat.nodes.map((n) => n.id).sort(), label).toEqual(before.nodes.map((n) => n.id).sort());
  for (const was of before.nodes) {
    const now = flat.nodes.find((n) => n.id === was.id)!;
    const full = (p: Record<string, unknown>): Record<string, unknown> => ({ ...defaultParams(registry.get(was.type)!), ...p });
    if (was.type === PAGE_TYPE) {
      expect(buildSite(flat, was.id), `${label} ${was.id}`).toEqual(buildSite(before, was.id));
      const { blocks: _a, ...a } = full(now.params);
      const { blocks: _b, ...b } = full(was.params);
      expect(a, `${label} ${was.id}`).toEqual(b);
    } else expect(full(now.params), `${label} ${was.id}`).toEqual(full(was.params));
  }
  const wires = (g: GraphDoc) => g.edges.map((e) => `${e.from.node}.${e.from.port}>${e.to.node}.${e.to.port}`).sort();
  expect(wires(flat), label).toEqual(wires(before));
}

describe('Make a project list', () => {
  it('leaves every website template as it was', () => {
    let done = 0;
    for (const [name, make] of Object.entries(web)) {
      if (!name.endsWith('Graph')) continue;
      // the template as it would be with its projects typed on each node: what inlining gives
      const before = inlineProjects((make as () => GraphDoc)(), registry);
      for (const page of before.nodes.filter((n) => n.type === PAGE_TYPE && canMakeProjectList(before, n, registry))) {
        const r = makeProjectList(before, registry, page.id);
        same(r.graph, before, name);
        expect(canMakeProjectList(r.graph, r.graph.nodes.find((n) => n.id === page.id), registry)).toBe(false);
        done++;
      }
    }
    // portfolio, river, rooms-free worlds: every template with written projects
    expect(done).toBeGreaterThanOrEqual(6);
  });

  it('takes the pictures of the world and wires the list into page, world and Page Input', () => {
    let g = createGraph('t');
    const add = (type: string, params: Record<string, unknown> = {}) => {
      const r = addNode(g, registry, type, { x: 100, y: 0 }, params);
      g = r.graph;
      return r.node.id;
    };
    const items = [{ title: 'One' }, { title: 'Two' }];
    const world = add('disc-gallery', { pictures: ['a', 'b'], stills: ['c', 'd'], stillCounts: '2 0', focus: '0.1 0.1, -, 0.2 0.2' });
    const page = add('page', { blocks: [{ id: 's', type: 'sections', items }] });
    const input = add('page-input', { sections: 2 });
    for (const [a, ap, b, bp] of [[world, 'image', page, 'media1'], [input, 'visitor', world, 'visitor']]) g = connect(g, registry, { node: a, port: ap }, { node: b, port: bp });
    const r = makeProjectList(g, registry, page);
    const list = r.graph.nodes.find((n) => n.id === r.nodeId)!;
    expect(list.x).toBeLessThan(100);
    expect(list.params).toMatchObject({ pictures: ['a', 'c', 'd', 'b'], subjects: '0.1 0.1, 0.2 0.2, -, -' });
    expect(r.graph.edges.filter((e) => e.from.node === r.nodeId).map((e) => e.to.node).sort()).toEqual([page, world, input].sort());
    const flat = inlineProjects(r.graph, registry);
    expect(flat.nodes.find((n) => n.id === world)!.params).toMatchObject({ pictures: ['a', 'b'], stills: ['c', 'd'], stillCounts: '2 0' });
  });

  it('takes the stills of the page when the picture has no list, and their switcher goes', () => {
    let g = createGraph('t');
    const add = (type: string, params: Record<string, unknown> = {}) => {
      const r = addNode(g, registry, type, { x: 100, y: 0 }, params);
      g = r.graph;
      return r.node.id;
    };
    const world = add('noise');
    const long = add('media-pick', { assets: ['a', 'b', 'c'] });
    const page = add('page', { blocks: [{ id: 's', type: 'sections', items: [{ title: 'One' }, { title: 'Two' }] }], stillCounts: '2 1', tileStills: '2 1', pictureFocus: '0.1 0.2, 0.3 0.4' });
    const input = add('page-input', { sections: 7 });
    for (const [a, ap, b, bp] of [[world, 'image', page, 'media1'], [long, 'image', page, 'stills']]) g = connect(g, registry, { node: a, port: ap }, { node: b, port: bp });
    const r = makeProjectList(g, registry, page);
    expect(r.graph.nodes.find((n) => n.id === r.nodeId)!.params).toMatchObject({ pictures: ['a', 'b', 'c'], subjects: '-, 0.1 0.2, 0.3 0.4' });
    expect(r.graph.nodes.some((n) => n.id === long)).toBe(false);
    // seven sections are not two projects: that number stays
    expect(r.graph.edges.some((e) => e.to.node === input)).toBe(false);
    const flat = inlineProjects(r.graph, registry);
    expect(flat.nodes.find((n) => n.id === page)!.params).toMatchObject({ stillCounts: '2 1', pictureFocus: '0.1 0.2, 0.3 0.4' });
  });

  it('is offered only to a Page with projects', () => {
    const made = addNode(createGraph('t'), registry, 'page');
    expect(canMakeProjectList(made.graph, made.node, registry)).toBe(false);
    expect(() => makeProjectList(made.graph, registry, made.node.id)).toThrow();
  });
});
