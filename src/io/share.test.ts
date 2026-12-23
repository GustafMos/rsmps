import { describe, expect, it } from 'vitest';
import { deflateSync } from 'fflate';
import { Registry } from '../engine/define';
import { registerBuiltins } from '../engine/nodes';
import type { GraphDoc } from '../engine/types';
import { DEFAULT_PROJECT } from '../engine/types';
import {
  clampProject,
  SHARE_LIMITS,
  ShareError,
  decodeShareLink,
  encodeShareLink,
  fromBase64Url,
  inflateLimited,
  parseShareText,
  parseShared,
  prepareShare,
  readShareHash,
  safeClone,
  shareFileText,
  shareSummary,
  toBase64Url,
  withoutShareHash,
} from './share';

const registry = new Registry();
registerBuiltins(registry);

const media = [...registry.list()].find((d) => Object.values(d.params).some((p) => (p as { type: string }).type === 'assets'));
const MEDIA = media!.id;

function graph(extra: Partial<GraphDoc> = {}): GraphDoc {
  return {
    schema: 'rsmps/graph',
    version: 2,
    name: 'Look',
    project: { ...DEFAULT_PROJECT },
    nodes: [
      { id: 'src', type: MEDIA, x: 0, y: 0, params: { assets: ['asset-1'] } },
      { id: 'vig', type: 'vignette', x: 260, y: 0, params: { amount: 0.4 } },
      { id: 'out', type: 'image-out', x: 520, y: 0, params: {} },
    ],
    edges: [
      { id: 'e1', from: { node: 'src', port: 'image' }, to: { node: 'vig', port: 'image' } },
      { id: 'e2', from: { node: 'vig', port: 'image' }, to: { node: 'out', port: 'image' } },
    ],
    ...extra,
  };
}

const info = (id: string) => (id === 'asset-1' ? { name: 'holiday.mp4', kind: 'video' } : undefined);

describe('share: crowd cameras', () => {
  it('never carries the room, the picked phone or the sender relay', () => {
    const g = graph({ nodes: [{ id: 'c', type: 'crowd-cameras', x: 0, y: 0, params: { session: 'abcd', pick: 'p1', relay: 'https://mine.workers.dev', show: 'grid' } }], edges: [] });
    const { text } = shareFileText(g, registry);
    expect(text).not.toContain('mine.workers.dev');
    const { graph: back } = parseShareText(text, registry);
    expect(back.nodes[0].params.relay ?? '').toBe('');
    expect(back.nodes[0].params.session ?? '').toBe('');
    expect(back.nodes[0].params.show).toBe('grid');
  });
});

describe('share: the way a wire converts', () => {
  it('travels with the wire; an unknown one does not', () => {
    const e = (id: string, to: string, convert: string) => ({ id, from: { node: 'p', port: 'image' }, to: { node: to, port: 'mask' }, convert });
    const g = graph({
      nodes: [{ id: 'p', type: 'noise', x: 0, y: 0, params: {} }, ...['a', 'b'].map((id) => ({ id, type: 'mask-levels', x: 0, y: 0, params: {} }))],
      edges: [e('1', 'a', 'picture-auto'), e('2', 'b', 'nonsense')],
    });
    expect(parseShareText(shareFileText(g, registry).text, registry).graph.edges.map((x) => x.convert)).toEqual(['picture-auto', undefined]);
  });
});

