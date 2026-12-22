import { describe, expect, it } from 'vitest';
import { Registry } from '../../define';
import { connect, addNode, createGraph } from '../../graph';
import { registerBuiltins } from '../index';
import { DEFAULT_BLOCKS, addBlocksForNewWires, parseBlocks, safeColor, safeHref, MAX_BLOCKS, MAX_TEXT } from '../../lib/page-blocks';
import { abilitiesOf } from '../../lib/project-abilities';
import { groupProblem } from '../../group';
import { buildSite } from '../../../io/site/model';
import { EMPTY_MEDIA_TEXT, pageBody, pageDocument, pageFileNames } from '../../../io/site/html';
import type { GraphDoc } from '../../types';

const registry = new Registry();
registerBuiltins(registry);
const def = registry.get('page')!;

/** A graph with the given node types (ids n0, n1...) and wires "n0.image>n1.media1". */
function graphOf(types: string[], wires: string[] = []): GraphDoc {
  let g = createGraph();
  const ids: string[] = [];
  for (const t of types) {
    const made = addNode(g, registry, t, { x: 0, y: 0 });
    g = made.graph;
    ids.push(made.node.id);
  }
  const port = (s: string) => ({ node: ids[Number(s.split('.')[0].slice(1))], port: s.split('.')[1] });
  for (const w of wires) {
    const [a, b] = w.split('>');
    g = connect(g, registry, port(a), port(b));
  }
  return g;
}
const set = (g: GraphDoc, i: number, params: Record<string, unknown>): GraphDoc => ({ ...g, nodes: g.nodes.map((n, k) => (k === i ? { ...n, params: { ...n.params, ...params } } : n)) });
const noMedia = { media: () => null };

describe('page blocks', () => {
  it('a new page has a heading, a line of text and one empty media slot', () => {
    expect(parseBlocks(undefined).map((b) => b.type)).toEqual(['heading', 'text', 'media']);
    expect(parseBlocks(DEFAULT_BLOCKS)).toEqual(DEFAULT_BLOCKS);
    expect(parseBlocks([])).toEqual([]);
  });
  it('drops unknown kinds and bad slots, caps counts and lengths, keeps ids unique', () => {
    const out = parseBlocks([null, 5, { type: 'script' }, { type: 'media', slot: 99 }, { id: 'a', type: 'text', text: 'x'.repeat(MAX_TEXT + 9) }, { id: 'a', type: 'heading' }]);
    expect(out.map((b) => b.type)).toEqual(['text', 'heading']);
    expect(new Set(out.map((b) => b.id)).size).toBe(2);
    expect((out[0] as { text: string }).text.length).toBe(MAX_TEXT);
    expect(parseBlocks(Array.from({ length: 500 }, () => ({ type: 'text', text: 'a' }))).length).toBe(MAX_BLOCKS);
  });
  it('only http, https, mailto and relative links pass', () => {
    for (const ok of ['https://example.com/a?b=1#c', 'HTTP://x.org', 'mailto:a@b.co', 'about.html', '/x', '#top', 'a/b:c']) expect(safeHref(ok), ok).toBe(ok);
    for (const bad of ['javascript:alert(1)', ' JavaScript:alert(1)', 'java\tscript:alert(1)', 'data:text/html,x', 'file:///etc/passwd', 'vbscript:x', '//evil.example', '\\\\evil', '\u0001javascript:x', '', 7, null]) expect(safeHref(bad), String(bad)).toBeNull();
  });
  it('the accent is a hex color or the default', () => {
    expect(safeColor('#abc')).toBe('#abc');
    expect(safeColor('red;} body{display:none')).toBe('#4c8dff');
  });
});

describe('page html', () => {
  it('escapes all user text, in every place it appears', () => {
    const evil = '<img src=x onerror=alert(1)>"\'&';
    let g = graphOf(['page']);
    g = set(g, 0, { title: evil, accent: '"><script>', look: 'x"><script>', blocks: [{ type: 'heading', text: '' }, { type: 'text', text: `${evil}\nnext` }, { type: 'button', label: evil, link: 'https://a.example/"><script>' }] });
    const html = pageDocument(buildSite(g, g.nodes[0].id)!, 0, noMedia);
    expect(html).not.toContain('<img src=x');
    expect(html).not.toContain('<script');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;&quot;&#39;&amp;<br>next');
    expect(html).toContain("script-src 'none'");
  });
  it('a bad link renders as plain text; an outside link opens safely', () => {
    const g = set(graphOf(['page']), 0, { blocks: [{ type: 'button', label: 'Bad', link: 'javascript:alert(1)' }, { type: 'button', label: 'Good', link: 'https://a.example' }] });
    const body = pageBody(buildSite(g, g.nodes[0].id)!, 0, noMedia);
    expect(body).not.toContain('javascript:');
    expect(body).toContain('<span class="pg-nolink">Bad</span>');
    expect(body).toContain('rel="noopener noreferrer">Good</a>');
  });
  it('shows the empty box until something is wired', () => {
    const g = graphOf(['noise', 'page']);
    const id = g.nodes[1].id;
    const o = { media: () => ({ kind: 'image' as const, src: 'assets/a.png' }) };
    expect(pageBody(buildSite(g, id)!, 0, o)).toContain(EMPTY_MEDIA_TEXT);
    const wired = graphOf(['noise', 'page'], ['n0.image>n1.media1']);
    expect(pageBody(buildSite(wired, wired.nodes[1].id)!, 0, o)).toContain('src="assets/a.png"');
  });
});

