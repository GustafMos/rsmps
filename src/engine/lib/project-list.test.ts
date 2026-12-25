import { describe, expect, it } from 'vitest';
import { Registry } from '../define';
import { addNode, connect, createGraph } from '../graph';
import { registerBuiltins } from '../nodes';
import { GROUP_IN, GROUP_TYPE } from '../group';
import { buildSite } from '../../io/site/model';
import { parseBlocks } from './page-blocks';
import {
  addPictures, addProject, duplicateProject, fallProjects, galleryProjects, movePicture, moveProject, netProjects, parseProjectList, pickProjects, pointProjects, readDrafts,
  removePicture, removeProject, roadProjects, sectionProjects, setSubject, tvProjects, writeDrafts,
} from './project-list';
import { inlineProjects, stillsNodeId } from './project-list-inline';

const registry = new Registry();
registerBuiltins(registry);

const item = (title: string, count = 0, extra: Record<string, unknown> = {}) => ({ title, line: `${title} line`, text: 't', links: [], video: '', still: 0, tags: 'Film, Edit', count, ...extra });
const ITEMS = [item('One', 2, { color: '#abc' }), item('Two | bar', 0), item('Three', 1)];
const PICS = ['a', 'b', 'c'];
const SUBJECTS = '0.1 0.2, -, 0.5 0.6';

describe('Project List: reading', () => {
  it('parses, caps and leaves unsafe things out', () => {
    const list = parseProjectList([...ITEMS, null, 5, item('Four', 9, { links: [{ label: 'x', link: 'javascript:alert(1)' }, { label: 'y', link: 'https://example.com' }], color: 'red', title: 'x'.repeat(500) })], [...PICS, 'd'], SUBJECTS);
    expect(list.map((p) => p.pictures)).toEqual([['a', 'b'], [], ['c'], ['d']]);
    expect(list[0].subjects).toEqual([[0.1, 0.2], null]);
    expect(list[0].tags).toEqual(['Film', 'Edit']);
    expect(list[3].links).toEqual([{ label: 'y', link: 'https://example.com' }]);
    expect(list[3].color).toBeUndefined();
    expect(list[3].title).toHaveLength(120);
  });

  it('gives five made-up projects while nothing is written', () => {
    const list = parseProjectList([], [], '');
    expect(list).toHaveLength(5);
    expect(list.every((p) => p.pictures.length === 0)).toBe(true);
    expect(parseProjectList('nope', 3, {})).toEqual(list);
  });
});

describe('Project List: what each node takes', () => {
  const items = parseProjectList(ITEMS, PICS, SUBJECTS);
  const bare = parseProjectList(ITEMS, [], '');

  it('world maps', () => {
    expect(roadProjects(items)).toEqual({ names: 'One|One line\nTwo bar|Two bar line\nThree|Three line', pictures: PICS, counts: '2 0 1' });
    expect(fallProjects(items)).toEqual({ names: 'One\nTwo bar\nThree', pictures: PICS, counts: '2 0 1' });
    expect(tvProjects(items)).toEqual({ names: 'One\nTwo bar\nThree', pictures: PICS, counts: '2 0 1', focus: '0.1 0.2, -, 0.5 0.6' });
    expect(galleryProjects(items)).toEqual({ pictures: ['a', 'a', 'c'], stills: ['b'], stillCounts: '1 0 0', focus: '0.1 0.2, 0.1 0.2, 0.5 0.6, -' });
    expect(netProjects(items)).toEqual({ projects: 'One | Film, Edit | #aabbcc\nTwo bar | Film, Edit\nThree | Film, Edit', pictures: PICS, perItem: '2 0 1', focus: '0.1 0.2, -, 0.5 0.6' });
    expect(pickProjects(items)).toEqual({ assets: ['a', 'a', 'c'] });
    expect(pointProjects(items)).toEqual({ points: '0.1 0.2, 0.1 0.2, 0.5 0.6' });
    expect(sectionProjects(items)).toEqual({ sections: 3 });
  });

  it('a list without any picture touches no picture setting', () => {
    expect(Object.keys(roadProjects(bare))).toEqual(['names']);
    expect(Object.keys(fallProjects(bare))).toEqual(['names']);
    expect(Object.keys(tvProjects(bare))).toEqual(['names']);
    expect(Object.keys(netProjects(bare))).toEqual(['projects']);
    expect([galleryProjects(bare), pickProjects(bare), pointProjects(bare)]).toEqual([{}, {}, {}]);
  });
});

