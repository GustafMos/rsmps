import { describe, expect, it } from 'vitest';
import { Registry } from '../engine/define';
import { registerBuiltins } from '../engine/nodes';
import type { GraphDoc, NodeInstance } from '../engine/types';
import { DEFAULT_PROJECT } from '../engine/types';
import { describeHeld, holdRemoteInGroup, holdRemoteNodes, hostOf, releaseHeld } from './remote-hold';
import { parseShared } from './share';
import { OPEN_FILE_MAX_BYTES, parseProjectText } from './projects';

const registry = new Registry();
registerBuiltins(registry);

const node = (id: string, type: string, params: Record<string, unknown> = {}, extra: Partial<NodeInstance> = {}): NodeInstance => ({ id, type, x: 0, y: 0, params, ...extra });
const doc = (nodes: NodeInstance[]): GraphDoc => ({ schema: 'rsmps/graph', version: 2, name: 't', project: { ...DEFAULT_PROJECT }, nodes, edges: [] });

describe('hostOf', () => {
  it('reads host names and ignores non-addresses', () => {
    expect(hostOf('https://example.com/a.png')).toBe('example.com');
    expect(hostOf('example.com/x')).toBe('example.com/x');
    expect(hostOf('body { zoom: 1.2 }')).toBeNull();
    expect(hostOf('@import url(https://evil.test/x.css);')).toBe('evil.test');
    expect(hostOf('')).toBeNull();
  });
});

describe('remote hold', () => {
  it('a web address set on a group for a node inside it counts', () => {
    const x = { id: 'x1', label: 'Address', node: 'u', param: 'url', def: { type: 'string', default: '' } };
    const { graph, held } = holdRemoteNodes(doc([node('g', 'group', { kind: 'group', nodes: [node('u', 'url-in', { url: '' })], edges: [], inputs: [], outputs: [], exposed: [x], x1: 'https://example.com/a.png' })]), registry);
    expect(held).toMatchObject([{ id: 'g', host: 'example.com' }]);
    expect(graph.nodes[0].bypass).toBe(true);
  });

  const g = doc([
    node('a', 'url-in', { url: 'https://example.com/a.png' }),
    node('b', 'webpage-in', { url: 'https://alerts.site.com/x' }),
    node('c', 'url-in', { url: '' }),
    node('d', 'url-in', { url: 'https://off.test/' }, { bypass: true }),
    node('e', 'crowd-cameras', {}),
  ]);
  it('switches off only nodes that would load, and lists them', () => {
    const { graph, held } = holdRemoteNodes(g, registry);
    expect(held.map((h) => h.id)).toEqual(['a', 'b', 'e']);
    expect(describeHeld(held)).toContain('example.com');
    expect(graph.nodes.map((n) => !!n.bypass)).toEqual([true, true, false, true, true]);
  });
  it('a Screen Wall node (it reaches a relay) is switched off like Crowd Cameras', () => {
    const r = holdRemoteNodes(doc([node('w', 'screen-wall', { relay: 'https://rsmps-crowd.someone.workers.dev' }), node('w2', 'screen-wall', {})]), registry);
    expect(r.held.map((h) => h.id)).toEqual(['w', 'w2']);
    expect(r.held[0].host).toBe('rsmps-crowd.someone.workers.dev');
    expect(r.graph.nodes.every((n) => n.bypass)).toBe(true);
  });
  it('leaves a project without such nodes untouched', () => {
    const plain = doc([node('x', 'url-in', {})]);
    const r = holdRemoteNodes(plain, registry);
    expect(r.held).toEqual([]);
    expect(r.graph).toBe(plain);
  });
  it('release switches on exactly the held nodes (also inside groups)', () => {
    const grp = node('g1', 'group', { nodes: [node('in', 'url-in', { url: 'https://x.test/' }), node('keep', 'url-in', {}, { bypass: true })], edges: [] });
    const { graph, held } = holdRemoteNodes(doc([grp, node('a', 'url-in', { url: 'https://example.com/' })]), registry);
    expect(held.map((h) => h.path.join('/') + ':' + h.id).sort()).toEqual([':a', 'g1:in']);
    const back = releaseHeld(graph, held);
    const inner = (back.nodes[0].params.nodes as NodeInstance[]);
    expect(inner[0].bypass).toBeUndefined();
    expect(inner[1].bypass).toBe(true);
    expect(back.nodes[1].bypass).toBeUndefined();
  });
  it('holds nodes of a saved group node', () => {
    const r = holdRemoteInGroup({ nodes: [node('in', 'url-in', { url: 'https://x.test/' })], edges: [] }, registry);
    expect(r.held).toHaveLength(1);
    expect((r.params.nodes as NodeInstance[])[0].bypass).toBe(true);
  });
});