describe('site model follows wires only', () => {
  it('takes pictures from wires and nowhere else', () => {
    const loose = graphOf(['noise', 'page']);
    const block = buildSite(loose, loose.nodes[1].id)!.pages[0].blocks.find((b) => b.type === 'media')!;
    expect(block).toMatchObject({ source: null });
    const g = graphOf(['noise', 'page'], ['n0.image>n1.media1']);
    expect(buildSite(g, g.nodes[1].id)!.pages[0].blocks.find((b) => b.type === 'media')).toMatchObject({ source: { node: g.nodes[0].id, port: 'image' } });
    expect(buildSite(g, g.nodes[0].id)).toBeNull();
  });
  it('only wired sub pages are part of the site, each once, and a loop of wires ends', () => {
    let g = graphOf(['page', 'page', 'page'], ['n1.page>n0.pages1']);
    g = { ...g, edges: [...g.edges, { id: 'back', from: { node: g.nodes[0].id, port: 'page' }, to: { node: g.nodes[1].id, port: 'pages1' } }] };
    g = set(set(g, 1, { title: 'About' }), 0, { blocks: [{ type: 'button', label: 'About', link: `page:${g.nodes[1].id}` }, { type: 'button', label: 'Lost', link: `page:${g.nodes[2].id}` }] });
    const site = buildSite(g, g.nodes[0].id)!;
    expect(site.pages.map((p) => p.nodeId)).toEqual([g.nodes[0].id, g.nodes[1].id]);
    expect(pageFileNames(site)).toEqual(['index.html', 'about.html']);
    const body = pageBody(site, 0, noMedia);
    expect(body).toContain('href="about.html" data-page="1">About</a>');
    expect(body).toContain('<span class="pg-nolink">Lost</span>');
    expect(body).toContain('<nav>');
  });
  it('the title falls back to the project name', () => {
    const g = { ...graphOf(['page']), name: 'My loop' };
    expect(buildSite(g, g.nodes[0].id)!.pages[0].title).toBe('My loop');
  });
});

describe('page node', () => {
  const shown = (n: number, params: Record<string, unknown>, wired: string[]) => def.inputs[`media${n}`].visibleIf!({ ...params, __wired: wired });
  it('shows one media socket, then the next empty one, and any a block asks for', () => {
    expect(def.inputs.media1.visibleIf).toBeUndefined();
    expect(shown(2, {}, [])).toBe(false);
    expect(shown(2, {}, ['in:media1'])).toBe(true);
    expect(shown(3, {}, ['in:media1'])).toBe(false);
    expect(shown(3, { blocks: [{ type: 'media', slot: 3 }] }, [])).toBe(true);
  });
  it('its summary says what is missing', () => {
    const p = { blocks: DEFAULT_BLOCKS } as never;
    expect(def.summary!(p, new Set())).toBe('Wire a picture into Media 1');
    expect(def.summary!(p, new Set(['media1']))).toBe('3 blocks, 1 picture');
  });
  it('a new wire onto a media socket brings its block, once', () => {
    const before = graphOf(['noise', 'page']);
    const after = connect(before, registry, { node: before.nodes[0].id, port: 'image' }, { node: before.nodes[1].id, port: 'media2' });
    const out = addBlocksForNewWires(before, after);
    expect(parseBlocks(out.nodes[1].params.blocks).at(-1)).toMatchObject({ type: 'media', slot: 2 });
    expect(addBlocksForNewWires(out, out)).toBe(out);
  });
  it('the Music socket shows once wired or asked for, and a new sound wire brings its block once', () => {
    const vis = (params: Record<string, unknown>, wired: string[]) => def.inputs.music.visibleIf!({ ...params, __wired: wired });
    expect(vis({}, [])).toBe(false);
    expect(vis({}, ['in:music'])).toBe(true);
    expect(vis({ blocks: [{ type: 'music' }] }, [])).toBe(true);
    expect(parseBlocks([{ type: 'music' }, { type: 'music' }])).toHaveLength(1);
    expect(def.summary!({ blocks: [{ type: 'music' }] } as never, new Set())).toBe('Wire a sound into Music');
    const before = graphOf(['drum-machine', 'page']);
    const after = connect(before, registry, { node: before.nodes[0].id, port: 'audio' }, { node: before.nodes[1].id, port: 'music' });
    const out = addBlocksForNewWires(before, after);
    expect(parseBlocks(out.nodes[1].params.blocks).filter((b) => b.type === 'music')).toHaveLength(1);
    const body = pageBody(buildSite(out, out.nodes[1].id)!, 0, { media: (_s, slot) => (slot === 0 ? { kind: 'audio' } : null) });
    expect(body).toContain('<audio class="pg-audio" controls loop preload="none"></audio>');
  });
  it('counts as making a file, and stays outside groups', () => {
    const g = graphOf(['page']);
    expect(abilitiesOf(g, registry)).toEqual({ live: false, file: true, game: false });
    expect(groupProblem(g, registry, [g.nodes[0].id])).toMatch(/Page nodes/);
    expect(def.category).toBe('web');
  });
});
