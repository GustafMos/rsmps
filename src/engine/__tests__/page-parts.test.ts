/**
 * The parts of the Page (nodes/web/page-parts.node.ts): each live setting in one part, none opens empty, the exported page is the same
 * before and after "Split into parts", and a column page looks as before.
 */
import { describe, expect, it } from 'vitest';
import { buildSite } from '../../io/site/model';
import { visibleParams } from '../../ui/lib/layout';
import { addPart, adoptPart, partsToSplit, splitIntoParts } from '../../ui/lib/parts-setup';
import { Registry, validateDef } from '../define';
import { isAdvancedParam } from '../lib/advanced';
import { partsOf } from '../lib/part';
import { makeProjectList } from '../lib/projects-setup';
import { registerBuiltins } from '../nodes';
import type { GraphDoc, NodeInstance, ParamDef } from '../types';

const registry = new Registry();
registerBuiltins(registry);
const page = registry.get('page')!;
const params = page.params as Record<string, ParamDef>;
const parts = partsOf(registry, 'page');

/** What stays on the Page. */
const KEPT = ['title', 'blocks', 'look', 'layout', 'projects', 'arrows', 'arrowsAt', 'buttons', 'openText', 'menuLink', 'subLook', 'accent', 'mediaSize', 'stillCounts', 'pictureFocus'];

const blocks = [
  { id: 'b1', type: 'heading', text: 'Your Name' },
  { id: 'b2', type: 'media', slot: 1 },
  { id: 'b3', type: 'sections', items: [{ title: 'Paper Lanterns', line: 'Film', text: 'Made up.', links: [], video: '', still: 0 }, { title: 'Slow Tide', line: 'Film', text: 'Made up.', links: [], video: '', still: 0 }] },
];

/** A live page with nearly everything changed, so most of it reaches the exported page. */
const LIVE: Record<string, unknown> = {
  layout: 'live', blocks, projects: 'beside', arrows: true, arrowsAt: 'sides', buttons: 'paper', openText: 'Open',
  textSize: 1.2, wordsAt: 'low-centre', titleSize: 0.8, lineSize: 1.1, opening: 'top', bigTitle: 'name', nameTag: true, captionWhen: 'always', captionMove: 'fade', captionPlace: 'empty', captionHide: 3,
  wordsStyle: 'mist', wordFill: 'liquid', halo: 0.3, haloShape: 'letters', lightFrom: 0.2, lightTo: 0.8, boldName: true, nameFont: ['n1'], nameLink: 'home', lessOnPhone: true,
  font: 'file', fontFile: ['f1'], bodyFont: 'file', bodyFile: ['f2'],
  panelSide: 'right', panelWidth: 50, panelHeight: 60, panelLook: 'soft', turnTitles: true, related: true, workLayout: 'facts', openPages: 'paper', keepLive: true, pictureOver: true, nextPicture: 4,
  watchText: 'Watch', videoOnPicture: true, videoOpens: 'tab', flyIn: true, farFlash: true, lens: true,
  indexLook: 'dream', indexOrder: '2 1', wideTiles: '1', tileStills: '2 1', trailer: true,
  hint: 'Swipe it', touchHint: 'Swipe', hintMoves: true, hintPlace: 'top', tapRing: true,
};
const DISC: Record<string, unknown> = { layout: 'live', blocks, projects: 'disc', menuWords: 'Go, Sets', titleFonts: ['t1'], menuLooks: 'list pop', saverText: 'Hello' };
const ABOUT: Record<string, unknown> = { title: 'About', subLook: 'about', mailForm: true, mailChoices: 'What is it? Film, Photo', mailWords: 'Name|Note' };

const graph = (site: Record<string, unknown>, about?: Record<string, unknown>): GraphDoc => {
  const nodes: NodeInstance[] = [{ id: 'site', type: 'page', x: 0, y: 0, params: site }];
  if (about) nodes.push({ id: 'about', type: 'page', x: 0, y: 900, params: about });
  return { schema: 'rsmps/graph', version: 2, name: 't', project: { width: 32, height: 32, fps: 10, loop: false, duration: 2 } as GraphDoc['project'], nodes, edges: about ? [{ id: 'e', from: { node: 'about', port: 'page' }, to: { node: 'site', port: 'pages1' } }] : [] };
};
const node = (g: GraphDoc, id: string) => g.nodes.find((n) => n.id === id)!;
const usual = (def: { params: unknown }): Record<string, unknown> => Object.fromEntries(Object.entries(def.params as Record<string, ParamDef>).map(([k, p]) => [k, (p as { default?: unknown }).default]));

describe('page part nodes', () => {
  it('give each live setting of the Page to exactly one part', () => {
    expect(parts.map((p) => p.id).sort()).toEqual(['disc-menu', 'message-form', 'page-fonts', 'page-hints', 'page-words', 'project-index', 'project-panel']);
    const held = parts.flatMap((p) => Object.keys(p.params));
    expect(new Set(held).size).toBe(held.length);
    expect([...held, ...KEPT].sort()).toEqual(Object.keys(params).sort());
    for (const p of parts) {
      expect(validateDef(p), p.id).toEqual([]);
      expect(p.guide!.steps.length).toBeGreaterThanOrEqual(2);
      expect(p.title.length).toBeLessThanOrEqual(18);
      expect(p.partLabel!.length).toBeLessThanOrEqual(18);
    }
  });

  it('none opens empty, and a setting hides only by settings of the same part', () => {
    for (const p of parts) {
      const shown = visibleParams(p, usual(p)).filter(([, d]) => !isAdvancedParam(d));
      expect(shown.length, p.id).toBeGreaterThan(0);
    }
    const keys = (id: string, set: Record<string, unknown> = {}) => visibleParams(registry.get(id)!, { ...usual(registry.get(id)!), ...set }).map(([k]) => k);
    expect(keys('project-panel')).toContain('panelSide');
    expect(keys('project-panel')).not.toContain('pictureOver');
    expect(keys('project-panel', { openPages: 'paper', keepLive: true })).toContain('pictureOver');
    expect(keys('project-index')).not.toContain('wideTiles');
    expect(keys('project-index', { indexLook: 'dream' })).toContain('wideTiles');
    expect(keys('page-fonts', { font: 'file' })).toContain('fontFile');
    expect(keys('message-form')).toEqual(['mailForm', 'mailChoices', 'mailWords']);
    expect(keys('disc-menu')).toContain('menuWords');
  });
});