describe('Project List: edits keep pictures, counts and subjects in step', () => {
  const list = readDrafts(ITEMS, PICS, SUBJECTS);

  it('round trips', () => {
    expect(readDrafts(...(Object.values(writeDrafts(list)) as [unknown, unknown, unknown]))).toEqual(list);
    expect(writeDrafts(list).items.map((x) => (x as { count: number }).count)).toEqual([2, 0, 1]);
  });

  it('keeps tags as typed', () => {
    const made = writeDrafts(list.map((d) => ({ ...d, tags: 'Film, ' })));
    expect(readDrafts(made.items, made.pictures, made.subjects)[0].tags).toBe('Film, ');
  });

  it('projects move, copy and go with their pictures', () => {
    expect(writeDrafts(moveProject(list, 2, -1))).toMatchObject({ pictures: ['a', 'b', 'c'], subjects: '0.1 0.2, -, 0.5 0.6' });
    expect(writeDrafts(moveProject(list, 0, 2))).toMatchObject({ pictures: ['c', 'a', 'b'], subjects: '0.5 0.6, 0.1 0.2, -' });
    expect(writeDrafts(duplicateProject(list, 2)).pictures).toEqual(['a', 'b', 'c', 'c']);
    expect(writeDrafts(removeProject(list, 0))).toMatchObject({ pictures: ['c'], subjects: '0.5 0.6' });
    expect(removeProject([list[0]], 0)).toHaveLength(1);
    expect(addProject(list)).toHaveLength(4);
  });

  it('pictures add, move and go with their subjects', () => {
    expect(writeDrafts(addPictures(list, 1, ['x']))).toMatchObject({ pictures: ['a', 'b', 'x', 'c'], subjects: '0.1 0.2, -, -, 0.5 0.6' });
    expect(writeDrafts(movePicture(list, 0, 0, 1))).toMatchObject({ pictures: ['b', 'a', 'c'], subjects: '-, 0.1 0.2, 0.5 0.6' });
    expect(writeDrafts(setSubject(list, 0, 1, [0.7, 0.8])).subjects).toBe('0.1 0.2, 0.7 0.8, 0.5 0.6');
    expect(writeDrafts(removePicture(list, 0, 0))).toMatchObject({ pictures: ['b', 'c'], subjects: '-, 0.5 0.6' });
  });
});

function site(pictures: string[], stills?: 'own') {
  let g = createGraph('t');
  const add = (type: string, params: Record<string, unknown> = {}) => {
    const r = addNode(g, registry, type, { x: 0, y: 0 }, params);
    g = r.graph;
    return r.node.id;
  };
  const wire = (from: string, fromPort: string, to: string, port: string) => (g = connect(g, registry, { node: from, port: fromPort }, { node: to, port }));
  const list = add('project-list', { items: ITEMS, pictures, subjects: pictures.length ? SUBJECTS : '' });
  const page = add('page', { layout: 'live', blocks: [{ id: 'b1', type: 'heading', text: 'x' }] });
  const input = add('page-input', { sections: 8 });
  wire(list, 'projects', page, 'list');
  wire(list, 'projects', input, 'list');
  let pick = '';
  if (stills) {
    pick = add('media-pick', { assets: ['z'] });
    wire(pick, 'image', page, 'stills');
  }
  return { g, list, page, input, pick };
}