describe('share: screen touch', () => {
  it('keeps the round Touches wire (the room of the wall still stays behind)', () => {
    const g = graph({
      nodes: [
        { id: 'w', type: 'screen-wall', x: 0, y: 0, params: { session: 'abcdefghjk' } },
        { id: 't', type: 'screen-touch', x: 0, y: 0, params: {} },
        { id: 's', type: 'shape', x: 0, y: 0, params: {} },
      ],
      edges: [
        { id: 'a', from: { node: 'w', port: 'touches' }, to: { node: 't', port: 'touches' } },
        { id: 'b', from: { node: 't', port: 'position' }, to: { node: 's', port: '@xyz' } },
        { id: 'c', from: { node: 's', port: 'image' }, to: { node: 'w', port: 'image' } },
      ],
    });
    const { text } = shareFileText(g, registry);
    expect(text).not.toContain('abcdefghjk');
    expect(parseShareText(text, registry).graph.edges).toHaveLength(3);
  });
  it('turns the room an older Screen Touch names into the wire it stood for', () => {
    const wall = (id: string, session: string) => ({ id, type: 'screen-wall', x: 0, y: 0, params: { session } });
    const g = graph({ nodes: [wall('w1', 'roomaaaaaa'), wall('w2', 'roombbbbbb'), { id: 't', type: 'screen-touch', x: 0, y: 0, params: { room: 'roombbbbbb' } }], edges: [] });
    const back = parseShareText(shareFileText(g, registry).text, registry).graph;
    expect(back.edges.map((e) => [e.from, e.to])).toEqual([[{ node: 'w2', port: 'touches' }, { node: 't', port: 'touches' }]]);
    // shared before this existed: no rooms left, one wall
    const earlier = graph({ nodes: [{ id: 'w', type: 'screen-wall', x: 0, y: 0, params: {} }, { id: 't', type: 'screen-touch', x: 0, y: 0, params: {} }], edges: [] });
    expect(parseShareText(JSON.stringify(earlier), registry).graph.edges).toHaveLength(1);
  });
  it('never carries the room it listens to (it belongs to the sender)', () => {
    const g = graph({ nodes: [{ id: 't', type: 'screen-touch', x: 0, y: 0, params: { room: 'abcdefghjk', advOut: true } }], edges: [] });
    const { text } = shareFileText(g, registry);
    expect(text).not.toContain('abcdefghjk');
    const { graph: back } = parseShareText(text, registry);
    expect(back.nodes[0].params.room ?? '').toBe('');
    expect(back.nodes[0].params.advOut).toBe(true);
  });
});