describe('shared look blanks web addresses', () => {
  it('url-in and webpage-in addresses are removed and counted', () => {
    const g = doc([node('a', 'url-in', { url: 'https://example.com/a.png' }), node('b', 'webpage-in', { url: 'https://a.test/', css: '@import url(https://e.test/x.css);' })]);
    const { graph, report } = parseShared(JSON.parse(JSON.stringify(g)), registry);
    for (const n of graph.nodes) for (const v of Object.values(n.params)) expect(String(v)).not.toMatch(/https?:/);
    expect(report.dropped.join(' ')).toMatch(/3 live sources/);
  });
});

describe('opening a project file', () => {
  const base = { schema: 'rsmps/graph', version: 2, name: 'x', nodes: [], edges: [] };
  it('keeps a plain wire conversion id and drops anything else', () => {
    const e = (id: string, convert: unknown) => ({ id, from: { node: 'a', port: 'o' }, to: { node: 'b', port: 'i' }, convert });
    const g = parseProjectText(JSON.stringify({ ...base, edges: [e('1', 'average-color'), e('2', 'Bad Id!'), e('3', 5)] }));
    expect(g.edges[0].convert).toBe('average-color');
    expect('convert' in g.edges[1]).toBe(false);
    expect('convert' in g.edges[2]).toBe(false);
  });
  it('clamps the project settings', () => {
    const g = parseProjectText(JSON.stringify({ ...base, project: { width: 1e9, height: -5, fps: 1e9, duration: 1e12 } }));
    expect(g.project.width).toBe(16384);
    expect(g.project.height).toBe(1);
    expect(g.project.fps).toBe(240);
    expect(g.project.duration).toBe(36000);
  });
  it('drops banned keys', () => {
    const g = parseProjectText('{"schema":"rsmps/graph","version":2,"nodes":[{"id":"a","type":"t","x":0,"y":0,"params":{"__proto__":{"bad":1},"ok":2}}],"edges":[]}');
    const p = g.nodes[0].params as Record<string, unknown>;
    expect(Object.getPrototypeOf(p)).toBe(Object.prototype);
    expect((p as { bad?: number }).bad).toBeUndefined();
    expect(p.ok).toBe(2);
  });
  it('refuses a huge file text and too many nodes', () => {
    expect(() => parseProjectText('x'.repeat(OPEN_FILE_MAX_BYTES + 1))).toThrow(/too large/);
    const nodes = Array.from({ length: 1501 }, (_, i) => node('n' + i, 'url-in'));
    expect(() => parseProjectText(JSON.stringify({ ...base, nodes }))).toThrow(/too many nodes/);
  });
  it('keeps a normal project as it was', () => {
    const g = parseProjectText(JSON.stringify({ ...base, nodes: [node('a', 'url-in', { url: 'https://example.com/' })], project: { ...DEFAULT_PROJECT, workMode: 'live' } }));
    expect(g.nodes[0].params.url).toBe('https://example.com/');
    expect(g.project.workMode).toBe('live');
  });
});