describe('the exported page', () => {
  for (const [name, g, expected] of [
    ['a live page and its about page', graph(LIVE, ABOUT), ['message-form', 'page-fonts', 'page-hints', 'page-words', 'project-index', 'project-panel']],
    ['a disc menu', graph(DISC), ['disc-menu']],
  ] as const) {
    it(`is the same after "Split into parts": ${name}`, () => {
      const before = buildSite(g, 'site', registry);
      let out = splitIntoParts(g, registry, 'site');
      if (g.nodes.length > 1) out = splitIntoParts(out, registry, 'about');
      expect(out.nodes.filter((n) => registry.get(n.type)?.partOf).map((n) => n.type).sort()).toEqual(expected);
      expect(partsToSplit(out, node(out, 'site'), registry)).toEqual([]);
      expect(buildSite(out, 'site', registry)).toEqual(before);
      // and it did come out of the parts
      expect(buildSite({ ...out, edges: out.edges.filter((e) => e.to.port !== 'parts') }, 'site', registry)).not.toEqual(before);
    });
  }

  it('takes the stored values of a part with a number wired into it', () => {
    const g = splitIntoParts(graph(LIVE), registry, 'site');
    const words = g.nodes.find((n) => n.type === 'page-words')!;
    const wired: GraphDoc = { ...g, nodes: [...g.nodes, { id: 'v', type: 'value', x: 0, y: 0, params: { value: 1.4 } }], edges: [...g.edges, { id: 'w', from: { node: 'v', port: 'value' }, to: { node: words.id, port: 'textSize' } }] };
    expect(buildSite(wired, 'site', registry)).toEqual(buildSite(graph(LIVE), 'site', registry));
  });

  it('keeps Tile stills of a part with a Project List', () => {
    const made = makeProjectList(graph(LIVE), registry, 'site');
    const items = made.nodeId;
    const g: GraphDoc = { ...made.graph, nodes: made.graph.nodes.map((n) => (n.id === items ? { ...n, params: { ...n.params, pictures: ['a', 'b', 'c', 'd'], items: (n.params.items as object[]).map((x) => ({ ...x, count: 2 })), subjects: '0.1 0.1, 0.2 0.2, 0.3 0.3, 0.4 0.4' } } : n)) };
    const before = buildSite(g, 'site', registry);
    expect(before!.pages[0].words.focus).toEqual([[0.2, 0.2], [0.3, 0.3]]);
    expect(buildSite(splitIntoParts(g, registry, 'site'), 'site', registry)).toEqual(before);
  });
});

describe('adding a page part', () => {
  it('turns the projects into a disc menu with the + button, not with "Split into parts"', () => {
    const added = addPart(graph({ layout: 'live' }), registry, 'site', 'disc-menu').graph;
    expect(node(added, 'site').params.projects).toBe('disc');
    const split = splitIntoParts(graph({ layout: 'live', projects: 'beside', menuWords: 'Go' }), registry, 'site');
    expect(node(split, 'site').params.projects).toBe('beside');
  });

  it('turns the message form on', () => {
    const r = addPart(graph({ layout: 'live', subLook: 'about' }), registry, 'site', 'message-form');
    expect(node(r.graph, r.nodeId).params.mailForm).toBe(true);
    expect(buildSite(r.graph, 'site', registry)!.pages[0].mailForm).toBe(true);
  });

  it('wires one added on its own into the page set up for it', () => {
    const g = graph({ layout: 'live' }, ABOUT);
    for (const [type, target] of [['page-words', 'site'], ['message-form', 'about'], ['disc-menu', 'site']]) {
      const out = adoptPart({ ...g, nodes: [...g.nodes, { id: 'p', type, x: 0, y: 0, params: {} }] }, registry, 'p');
      expect(out.edges.find((e) => e.from.node === 'p')?.to.node, type).toBe(target);
    }
  });
});

describe('the Page itself', () => {
  const keys = (p: Record<string, unknown>, wired?: string[]) => visibleParams(page, { ...usual(page), ...p }, wired && new Set(wired)).map(([k]) => k);

  it('on a column page shows what it did', () => {
    expect(keys({})).toEqual(['title', 'look', 'layout', 'menuLink', 'subLook', 'mediaSize']);
    // an About me page leaves its form to Message Form, unless an older project has it on
    expect(keys({ subLook: 'about' })).not.toContain('mailForm');
    expect(keys({ subLook: 'about', mailForm: true })).toContain('mailForm');
  });

  it('on a live page leaves a part\u2019s settings to the part unless changed', () => {
    const live = keys({ layout: 'live' });
    for (const k of ['textSize', 'font', 'hint', 'indexLook', 'panelSide']) expect(live).not.toContain(k);
    for (const k of ['projects', 'arrows', 'openText', 'buttons']) expect(live).toContain(k);
    expect(keys({ layout: 'live', textSize: 1.2 })).toContain('textSize');
    expect(keys({ layout: 'live', textSize: 1.2 }, ['part:page-words'])).not.toContain('textSize');
  });
});