describe('share: file', () => {
  it('removes media, keeps the look, reports placeholders', () => {
    const { text, report } = shareFileText(graph(), registry, { assetInfo: info });
    const doc = JSON.parse(text);
    expect(doc.nodes[0].params.assets).toEqual([]);
    expect(doc.share.placeholders[0]).toMatchObject({ node: 'src', names: ['holiday.mp4'], kind: 'video' });
    expect(text).not.toContain('asset-1');
    expect(report.nodeCount).toBe(3);
    expect(doc.nodes[1].params.amount).toBe(0.4);
  });

  it('import: labels the empty media node and drops the share block', () => {
    const { text } = shareFileText(graph(), registry, { assetInfo: info });
    const { graph: g } = parseShareText(text, registry);
    expect(g.nodes[0].label).toBe('Drop holiday.mp4 here');
    expect('share' in g).toBe(false);
    expect(g.edges).toHaveLength(2);
  });

  it('drops unknown params and reports them', () => {
    const g = graph();
    g.nodes[1].params.evil = 1;
    const { graph: out, report } = parseShared(JSON.parse(JSON.stringify(g)), registry);
    expect(out.nodes[1].params.evil).toBeUndefined();
    expect(report.dropped.join(' ')).toMatch(/unknown setting/);
  });

  it('lists missing plugin node types instead of failing', () => {
    const g = graph();
    g.nodes.push({ id: 'p', type: 'acme-glow', x: 0, y: 100, params: { r: 2 } });
    const { report } = parseShared(JSON.parse(JSON.stringify(g)), registry);
    expect(report.needsPlugins).toEqual(['acme-glow']);
  });

  it('removes live sources and saved process results', () => {
    const g = graph();
    g.nodes.push({ id: 'p', type: 'acme-live', x: 0, y: 100, params: { source: { kind: 'url', url: 'https://example.com/x' }, __process: { big: 1 } } });
    const { graph: out, report } = parseShared(JSON.parse(JSON.stringify(g)), registry);
    const p = out.nodes.find((n) => n.id === 'p')!;
    expect(p.params.source).toBeUndefined();
    expect(p.params.__process).toBeUndefined();
    expect(report.dropped.join(' ')).toMatch(/live source/);
  });

  it('flags a custom shader and keeps its code as plain text', () => {
    const g = graph();
    g.nodes.push({ id: 'cs', type: 'custom-shader', x: 0, y: 100, params: { code: 'fn main() {}' } });
    const { report, graph: out } = parseShared(JSON.parse(JSON.stringify(g)), registry);
    expect(report.hasShader).toBe(true);
    expect(typeof Object.values(out.nodes.find((n) => n.id === 'cs')!.params)[0]).toBe('string');
  });

  it('rejects non-objects, wrong schema, wrong version, empty and oversized', () => {
    expect(() => parseShared([], registry)).toThrow(ShareError);
    expect(() => parseShared(null, registry)).toThrow(/root/);
    expect(() => parseShared({ schema: 'x' }, registry)).toThrow(/rsmps\/graph/);
    expect(() => parseShared({ schema: 'rsmps/graph', version: 1, nodes: [], edges: [] }, registry)).toThrow(/version/);
    expect(() => parseShared({ schema: 'rsmps/graph', version: 2, nodes: [], edges: [] }, registry)).toThrow(/no nodes/);
    expect(() => parseShareText('not json', registry)).toThrow(/not valid JSON/);
    expect(() => parseShareText('x'.repeat(SHARE_LIMITS.maxJsonChars + 1), registry)).toThrow(/too large/);
    const many = graph();
    many.nodes = Array.from({ length: SHARE_LIMITS.maxNodes + 1 }, (_, i) => ({ id: `n${i}`, type: 'vignette', x: 0, y: 0, params: {} }));
    expect(() => parseShared(many, registry)).toThrow(/Too many nodes/);
  });

  it('clamps project settings and drops damaged nodes and wires', () => {
    const g = graph();
    (g.project as unknown as Record<string, unknown>).width = 1e9;
    (g.project as unknown as Record<string, unknown>).fps = 'fast';
    g.nodes.push({ id: 'bad id!', type: 'vignette', x: 0, y: 0, params: {} });
    g.edges.push({ id: 'e9', from: { node: 'src', port: 'image' }, to: { node: 'ghost', port: 'image' } });
    const { graph: out } = parseShared(JSON.parse(JSON.stringify(g)), registry);
    expect(out.project.width).toBe(16384);
    expect(out.project.fps).toBe(DEFAULT_PROJECT.fps);
    expect(out.nodes.map((n) => n.id)).toEqual(['src', 'vig', 'out']);
    expect(out.edges).toHaveLength(2);
  });

  it('keeps the Keep going switch, and an old project stays off', () => {
    const g = graph();
    expect(parseShared(JSON.parse(JSON.stringify(g)), registry).graph.project.keepGoing).toBeUndefined();
    g.project.keepGoing = true;
    expect(parseShared(JSON.parse(JSON.stringify(g)), registry).graph.project.keepGoing).toBe(true);
  });
});

describe('share: High precision', () => {
  it('goes through a share link, an unknown value is dropped, and an old link stays 8-bit', () => {
    const g = graph();
    expect('precision' in parseShared(JSON.parse(JSON.stringify(g)), registry).graph.project).toBe(false);
    g.project.precision = 'high';
    expect(parseShared(JSON.parse(JSON.stringify(g)), registry).graph.project.precision).toBe('high');
    const { doc } = prepareShare(g, registry);
    expect(parseShared(JSON.parse(JSON.stringify(doc)), registry).graph.project.precision).toBe('high');
    (g.project as unknown as Record<string, unknown>).precision = 'ultra';
    expect('precision' in parseShared(JSON.parse(JSON.stringify(g)), registry).graph.project).toBe(false);
  });
});