describe('inlineProjects', () => {
  it('gives the same graph back without the wire, and is idempotent', () => {
    const plain = addNode(createGraph('t'), registry, 'project-list').graph;
    expect(inlineProjects(plain, registry)).toBe(plain);
    const once = inlineProjects(site(PICS).g, registry);
    expect(inlineProjects(once, registry)).toBe(once);
  });

  it('writes the list onto its nodes and removes it', () => {
    const { g, page, input } = site(PICS);
    const out = inlineProjects(g, registry);
    expect(out.nodes.some((n) => n.type === 'project-list')).toBe(false);
    expect(out.edges.some((e) => e.to.port === 'list')).toBe(false);
    expect(out.nodes.find((n) => n.id === input)!.params.sections).toBe(3);
    const params = out.nodes.find((n) => n.id === page)!.params;
    expect(params.stillCounts).toBe('2 0 1');
    expect(params.pictureFocus).toBe('0.1 0.2, -, 0.5 0.6');
    const sections = parseBlocks(params.blocks).find((b) => b.type === 'sections');
    expect(sections?.type === 'sections' && sections.items.map((s) => s.title)).toEqual(['One', 'Two | bar', 'Three']);
    expect(sections && 'items' in sections && 'tags' in sections.items[0]).toBe(false);
    const built = buildSite(out, page)!;
    expect(built.pages[0].stills).toEqual([{ node: stillsNodeId(page), port: 'image' }]);
    expect(out.nodes.find((n) => n.id === stillsNodeId(page))!.params.assets).toEqual(PICS);
  });

  it('keeps stills of its own, and adds none without pictures', () => {
    const own = site(PICS, 'own');
    const a = inlineProjects(own.g, registry);
    expect(buildSite(a, own.page)!.pages[0].stills).toEqual([{ node: own.pick, port: 'image' }]);
    expect(a.nodes.find((n) => n.id === own.page)!.params.stillCounts).toBe('');
    const none = site([]);
    const b = inlineProjects(none.g, registry);
    expect(b.nodes).toHaveLength(2);
    expect(buildSite(b, none.page)!.pages[0].stills).toEqual([]);
  });

  it("leaves a setting with a wire of its own, and drops a bypassed list's wire", () => {
    const made = site([]);
    const value = addNode(made.g, registry, 'value', { x: 0, y: 0 }, { value: 7 });
    const g = connect(value.graph, registry, { node: value.node.id, port: 'value' }, { node: made.input, port: 'sections' });
    expect(inlineProjects(g, registry).nodes.find((n) => n.id === made.input)!.params.sections).toBe(8);
    const off = { ...made.g, nodes: made.g.nodes.map((n) => (n.id === made.list ? { ...n, bypass: true } : n)) };
    const out = inlineProjects(off, registry);
    expect(out.edges).toEqual([]);
    expect(out.nodes.find((n) => n.id === made.input)!.params.sections).toBe(8);
  });

  it('reaches into a group, past an exposed value of the group', () => {
    const list = addNode(createGraph('t'), registry, 'project-list', { x: 0, y: 0 }, { items: ITEMS });
    const inner = addNode(createGraph('t'), registry, 'page-input').node;
    const group = {
      id: 'g', type: GROUP_TYPE, x: 0, y: 0,
      params: {
        kind: 'group', nodes: [inner], outputs: [],
        inputs: [{ id: 'p', name: 'Projects', type: 'projects' }],
        exposed: [{ id: 'sections', label: 'Sections', node: inner.id, param: 'sections', def: { type: 'number', default: 3 } }],
        edges: [{ id: 'i', from: { node: GROUP_IN, port: 'p' }, to: { node: inner.id, port: 'list' } }],
        sections: 9,
      },
    };
    const g = { ...list.graph, nodes: [...list.graph.nodes, group], edges: [{ id: 'o', from: { node: list.node.id, port: 'projects' }, to: { node: 'g', port: 'p' } }] };
    const out = inlineProjects(g, registry);
    expect(out.nodes.map((n) => n.id)).toEqual(['g']);
    expect(out.edges).toEqual([]);
    const p = out.nodes[0].params as { nodes: { params: { sections: number } }[]; edges: unknown[]; sections?: number };
    expect(p.nodes[0].params.sections).toBe(3);
    expect(p.edges).toEqual([]);
    expect(p.sections).toBeUndefined();
  });
});
