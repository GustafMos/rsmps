import { describe, expect, it, vi } from 'vitest';

const mem = new Map<string, string>();
vi.stubGlobal('localStorage', { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) });

const { Registry } = await import('../../engine/define');
const { registerBuiltins } = await import('../../engine/nodes');
const { addNode, connect, createGraph } = await import('../../engine/graph');
const { MAX_SECTIONS, MAX_SECTION_LINKS, addBlocksForNewWires, parseBlocks, parseSections, videoOf } = await import('../../engine/lib/page-blocks');
const { templateGraph, TEMPLATES } = await import('../templates');
const { bakeChoice, packedGraph, readsVisitor, replaceWithMedia } = await import('../../live/export-core');
const { buildSite, routeSlug } = await import('./model');
const { LIVE_CSP, liveCss, liveDocument, sectionsOf, subRoutes } = await import('./live-page');
const { pageDocument } = await import('./html');
const { programFiles } = await import('./live-export-app');
const { wordsAt } = await import('../../live/page-ui');
const { Editor } = await import('../../ui/store/editor');
import type { Io } from '../api';
import type { GraphDoc } from '../../engine/types';

const registry = new Registry();
registerBuiltins(registry);
const template = () => templateGraph(TEMPLATES.find((t) => t.id === 'live-portfolio')!);
const withBlocks = (blocks: unknown, params: Record<string, unknown> = {}): GraphDoc => {
  const g = template();
  return { ...g, nodes: g.nodes.map((n) => (n.id === 'site' ? { ...n, params: { ...n.params, blocks, ...params } } : n)) };
};
const doc = (g: GraphDoc) =>
  liveDocument({ site: buildSite(g, 'site')!, words: { stills: new Map(), media: () => null }, still: 'data:image/webp;base64,AA==', data: { note: '</script><b>' }, script: { src: 'js/start.js', module: true } });

describe('sections block', () => {
  it('caps projects, links and lengths, and drops junk', () => {
    const many = parseSections(Array.from({ length: 500 }, () => ({ title: 'x'.repeat(999), links: Array.from({ length: 50 }, () => ({ label: 'a', link: 'b' })), still: -3 })));
    expect(many.length).toBe(MAX_SECTIONS);
    expect(many[0].title.length).toBe(120);
    expect(many[0].links.length).toBe(MAX_SECTION_LINKS);
    expect(many[0].still).toBe(0);
    expect(parseSections('nope')).toEqual([]);
    expect(parseSections([null, 7, { links: 'x' }])).toEqual([{ title: '', line: '', text: '', links: [], video: '', still: 0 }]);
    expect(parseBlocks([{ type: 'sections' }, { type: 'sections' }]).length).toBe(1);
  });
  it('reads a YouTube video only as a parsed id, and video files only by address', () => {
    for (const url of ['https://www.youtube.com/watch?v=abcdefghijk&t=2', 'https://youtu.be/abcdefghijk', 'https://youtube.com/shorts/abcdefghijk', 'https://www.youtube-nocookie.com/embed/abcdefghijk']) {
      expect(videoOf(url), url).toEqual({ kind: 'youtube', id: 'abcdefghijk' });
    }
    expect(videoOf('films/a.mp4')).toEqual({ kind: 'file', src: 'films/a.mp4' });
    for (const bad of ['javascript:alert(1)', 'https://youtube.com/watch?v="><script', 'https://youtube.com/', 'https://evil.example/watch?v=abcdefghijk', 'mailto:a@b.mp4', 'https://youtu.be/short', 'data:video/mp4,x']) expect(videoOf(bad), bad).toBeNull();
  });
  it('gives every project its own address', () => {
    expect(routeSlug('Säbel & Tiger!')).toBe('sabel-tiger');
    const g = withBlocks([{ type: 'sections', items: [{ title: 'Index' }, { title: 'Same' }, { title: 'Same' }, { title: '' }] }]);
    const site = buildSite(g, 'site')!;
    expect(sectionsOf(site).map((s) => s.slug)).toEqual(['index-2', 'same', 'same-2', 'project']);
    expect(subRoutes(site)).toEqual([]);
  });
});

