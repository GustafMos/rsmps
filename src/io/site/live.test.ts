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
const { LIVE_CSP, liveBody, liveCss, liveDocument, liveVars, sectionsOf, subRoutes } = await import('./live-page');
const { pageDocument } = await import('./html');
const { programFiles } = await import('./live-export-app');
const { wordsAt } = await import('../../live/page-ui');
const { Editor } = await import('../../ui/store/editor');
import type { Io } from '../api';
import type { GraphDoc } from '../../engine/types';
import { inlineProjects } from '../../engine/lib/project-list-inline';

const registry = new Registry();
registerBuiltins(registry);
/** The portfolio template as a bare live page: these tests add each look themselves, so its own finish and About page are taken off. */
const template = (): GraphDoc => {
  // (its projects written on the Page itself, so each test sets them there)
  const g = inlineProjects(templateGraph(TEMPLATES.find((t) => t.id === 'live-portfolio')!), registry);
  return {
    ...g,
    nodes: g.nodes.filter((n) => n.id !== 'about').map((n) => (n.id === 'site' ? { ...n, params: { title: n.params.title, layout: 'live', blocks: n.params.blocks } } : n)),
    edges: g.edges.filter((e) => e.from.node !== 'about' && e.to.node !== 'about'),
  };
};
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
  it('adds the arrows, the button and the hint only when asked, with their words escaped', () => {
    const plain = buildSite(template(), 'site')!.pages[0];
    for (const s of ['pl-arrows', 'pl-go', 'pl-hint']) expect(doc(template()) + liveCss(plain, []), s).not.toContain(s);
    const set = withBlocks(g.nodes.find((n) => n.id === 'site')!.params.blocks, { arrows: true, openText: nasty.slice(0, 24), hint: nasty, titleSize: 0.4, lineSize: 9 });
    const two = { ...set, nodes: set.nodes.map((n) => (n.id === 'site' ? { ...n, params: { ...n.params, blocks: [{ type: 'sections', items: [{ title: 'A' }, { title: 'B' }] }] } } : n)) };
    const out = doc(two);
    expect(out).not.toContain('<img src=x');
    expect(out).toContain('class="pl-go" href="#index">&quot;&gt;&lt;img');
    expect(out).toContain('class="pl-hint" hidden>&quot;&gt;&lt;img');
    expect(out).toContain('aria-label="Next project"');
    const css = liveCss(buildSite(two, 'site')!.pages[0], []);
    expect(css).toContain('* 0.4)');
    expect(css).toContain('* 1.6)');
    expect(css).not.toContain('onerror');
  });
  it('marks the part of a section with light words only when asked', () => {
    const plain = buildSite(template(), 'site')!.pages[0];
    expect(doc(template()) + liveCss(plain, [])).not.toMatch(/data-light|pl-deep/);
    const set = { ...template(), nodes: template().nodes.map((n) => (n.id === 'site' ? { ...n, params: { ...n.params, lightFrom: 0.2, lightTo: 0.9 } } : n)) };
    expect(doc(set)).toContain('data-light="0.2,0.9"');
    expect(liveCss(buildSite(set, 'site')!.pages[0], [])).toContain('.pl.pl-deep');
  });
  it('leaves a sub page out of the menu but links it at the end of the index and of the other sub pages', () => {
    let t = template();
    const items = t.nodes.find((n) => n.id === 'site')!.params.blocks;
    t = { ...t, nodes: [...t.nodes.map((n) => (n.id === 'site' ? { ...n, params: { ...n.params, blocks: items } } : n)), { id: 'a', type: 'page', x: 0, y: 0, params: { title: 'About' } }, { id: 'i', type: 'page', x: 0, y: 0, params: { title: 'Imprint', menuLink: 'index' } }], edges: [...t.edges.filter((e) => !e.to.port.startsWith('pages')), { id: 'ea', from: { node: 'a', port: 'page' }, to: { node: 'site', port: 'pages1' } }, { id: 'ei', from: { node: 'i', port: 'page' }, to: { node: 'site', port: 'pages2' } }] };
    const out = doc(t);
    const nav = /<nav class="pl-nav"[^>]*>(.*?)<\/nav>/.exec(out)![1];
    expect(nav).toContain('href="#about"');
    expect(nav).not.toContain('href="#imprint"');
    expect(out.split('href="#imprint"').length).toBe(3);
    expect(out).toContain('id="imprint"');
  });
  it('sets a body font, a third caption line, small corner links, a low caption and side areas, only when asked', () => {
    const plain = template();
    const base = buildSite(plain, 'site')!;
    for (const s of ['PageBody', 'pl-foot', 'pl-side', 'pl-at-low', 'pl-more']) expect(doc(plain) + liveCss(base.pages[0], [], base), s).not.toContain(s);
    const items = [{ title: 'A', line: 'Band, 2026\nEditor' }, { title: 'B' }];
    let g = withBlocks([{ type: 'sections', items }], { bodyFont: 'sans', arrows: true, arrowsAt: 'sides', wordsAt: 'low' });
    g = { ...g, nodes: [...g.nodes, { id: 'i', type: 'page', x: 0, y: 0, params: { title: 'Imprint', menuLink: 'bottom' } }], edges: [...g.edges.filter((e) => !e.to.port.startsWith('pages')), { id: 'ei', from: { node: 'i', port: 'page' }, to: { node: 'site', port: 'pages1' } }] };
    const site = buildSite(g, 'site')!;
    const out = doc(g);
    expect(out).toContain('<nav class="pl-foot" aria-label="More pages"><a href="#imprint">Imprint</a></nav>');
    expect(/<nav class="pl-nav"[^>]*>(.*?)<\/nav>/.exec(out)![1]).not.toContain('#imprint');
    expect(out).toContain('<p class="pl-by">Band, 2026</p><p class="pl-more">Editor</p>');
    expect(out).toContain('pl-arrows pl-sides');
    const css = liveCss(site.pages[0], [{ url: 'fonts/f1.woff2', format: 'woff2', italic: true }, { url: 'fonts/f2.woff2', format: 'woff2', body: true }], site);
    expect(css).toContain('font-family: PageFont; font-style: italic; ');
    expect(css).toContain('font-family: PageBody; src:');
    for (const s of ['.pl-foot', '.pl-side', '.pl-at-low', '.pl-cap p small']) expect(css).toContain(s);
  });
  it('writes the soft panel and the top hint only when asked, and sets a starred paragraph apart', () => {
    const items = [{ title: 'A', text: 'Editor\n\n* A prize\n\nMore words' }];
    const plain = withBlocks([{ type: 'sections', items }], { projects: 'beside', hint: 'Swipe' });
    expect(doc(plain) + liveCss(buildSite(plain, 'site')!.pages[0], [], buildSite(plain, 'site')!)).not.toMatch(/pl-soft|pl-hint-top|pl-aside/);
    const g = withBlocks([{ type: 'sections', items }], { projects: 'beside', hint: 'Swipe', panelLook: 'soft', hintPlace: 'top' });
    const site = buildSite(g, 'site')!;
    expect(doc(g)).toContain('<p class="pl-aside">A prize</p>');
    expect(doc(g)).toContain('pl-soft pl-hint-top');
    expect(liveCss(site.pages[0], [], site)).toContain('.pl.ui.pl-hint-top .pl-hint');
  });
  it('writes the looks only when asked, with each project its own colours and nothing unescaped', () => {
    const nasty = '"><img src=x onerror=alert(1)>';
    const items = [{ title: 'A', color: '#f0a000' }, { title: nasty, color: 'red;} body{display:none', ink: 'url(x)' }, { title: 'C', color: '#07080f', ink: '#e9ecff' }];
    const plain = withBlocks([{ type: 'media', slot: 1 }, { type: 'sections', items }]);
    const base = buildSite(plain, 'site')!;
    for (const s of ['pl-beside', 'pl-bar', 'pl-station', 'pl-screens', 'pl-keys', 'pl-top', 'pl-thumb']) expect(doc(plain), s).not.toContain(s);
    expect(sectionsOf(base).map((s) => [s.color, s.ink])).toEqual([['#f0a000', undefined], [undefined, undefined], ['#07080f', '#e9ecff']]);
    const g = withBlocks([{ type: 'media', slot: 1 }, { type: 'sections', items }], { projects: 'beside', buttons: 'keys', wordsAt: 'front', indexLook: 'wall', opening: 'top' });
    const site = buildSite(g, 'site')!;
    const words = { stills: new Map([['a', ['media/s1.webp', 'media/s2.webp']]]), media: () => null };
    const html = liveDocument({ site, words, still: 'x', data: {}, script: { src: 'js/start.js', module: true } });
    expect(html).toContain('class="pl pl-dark pl-at-front pl-beside pl-keys pl-screens pl-top"');
    expect(html).toContain('<button type="button" class="pl-word pl-shut">Close</button>');
    expect(html).toContain('<button type="button" class="pl-thumb" data-picture="1" aria-pressed="false">');
    expect(html).toContain('<a class="pl-go" href="#index">Open</a>');
    expect(html).not.toContain('<img src=x');
    expect(html).not.toContain('style="');
    expect(html).toContain('style-src');
    const css = liveCss(site.pages[0], [], site);
    expect(css).toContain('.pl .pl-c0 { --pl-bg: #f0a000; --pl-fg: #140c10; }');
    expect(css).toContain('.pl .pl-c2 { --pl-bg: #07080f; --pl-fg: #e9ecff; }');
    expect(css).not.toContain('pl-c1');
    expect(css).not.toContain('url(x)');
  });
  it('gives the words to the nearest rest point when it moves step by step', () => {
    expect(wordsAt(0.32, 3, 0.32)).toEqual({ section: 0, intro: false, shown: true });
    expect(wordsAt(0.8, 3, 0.32)).toMatchObject({ shown: false });
    expect(wordsAt(1.2, 3, 0.32)).toMatchObject({ section: 1, shown: true });
    expect(wordsAt(-0.68, 3, 0.32)).toMatchObject({ section: 2, shown: true });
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

  it('writes numbers exactly: a stepped curve read on a step stays on that step', () => {
    const t = 2 / 22;
    const curve = { keys: [{ t: 0, v: 0, interp: 'hold' }, { t, v: 1, interp: 'hold' }] };
    const graph = { schema: 'rsmps/graph', version: 2, name: 'x', project: {}, nodes: [{ id: 'c', type: 'curve-remap', x: 0, y: 0, params: { curve } }], edges: [], frames: [] } as unknown as GraphDoc;
    const out = packedGraph(graph, registry, new Map()).nodes[0].params.curve as typeof curve;
    expect(out.keys[1].t).toBe(t);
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

describe('a sub page as a poster', () => {
  const site = (look: string) => {
    const page = (id: string, params: Record<string, unknown>) => ({ id, type: 'page', x: 0, y: 0, params });
    const graph = { schema: 'rsmps/graph', version: 2, name: 't', project: {}, nodes: [page('root', { title: 'Root', layout: 'live' }), page('about', { title: 'About', accent: '#f0a000', subLook: look, blocks: [{ id: 'a', type: 'heading', text: 'About' }, { id: 'b', type: 'text', text: '<b>words</b>' }] })], edges: [{ id: 'e', from: { node: 'about', port: 'page' }, to: { node: 'root', port: 'pages1' } }], frames: [] };
    return buildSite(graph as never, 'root')!;
  };
  it('stands on its accent colour, its text escaped, and costs nothing when off', () => {
    const on = site('poster');
    const html = liveBody(on, { stills: new Map(), media: () => null });
    expect(html).toContain('pl-poster pl-p0');
    expect(html).toContain('&lt;b&gt;words&lt;/b&gt;');
    expect(html).not.toContain('style=');
    expect(liveVars(on.pages[0], [], on)).toContain('.pl .pl-p0 { --pl-bg: #f0a000; --pl-fg: #140c10; }');
    expect(liveBody(site('plain'), { stills: new Map(), media: () => null })).not.toContain('pl-poster');
    const off = site('plain');
    expect(liveVars(off.pages[0], [], off)).not.toContain('poster');
  });
});

describe('how a project opens', () => {
  const items = [{ title: 'One <b>', line: 'By\nRoles', text: 'About it', video: 'https://youtu.be/abcdefghijk', links: [] }, { title: 'Two' }];
  const g = (params: Record<string, unknown>) => withBlocks([{ type: 'heading', text: 'A Name' }, { type: 'media', slot: 1 }, { type: 'sections', items }], params);
  const out = (params: Record<string, unknown>) => {
    const site = buildSite(g(params), 'site')!;
    return { html: doc(g(params)), css: liveCss(site.pages[0], [], site), page: site.pages[0] };
  };
  it('writes nothing new for a page that asks for none of it', () => {
    const { html, css } = out({ projects: 'beside' });
    for (const word of ['pl-disc', 'pl-onpic', 'pl-big', 'pl-tag', 'pl-noname', 'pl-tight', 'pl-mid']) expect(html + css, word).not.toContain(word);
  });
  it('leaves a section that only leads to a page out of the two-faces index rows', () => {
    const listed = (params: Record<string, unknown>) => {
      const own = [{ title: 'Me', links: [{ label: 'About', link: '#about' }] }, { title: 'Work' }];
      const html = doc(withBlocks([{ type: 'sections', items: own }], { layout: 'live', ...params }));
      return html.slice(html.indexOf('pl-index'), html.indexOf('</main>'));
    };
    expect(listed({ indexLook: 'rows', buttons: 'faces' })).not.toContain('>Me<');
    expect(listed({ indexLook: 'rows' })).toContain('Me');
  });
  it('ends a project with the ones that share its maker or jobs, rarest first', () => {
    const own = [
      { title: 'A', line: 'Some Band, 2020', text: 'Edit, Light\n\nWhat was done.\n\n* A prize', video: 'https://youtu.be/abcdefghijk' },
      { title: 'B', line: 'Other, 2021', text: 'Light' },
      { title: 'C', line: 'Some Band, 2021', text: 'Sound' },
      { title: 'D', line: 'Third, 2021', text: 'Sound' },
    ];
    const make = (params: Record<string, unknown>) => doc(withBlocks([{ type: 'sections', items: own }], { projects: 'beside', ...params }));
    const html = make({ related: true, buttons: 'tags' });
    const kin = html.slice(html.indexOf('pl-related'), html.indexOf('</ul>', html.indexOf('pl-related')));
    expect([...kin.matchAll(/<b>(\w)<\/b><i>([^<]*)/g)].map((m) => [m[1], m[2]])).toEqual([['C', 'Some Band'], ['B', 'Light']]);
    expect(make({})).not.toContain('pl-related');
    // the tags: jobs, video, what was done, prize
    const first = html.slice(html.indexOf('id="a"'));
    const places = ['pl-kind', 'pl-video', 'pl-did', 'pl-aside'].map((c) => first.indexOf(c));
    expect(places).toEqual([...places].sort((a, b) => a - b));
    expect(places[0]).toBeGreaterThan(0);
  });
  it('builds a disc menu, with its own words, escaped and with no video before a click', () => {
    const { html, css } = out({ projects: 'disc', menuWords: 'Go, Pics', titleFonts: ['a.woff2'] });
    expect(html).toContain('pl-discwork');
    expect(html).toContain('>Go</button>');
    expect(html).toContain('>Close</button>');
    expect(html).not.toContain('>Pics</button>'); // no stills, no Scenes
    expect(html).toContain('One &lt;b&gt;');
    expect(html).not.toContain('<iframe');
    expect(html).toContain('pl-t0');
    expect(css).toContain('PageTitle0');
  });
  it('puts the words on the picture, and the big title, tag and quiet start only when asked', () => {
    const { html, page } = out({ projects: 'on', bigTitle: 'picture', nameTag: true, opening: 'none', wordsAt: 'none', haloShape: 'letters' });
    for (const word of ['pl-onpic', 'pl-onwork', 'pl-big-picture', 'pl-tag', 'pl-noname', 'pl-at-none', 'pl-tight']) expect(html, word).toContain(word);
    expect(page.words.corner).toBe(true);
    expect(out({ wordsAt: 'low-centre' }).page.words).toMatchObject({ wordsAt: 'low', middle: true });
  });
  it('gives a section that only leads to a page its own address, so the page keeps its name', () => {
    const items = [
      { title: 'One', line: '', text: '', links: [], video: '', still: 0 },
      { title: 'About', line: '', text: '', links: [{ label: 'About', link: '#about' }], video: '', still: 0 },
    ];
    const blocks = [{ id: 'h', type: 'heading', text: 'Name' }, { id: 'm', type: 'media', slot: 1 }, { id: 's', type: 'sections', items }];
    const site = buildSite(withBlocks(blocks, { layout: 'live', projects: 'on' }), 'site')!;
    expect(JSON.stringify(site)).toContain('about-part');
  });
  it('adds the chrome words, lens, flight, trailer, bold name and phone rules only when asked', () => {
    const out = (params: Record<string, unknown>) => {
      const blocks = JSON.stringify([{ id: 'h', type: 'heading', text: 'Name' }, { id: 'm', type: 'media', slot: 1 }]);
      const site = buildSite(withBlocks(blocks, { layout: 'live', ...params }), 'site')!;
      return { html: doc(withBlocks(blocks, { layout: 'live', ...params })), page: site.pages[0] };
    };
    const on = out({ wordFill: 'liquid', lens: true, flyIn: true, trailer: true, boldName: true, lessOnPhone: true });
    const css = liveVars(on.page, []);
    for (const word of ['pl-liquid', 'pl-lensed', 'pl-fly', 'pl-trailing', 'pl-boldname', 'pl-less']) expect(on.html, word).toContain(word);
    for (const word of ['pl-chromed', 'pl-lens', 'pl-cinema', 'pl-trail', 'font-weight: 800', 'pl-has-go']) expect(css, word).toContain(word);
    const off = out({});
    expect(liveVars(off.page, [])).not.toMatch(/pl-chromed|pl-cinema|pl-lens|pl-onlyphone/);
    expect(off.html).not.toMatch(/pl-liquid|pl-lensed|pl-fly/);
  });
});

describe('a printed look: bold words, plain paper pages, facts and a list', () => {
  const items = [
    { title: 'Door', line: 'Words', text: '', links: [{ label: 'About', link: '#about' }] },
    { title: 'One', line: 'By Someone, 2024', text: 'Roles\n\nWhat was done.', links: [{ label: 'Watch', link: 'https://example.com/film' }] },
  ];
  const out = (params: Record<string, unknown>) => {
    const g = withBlocks([{ type: 'heading', text: 'A Name' }, { type: 'media', slot: 1 }, { type: 'sections', items }], { layout: 'live', ...params });
    const site = buildSite(g, 'site')!;
    return { html: doc(g), css: liveCss(site.pages[0], [], site) };
  };
  it('writes nothing of it unasked', () => {
    const { html, css } = out({});
    for (const word of ['pl-paper', 'pl-words-bold', 'pl-factual', 'pl-ix-list', 'data-cover']) expect(html + css, word).not.toContain(word);
  });
  it('lays the picture over the open pages only with paper pages and the picture kept live', () => {
    const over = { wordsStyle: 'bold', openPages: 'paper', keepLive: true, pictureOver: true };
    const on = out(over);
    expect(on.html).toContain('pl-over');
    expect(on.css).toContain('html:has(.pl-over.pl-open) #live');
    for (const params of [{ ...over, pictureOver: false }, { ...over, keepLive: false }, { ...over, openPages: 'veil' }]) {
      const off = out(params);
      expect(off.html + off.css).not.toContain('pl-over');
    }
  });
  it('sets out the project as facts and the index as a list of the works', () => {
    const { html, css } = out({ wordsStyle: 'bold', openPages: 'paper', workLayout: 'facts', indexLook: 'list', keepLive: true, watchText: 'Watch' });
    expect(html).toContain('<div class="pl-cols"><div class="pl-lead"><p>Roles</p></div>');
    expect(html).toContain('<span>By Someone</span><i>2024</i>');
    expect(html).not.toContain('data-item="0"');
    expect(html).toContain('data-item="1"');
    expect(html).toContain('pl-play" data-tab href="https://example.com/film"');
    expect(html).toContain('data-cover');
    expect(css).toContain('.pl-paper');
  });
});

describe('the list of projects: its order, wide tiles, tile stills and subjects', () => {
  const items = [{ title: 'One' }, { title: 'Two' }, { title: 'Three', text: 'Role\n\nDid.\n\nMore.' }];
  const stills = new Map([['one', ['s/1a.webp', 's/1b.webp']], ['two', ['s/2a.webp']], ['three', ['s/3a.webp']]]);
  const build = (params: Record<string, unknown>) => {
    const site = buildSite(withBlocks([{ type: 'sections', items }], { layout: 'live', indexLook: 'dream', ...params }), 'site')!;
    return { body: liveBody(site, { stills, media: () => null }), css: liveVars(site.pages[0], [], site) };
  };
  const order = (body: string) => [...body.split('pl-index')[1].matchAll(/class="pl-tile[^"]*" href="#([a-z]+)"/g)].map((m) => m[1]);

  it('writes nothing of it unasked', () => {
    const { body, css } = build({});
    expect(order(body)).toEqual(['one', 'two', 'three']);
    expect(body).not.toContain('pl-wide');
    expect(body).not.toMatch(/pl-f\d/);
    expect(css).not.toContain('img.pl-f');
  });
  it('follows the numbers given, the rest after them', () => {
    const { body } = build({ indexOrder: '3 3 9 x 2', wideTiles: '2' });
    expect(order(body)).toEqual(['three', 'two', 'one']);
    expect(body).toContain('<ul class="pl-wall pl-own-wide">');
    expect(body).toMatch(/<li class="pl-wide"><a class="pl-tile" href="#two"/);
  });
  it('shows the chosen still and keeps its subject in view', () => {
    const { body, css } = build({ tileStills: '2 1 1', pictureFocus: '0.4 0.48, , 7 -1' });
    expect(body.split('pl-index')[1]).toContain('data-src="s/1b.webp" class="pl-f0"');
    expect(css).toContain('.pl img.pl-f0 { object-position: 25% 45%; }');
    expect(css).toContain('.pl img.pl-f2 { object-position: 100% 0%; }');
    expect(css).not.toContain('pl-f1 {');
  });
  it('in a soft panel marks what was done apart from the longer words', () => {
    const { body } = build({ projects: 'beside', panelLook: 'soft' });
    expect(body).toContain('<p class="pl-did">Did.</p><p class="pl-text">More.</p>');
  });
});

describe('a contact page with its own form', () => {
  const page = (id: string, params: Record<string, unknown>) => ({ id, type: 'page', x: 0, y: 0, params });
  const body = (params: Record<string, unknown>) => {
    const blocks = [
      { id: 'a', type: 'text', text: '- One\n- Two' },
      { id: 'b', type: 'button', label: 'Home', link: 'page:root' },
      { id: 'c', type: 'button', label: 'Mail', link: 'mailto:a@b.example' },
    ];
    const graph = { schema: 'rsmps/graph', version: 2, name: 't', project: {}, nodes: [page('root', { title: 'Root', layout: 'live', buttons: 'faces' }), page('mail', { title: 'Mail', subLook: 'about', mailForm: true, blocks, ...params })], edges: [{ id: 'e', from: { node: 'mail', port: 'page' }, to: { node: 'root', port: 'pages1' } }], frames: [] };
    return liveBody(buildSite(graph as unknown as GraphDoc, 'root')!, { stills: new Map(), media: () => null });
  };
  it('has plain fields unasked, and leads to another page with a large word', () => {
    const html = body({});
    expect(html).toContain('<label>Your name<input name="who" autocomplete="name"></label>');
    expect(html).toContain('>Copy address</button>');
    expect(html).not.toContain('<fieldset>');
    expect(html).toContain('<p class="pl-door"><a class="pl-word" href="#">Home</a></p>');
    expect(html).toContain('pl-about pl-asks');
    expect(body({ mailForm: false })).not.toMatch(/pl-asks|pl-form/);
  });
  it('asks its own question in its own words, all of them as text', () => {
    const html = body({ mailChoices: 'What is it? A film, <i>Photo</i>, ', mailWords: 'When? | More | Send | Copy | Stores nothing.' });
    expect(html).toContain('<legend>What is it?</legend>');
    expect(html.match(/type="radio"/g)).toHaveLength(2);
    expect(html).toContain('value="&lt;i&gt;Photo&lt;/i&gt;"');
    expect(html).toContain('<label>When?<input name="who" data-ask="When?"></label>');
    expect(html).toContain('>Send</button><p class="pl-note">Stores nothing.</p>');
  });
});