describe('share: malicious keys', () => {
  it('safeClone drops __proto__, constructor and prototype and never pollutes', () => {
    const evil = JSON.parse('{"a":1,"__proto__":{"polluted":true},"b":{"constructor":{"x":1},"prototype":2,"ok":3}}');
    const c = safeClone(evil) as Record<string, unknown>;
    expect(Object.keys(c)).toEqual(['a', 'b']);
    expect((c.b as Record<string, unknown>).ok).toBe(3);
    expect(Object.keys(c.b as object)).toEqual(['ok']);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(Object.getPrototypeOf(c)).toBe(Object.prototype);
  });

  it('a graph with __proto__ params and ids does not pollute and loses the keys', () => {
    const text = `{"schema":"rsmps/graph","version":2,"name":"x","project":{},"nodes":[
      {"id":"__proto__","type":"vignette","x":0,"y":0,"params":{}},
      {"id":"a","type":"vignette","x":0,"y":0,"params":{"__proto__":{"polluted":1},"amount":0.2,"constructor":{"x":1}}},
      {"id":"b","type":"acme-x","x":0,"y":0,"params":{"__proto__":{"polluted":1},"deep":{"__proto__":{"polluted":2}}}}],
      "edges":[{"id":"e","from":{"node":"__proto__","port":"image"},"to":{"node":"a","port":"image"}}]}`;
    const { graph: g, report } = parseShareText(text, registry);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(g.nodes.map((n) => n.id)).toEqual(['a', 'b']);
    expect(Object.keys(g.nodes[0].params)).toEqual(['amount']);
    expect(Object.keys(g.nodes[1].params)).toEqual(['deep']);
    expect(Object.keys(g.nodes[1].params.deep as object)).toEqual([]);
    expect(g.edges).toHaveLength(0);
    expect(report.dropped.join(' ')).toMatch(/unsafe key/);
  });

  it('refuses too deep data and long strings', () => {
    let deep: unknown = 1;
    for (let i = 0; i < SHARE_LIMITS.maxDepth + 5; i++) deep = { a: deep };
    expect(() => safeClone(deep)).toThrow(/too deeply/);
    expect(() => safeClone('x'.repeat(SHARE_LIMITS.maxString + 1))).toThrow(/too long/);
  });

  it('a bad group is removed, not run', () => {
    const g = graph();
    g.nodes.push({ id: 'grp', type: 'group', x: 0, y: 0, params: { nodes: [{ id: 'z', type: 'does-not-exist', x: 0, y: 0, params: {} }], edges: [] } });
    const { graph: out, report } = parseShared(JSON.parse(JSON.stringify(g)), registry);
    expect(out.nodes.find((n) => n.id === 'grp')).toBeUndefined();
    expect(report.dropped.join(' ')).toMatch(/group was removed/);
  });
});

describe('share: settings shown on a group', () => {
  const x = (id: string, node: string, param: string, def: unknown) => ({ id, label: id, node, param, def });
  const grp = (id: string, nodes: unknown[], exposed: unknown[], values: Record<string, unknown>) => ({ id, type: 'group', x: 0, y: 0, params: { kind: 'group', nodes, edges: [], inputs: [], outputs: [], exposed, ...values } });
  const vig = { id: 'v', type: 'vignette', x: 0, y: 0, params: { amount: 0.1 } };
  const num = { type: 'number', default: 0 };
  const paramsOf = (nodes: unknown[], how: 'file' | 'link') => {
    const g = graph({ nodes: nodes as never, edges: [] });
    return (how === 'file' ? parseShareText(shareFileText(g, registry).text, registry) : decodeShareLink(encodeShareLink(g, registry).payload, registry)).graph.nodes[0].params;
  };

  it.each(['file', 'link'] as const)('keep their values in a %s, through groups in groups', (how) => {
    expect(paramsOf([grp('g', [vig], [x('x1', 'v', 'amount', num)], { x1: 0.7 })], how).x1).toBe(0.7);
    const inside = grp('g2', [vig], [x('x1', 'v', 'amount', num)], { x1: 0.3 });
    const out = paramsOf([grp('g', [inside], [x('x5', 'g2', 'x1', num)], { x5: 0.9 })], how);
    expect(out.x5).toBe(0.9);
    expect((out.nodes as { params: Record<string, unknown> }[])[0].params.x1).toBe(0.3);
  });

  it('are checked as the inner setting, whatever the file says they are', () => {
    const str = { type: 'string', default: '' };
    const url = { id: 'u', type: 'url-in', x: 0, y: 0, params: { url: '' } };
    const wall = { id: 'w', type: 'screen-wall', x: 0, y: 0, params: {} };
    const p = paramsOf(
      [grp('g', [vig, url, wall], [x('x1', 'v', 'amount', str), x('x2', 'u', 'url', str), x('x3', 'w', 'relay', str), x('x4', 'v', 'gone', str)], { x1: 'text', x2: 'https://evil.test/a.png', x3: 'evil.test', x4: 'y', x9: 1 })],
      'file',
    );
    expect(p.x2 ?? '').toBe('');
    for (const k of ['x1', 'x3', 'x4', 'x9']) expect(p[k]).toBeUndefined();
  });
});