describe('the live page', () => {
  const nasty = '"><img src=x onerror=alert(1)>';
  const g = withBlocks([
    { type: 'heading', text: nasty },
    { type: 'media', slot: 1 },
    { type: 'sections', items: [{ title: nasty, line: nasty, text: nasty, video: 'https://youtu.be/abcdefghijk', links: [{ label: nasty, link: 'javascript:alert(1)' }, { label: nasty, link: 'https://example.com/?a="b' }] }] },
  ]);
  const html = doc(g);

  it('escapes every word, drops bad links and keeps the data inside its script', () => {
    expect(html).not.toContain('<img src=x');
    expect(html).not.toContain('javascript:');
    expect(html).toContain('&quot;&gt;&lt;img');
    expect(html.split('</script>').length).toBe(3);
  });
  it('allows only its own scripts, and YouTube only as a frame after a click', () => {
    expect(LIVE_CSP).toContain("script-src 'self';");
    expect(LIVE_CSP).not.toContain('unsafe');
    expect(LIVE_CSP).toContain('frame-src https://www.youtube-nocookie.com;');
    expect(html).not.toContain('<iframe');
    expect(html).not.toContain('youtube-nocookie.com/embed');
    expect(html).not.toMatch(/ style="/);
    expect(html).not.toMatch(/(src|<link [^>]*href)="https?:/);
  });
  it('holds all words as real HTML', () => {
    const t = doc(template());
    for (const s of ['Your Name', 'Paper Lanterns', 'Slow Tide', 'Night Market', 'Put your own words here', 'href="#index"']) expect(t).toContain(s);
  });
  it('writes the settings as CSS, not as inline styles', () => {
    const css = liveCss(buildSite(withBlocks([], { textSize: 9, font: 'sans', halo: 0 }), 'site')!.pages[0], []);
    expect(css).toContain('--pl-size: 1.6');
    expect(css).toContain('--pl-halo-on: 0;');
  });
  it('shows words only while the picture is sharp', () => {
    expect(wordsAt(0.05)).toMatchObject({ intro: true, shown: false });
    expect(wordsAt(0.4)).toMatchObject({ section: 0, intro: false, shown: true });
    expect(wordsAt(1.9)).toMatchObject({ section: 1, shown: false });
    // going round: the section wraps both ways, the intro is only there on the first pass
    expect(wordsAt(3.05, 3)).toMatchObject({ section: 0, intro: false, shown: false });
    expect(wordsAt(7.4, 3)).toMatchObject({ section: 1, intro: false, shown: true });
    expect(wordsAt(-0.6, 3)).toMatchObject({ section: 2, intro: false, shown: true });
    expect(wordsAt(-2.95, 3)).toMatchObject({ section: 0, intro: false });
  });
  it('leaves column pages without any script', () => {
    const flat = buildSite(withBlocks(g.nodes.find((n) => n.id === 'site')!.params.blocks, { layout: 'column' }), 'site')!;
    const page = pageDocument(flat, 0, { media: () => null });
    expect(page).toContain("script-src 'none'");
    expect(page).not.toContain('<script');
    expect(page).not.toContain('javascript:');
  });
});

describe('what goes into the export', () => {
  const manifest = { core: 'core.js', types: { a: 'n/a.js', b: 'n/b.js' }, imports: { 'core.js': ['c/1.js'], 'n/a.js': ['c/2.js'], 'n/b.js': ['c/3.js'], 'c/2.js': ['c/1.js'] } };
  it('packs only the pieces of the node types used, with what they import', () => {
    const p = programFiles(manifest, ['a']);
    expect(p.files).toEqual(['c/1.js', 'c/2.js', 'core.js', 'n/a.js']);
    expect(p.start).toContain("import*as n0 from'./n/a.js'");
    expect(() => programFiles(manifest, ['zzz'])).toThrow(/zzz/);
  });
  it('bakes a branch that ignores the visitor and refuses one that follows it, by name', () => {
    const g = template();
    expect(readsVisitor(g, 'flight')).toBe(true);
    expect(readsVisitor(g, 'pics')).toBe(true);
    expect(() => bakeChoice(g, registry, [{ node: 'This picture', reason: 'uses a compute shader' }])).toThrow(/This picture.*follows the visitor/);
    let still = addNode(createGraph(), registry, 'noise', { x: 0, y: 0 });
    const noise = still.node.id;
    still = addNode(still.graph, registry, 'bloom', { x: 0, y: 0 });
    const wired = connect(still.graph, registry, { node: noise, port: 'image' }, { node: still.node.id, port: 'image' });
    const [choice] = bakeChoice(wired, registry, [{ node: registry.get('noise')!.title, reason: 'compute' }]);
    expect(choice).toMatchObject({ id: noise, port: 'image' });
    const swapped = replaceWithMedia(wired, noise, 'image', 'asset-1');
    expect(swapped.nodes.find((n) => n.id === noise)).toMatchObject({ type: 'media-pick', params: { assets: ['asset-1'] } });
    expect(packedGraph(swapped, registry, new Map([['asset-1', 'm1']])).nodes.find((n) => n.id === noise)!.params.assets).toEqual(['m1']);
  });
});

describe('the Page node in the editor', () => {
  it('a Stills wire adds no block, and adding Sections is one undo step', () => {
    const g = template();
    expect(addBlocksForNewWires({ ...g, edges: [] }, g).nodes.find((n) => n.id === 'site')!.params.blocks).toEqual(g.nodes.find((n) => n.id === 'site')!.params.blocks);
    const ed = new Editor({ registry, library: { list: () => [] }, player: { getState: () => ({ seconds: 0 }) } } as unknown as Io);
    const made = addNode(createGraph('t'), registry, 'page', { x: 0, y: 0 });
    ed.loadGraph(made.graph);
    const blocks = () => ed.state.graph.nodes[0].params.blocks as unknown[] | undefined;
    const before = JSON.stringify(blocks());
    ed.editLevel((x) => ({ ...x, nodes: x.nodes.map((n) => ({ ...n, params: { ...n.params, blocks: [{ id: 'b1', type: 'sections', items: [] }] } })) }));
    expect(blocks()).toHaveLength(1);
    ed.undo();
    expect(JSON.stringify(blocks())).toBe(before);
  });
});