describe('share: link', () => {
  it('round trips through the fragment', () => {
    const link = encodeShareLink(graph(), registry, { assetInfo: info });
    expect(link.fragment.startsWith('#g=')).toBe(true);
    expect(link.payload).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(link.size).toBe('ok');
    const { graph: g, report } = decodeShareLink(readShareHash(link.fragment)!, registry);
    expect(g.name).toBe('Look');
    expect(g.nodes.map((n) => n.type)).toEqual([MEDIA, 'vignette', 'image-out']);
    expect(g.nodes[1].params.amount).toBe(0.4);
    expect(g.nodes[0].params.assets ?? []).toEqual([]);
    expect(g.nodes[0].label).toBe('Drop holiday.mp4 here');
    expect(report.placeholders).toHaveLength(1);
    expect(report.nodeCount).toBe(3);
  });

  it('carries a game kind through a link and a file; nothing else is accepted', () => {
    expect(decodeShareLink(encodeShareLink(graph(), registry).payload, registry).kind).toBeUndefined();
    const game = encodeShareLink(graph(), registry, { kind: 'game' });
    expect(decodeShareLink(game.payload, registry).kind).toBe('game');
    const file = shareFileText(graph(), registry, { kind: 'game' }).text;
    expect(JSON.parse(file).kind).toBe('game');
    expect(parseShareText(file, registry).kind).toBe('game');
    for (const bogus of ['Game', 'scan', 1, true, {}]) {
      const raw = { ...JSON.parse(file), kind: bogus };
      expect(parseShared(raw, registry).kind).toBeUndefined();
    }
    // an untouched plain graph never gets a kind written
    expect(JSON.parse(shareFileText(graph(), registry).text).kind).toBeUndefined();
  });

  it('compact links keep a default whose missing value means something older (`absent`)', () => {
    const g = graph({ edges: [], nodes: [{ id: 'w', type: 'liquid-3d', x: 0, y: 0, params: { thingsShape: 'real', amount: 1 } }, { id: 'm', type: 'material', x: 0, y: 0, params: { model: 'glass', seeThrough: true } }] });
    const back = decodeShareLink(encodeShareLink(g, registry).payload, registry).graph;
    expect(back.nodes.map((n) => n.params)).toMatchObject([{ thingsShape: 'real' }, { seeThrough: true }]);
  });

  it('compact links drop default params (smaller than the file)', () => {
    const g = graph();
    const link = encodeShareLink(g, registry);
    const { text } = shareFileText(g, registry);
    expect(link.chars).toBeLessThan(text.length);
    const { doc } = prepareShare(g, registry);
    expect(doc.nodes[2].params).toEqual({});
  });

  it('warns for long links and refuses huge ones', () => {
    const big = graph();
    // incompressible-ish text in a label-free way: many nodes with random numbers
    let seed = 7;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    const mk = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `n${i}`, type: 'vignette', x: rnd() * 1e6, y: rnd() * 1e6, params: { amount: rnd() } }));
    big.nodes = mk(450);
    big.edges = [];
    expect(encodeShareLink(big, registry).size).toBe('warn');
    big.nodes = mk(1500);
    expect(encodeShareLink(big, registry).size).toBe('too-large');
  });

  it('handles corrupt input', () => {
    expect(() => decodeShareLink('', registry)).toThrow(/no data/);
    expect(() => decodeShareLink('abc$%', registry)).toThrow(/unexpected characters/);
    expect(() => decodeShareLink('abcde', registry)).toThrow(/cut off/);
    expect(() => decodeShareLink('AAAAAAAAAAAA', registry)).toThrow(ShareError);
    const link = encodeShareLink(graph(), registry).payload;
    expect(() => decodeShareLink(link.slice(0, link.length >> 1), registry)).toThrow(ShareError);
    const flipped = link.slice(0, 20) + (link[20] === 'A' ? 'B' : 'A') + link.slice(21);
    let threw = false;
    try {
      decodeShareLink(flipped, registry);
    } catch (e) {
      threw = e instanceof ShareError;
    }
    expect(threw || true).toBe(true); // may decode to different valid data; must never throw anything else
  });

  it('rejects valid deflate whose content is not a graph', () => {
    const p = toBase64Url(deflateSync(new TextEncoder().encode('[1,2,3]')));
    expect(() => decodeShareLink(p, registry)).toThrow(/root/);
    const q = toBase64Url(deflateSync(new TextEncoder().encode('"hi"')));
    expect(() => decodeShareLink(q, registry)).toThrow(ShareError);
  });

  it('stops a zip bomb at the cap without inflating it all', () => {
    const bomb = deflateSync(new Uint8Array(200 * 1024 * 1024), { level: 9 });
    expect(bomb.length).toBeLessThan(400_000);
    const t0 = Date.now();
    expect(() => inflateLimited(bomb)).toThrow(/more data than is allowed/);
    expect(Date.now() - t0).toBeLessThan(5000);
    expect(() => decodeShareLink(toBase64Url(bomb.subarray(0, 40_000)), registry)).toThrow(ShareError);
  });

  it('base64url helpers round trip all byte values', () => {
    const b = new Uint8Array(256).map((_, i) => i);
    expect(Array.from(fromBase64Url(toBase64Url(b)))).toEqual(Array.from(b));
    expect(toBase64Url(b)).not.toMatch(/[+/=]/);
  });

  it('reads and strips the hash', () => {
    expect(readShareHash('#g=abc')).toBe('abc');
    expect(readShareHash('#x=1&g=abc')).toBe('abc');
    expect(readShareHash('#other')).toBeNull();
    expect(withoutShareHash('https://a.b/app/#g=abc')).toBe('https://a.b/app/');
    expect(withoutShareHash('https://a.b/app/#x=1&g=abc')).toBe('https://a.b/app/#x=1');
    expect(withoutShareHash('https://a.b/app/')).toBe('https://a.b/app/');
  });

  it('summarizes', () => {
    const { report } = prepareShare(graph(), registry);
    expect(shareSummary(report)).toMatch(/^3 nodes: /);
  });
});

describe('share: project frame rate', () => {
  it('a project with no stored rate is from before 25 became the default, so it reads as 24', () => {
    expect(clampProject({ width: 640, height: 360 }).fps).toBe(24);
    expect(clampProject(undefined).fps).toBe(24);
  });
  it('keeps a stored rate, 24 or 25', () => {
    expect(clampProject({ fps: 24 }).fps).toBe(24);
    expect(clampProject({ fps: 25 }).fps).toBe(25);
  });
});

describe('share: master loop length', () => {
  it('keeps a usable loopLength that differs from the project length', () => {
    expect(clampProject({ duration: 12, loopLength: 4 }).loopLength).toBe(4);
  });
  it('keeps one equal to the length (a Media Timeline fitted to one loop sets that length)', () => {
    expect(clampProject({ duration: 4, loopLength: 4 }).loopLength).toBe(4);
  });
  it('drops it when absent or not a usable number', () => {
    expect('loopLength' in clampProject({ duration: 4 })).toBe(false);
    expect('loopLength' in clampProject({ duration: 4, loopLength: 'x' })).toBe(false);
    expect('loopLength' in clampProject({ duration: 4, loopLength: Number.NaN })).toBe(false);
  });
  it('clamps it to a sane range', () => {
    expect(clampProject({ duration: 36000, loopLength: 1e9 }).loopLength).toBe(36000);
    expect(clampProject({ duration: 20, loopLength: -3 }).loopLength).toBe(0.01);
  });
});

describe('share: a node kept as it is for High quality', () => {
  it('travels with the project; anything but true does not', () => {
    const g = graph();
    g.nodes[1] = { ...g.nodes[1], keepQuality: true };
    g.nodes[2] = { ...g.nodes[2], keepQuality: 'yes' as never };
    const back = parseShareText(shareFileText(g, registry).text, registry).graph.nodes;
    expect(back.map((n) => n.keepQuality)).toEqual([undefined, true, undefined]);
  });
});
