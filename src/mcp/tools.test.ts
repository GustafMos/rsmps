import { describe, expect, it } from 'vitest';
import { createRegistry } from '../cli/nodes';
import { decodeShareLink, readShareHash } from '../io/share';
import { buildGraph, checkGraph, describeNode, editGraph, findNodes, formatResult, getLook, graphToSpec, listLooks, type BuildSuccess, type ToolCtx } from './tools';

const registry = createRegistry();
const ctx: ToolCtx = { registry, appUrl: 'https://example.test/app/' };

const VHS = {
  name: 'Worn tape',
  nodes: [
    { id: 'clip', type: 'media-in' },
    { id: 'tape', type: 'analog-video', params: { preset: 'vhs' } },
    { id: 'glow', type: 'bloom' },
    { id: 'out', type: 'image-out' },
  ],
  wires: ['clip.image -> tape.image', 'tape.image -> glow.image', 'glow.image -> out.image'],
};

function ok(r: ReturnType<typeof buildGraph>): BuildSuccess {
  if (!r.ok) throw new Error(r.errors.join('\n'));
  return r;
}

describe('find_nodes / describe_node', () => {
  it('finds nodes by what they do', () => {
    const r = findNodes(ctx, { query: 'glow' });
    expect('results' in r && r.results.length).toBeGreaterThan(0);
    if ('results' in r) {
      expect(r.results.length).toBeLessThanOrEqual(15);
      expect(r.results.map((x) => x.type)).toContain('bloom');
      expect(Object.keys(r.results[0]).sort()).toEqual(['category', 'description', 'title', 'type']);
    }
  });
  it('filters by category and rejects unknown ones', () => {
    const r = findNodes(ctx, { query: 'blur', category: 'filter' });
    expect('results' in r && r.results.every((x) => x.category === 'filter')).toBe(true);
    expect(findNodes(ctx, { query: 'blur', category: 'nope' })).toHaveProperty('error');
  });
  it('describes sockets, settings with ranges and the guide', () => {
    const d = describeNode(ctx, { type: 'pixelate' }) as Record<string, any>;
    expect(d.type).toBe('pixelate');
    expect(d.inputs.image.type).toBe('image');
    expect(d.outputs.image.type).toBe('image');
    expect(Object.keys(d.params).length).toBeGreaterThan(0);
    const num = Object.values(d.params).find((p: any) => p.type === 'number' && p.max !== undefined) as any;
    expect(num.default).toBeDefined();
    const mi = describeNode(ctx, { type: 'media-in' }) as Record<string, any>;
    expect(mi.params.assets.note).toMatch(/drops media/);
  });
  it('suggests close names for an unknown type', () => {
    const d = describeNode(ctx, { type: 'blurr' }) as { error: string };
    expect(d.error).toMatch(/Did you mean/);
    expect(d.error).toContain('"blur"');
  });
});

describe('looks', () => {
  it('lists the ready-made looks', () => {
    const { looks } = listLooks(ctx);
    expect(looks.length).toBeGreaterThan(5);
    expect(looks.find((l) => l.id === 'pixel-crt')?.needs).toMatch(/picture/);
  });
  it('gives a preset-based look as a spec that builds again', () => {
    const look = getLook(ctx, { id: 'pixel-crt' });
    if ('error' in look) throw new Error(look.error);
    expect(look.spec.nodes.some((n) => n.type === 'media-in')).toBe(true);
    const r = ok(buildGraph(ctx, look.spec));
    expect(r.media_to_drop).toHaveLength(1);
    expect(r.link.startsWith('https://example.test/app/#g=')).toBe(true);
  });
  it('rebuilds every look without errors', () => {
    for (const l of listLooks(ctx).looks) {
      const look = getLook(ctx, { id: l.id });
      if ('error' in look) throw new Error(look.error);
      const r = buildGraph(ctx, look.spec);
      expect(r.ok, `${l.id}: ${r.ok ? '' : r.errors.join(' | ')}`).toBe(true);
    }
  });
  it('knows when a look does not exist', () => {
    expect(getLook(ctx, { id: 'vhs' })).toHaveProperty('error');
  });
});

describe('build_graph', () => {
  it('builds a link that decodes back to the same nodes, wires and settings', () => {
    const r = ok(buildGraph(ctx, VHS));
    const payload = readShareHash(r.link.slice(r.link.indexOf('#')))!;
    const { graph } = decodeShareLink(payload, registry);
    expect(graph.name).toBe('Worn tape');
    expect(graph.nodes.map((n) => [n.id, n.type])).toEqual(VHS.nodes.map((n) => [n.id, n.type]));
    expect(graph.nodes.find((n) => n.id === 'tape')!.params.preset).toBe('vhs');
    expect(graph.edges.map((e) => `${e.from.node}.${e.from.port} -> ${e.to.node}.${e.to.port}`)).toEqual(VHS.wires);
    // readable names in the app
    expect(graph.nodes.find((n) => n.id === 'clip')!.label).toBe('Drop your media here');
    expect(graph.nodes.find((n) => n.id === 'tape')!.label).toBe('Tape');
    // the spec we return describes the same graph
    expect(r.spec.wires).toEqual(VHS.wires);
  });
  it('lays nodes out left to right without overlaps', () => {
    const r = ok(buildGraph(ctx, { nodes: [{ id: 'a', type: 'media-in' }, { id: 'b', type: 'blur' }, { id: 'c', type: 'grain' }, { id: 'mix', type: 'stack' }, { id: 'out', type: 'image-out' }], wires: ['a.image -> b.image', 'a.image -> c.image', 'b.image -> mix.images', 'c.image -> mix.images', 'mix.image -> out.image'] }));
    const xs = r.graph.nodes.map((n) => n.x);
    expect(r.graph.nodes.find((n) => n.id === 'a')!.x).toBeLessThan(r.graph.nodes.find((n) => n.id === 'out')!.x);
    const seen = new Set(r.graph.nodes.map((n) => `${n.x},${n.y}`));
    expect(seen.size).toBe(r.graph.nodes.length);
    expect(Math.max(...xs)).toBeGreaterThan(0);
    const b = r.graph.nodes.find((n) => n.id === 'b')!;
    const c = r.graph.nodes.find((n) => n.id === 'c')!;
    expect(Math.abs(b.y - c.y)).toBeGreaterThan(100);
  });
  it('summarizes each node and lists the media to drop', () => {
    const r = ok(buildGraph(ctx, VHS));
    expect(r.nodes).toHaveLength(4);
    expect(r.nodes.every((n) => n.summary.length > 0)).toBe(true);
    expect(r.media_to_drop).toEqual([expect.objectContaining({ node: 'clip', kind: 'image-video' })]);
    expect(formatResult(r)).toContain(r.link);
  });
  it('collects every problem at once', () => {
    const r = buildGraph(ctx, {
      nodes: [
        { id: 'src', type: 'media-in' },
        { id: 'b', type: 'blurr' },
        { id: 'p', type: 'pixelate', params: { sise: 4 } },
        { id: 'g', type: 'grain', params: { amount: 99 } },
        { id: 'e', type: 'bloom', params: {} },
      ],
      wires: ['src.image -> p.image', 'src.imag -> g.image', 'nope.image -> g.image', 'src.image -> g.nothing', 'src.audio -> e.image', 'p -> p'],
    });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    const all = r.errors.join('\n');
    expect(all).toMatch(/no node type "blurr".*"blur"/);
    expect(all).toMatch(/no setting "sise"/);
    expect(all).toMatch(/outside the allowed range/);
    expect(all).toMatch(/no output "imag".*Its outputs: image, audio/);
    expect(all).toMatch(/no node with id "nope"/);
    expect(all).toMatch(/no input "nothing"/);
    expect(all).toMatch(/Cannot connect audio to image/);
    expect(all).toMatch(/loop/);
    expect(all).toMatch(/There is no Output node/);
    expect(r.errors.length).toBeGreaterThanOrEqual(8);
  });
  it('reports an invalid choice and an unwired required input', () => {
    const r = buildGraph(ctx, { nodes: [{ id: 'src', type: 'media-in' }, { id: 'a', type: 'analog-video', params: { preset: 'betamax' } }, { id: 'out', type: 'image-out' }], wires: ['src.image -> out.image'] });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.errors.join('\n')).toMatch(/"betamax" is not one of/);
    expect(r.errors.join('\n')).toMatch(/Node "a" \(analog-video\) needs something wired into its "image"/);
  });
  it('refuses a second wire into a single input', () => {
    const r = buildGraph(ctx, { nodes: [{ id: 'a', type: 'media-in' }, { id: 'b', type: 'media-in' }, { id: 'x', type: 'blur' }, { id: 'out', type: 'image-out' }], wires: ['a.image -> x.image', 'b.image -> x.image', 'x.image -> out.image'] });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.join('\n')).toMatch(/already has a wire/);
  });
  it('warns about nodes that feed nothing', () => {
    const r = ok(buildGraph(ctx, { nodes: [...VHS.nodes, { id: 'spare', type: 'grain' }], wires: [...VHS.wires, 'clip.image -> spare.image'] }));
    expect(r.warnings.join('\n')).toMatch(/"spare" does not feed any Output/);
  });
});

describe('edit_graph / check_graph', () => {
  it('edits a graph given as a link', () => {
    const first = ok(buildGraph(ctx, VHS));
    const r = ok(editGraph(ctx, { graph: first.link, changes: { add_nodes: [{ id: 'grain', type: 'grain' }], remove_wires: ['glow.image -> out.image'], add_wires: ['glow.image -> grain.image', 'grain.image -> out.image'], set_params: { tape: { preset: 'wornVhs' } } } }));
    expect(r.nodes.map((n) => n.id)).toEqual(['clip', 'tape', 'glow', 'out', 'grain']);
    expect(r.spec.wires).toContain('grain.image -> out.image');
    expect(r.spec.wires).not.toContain('glow.image -> out.image');
    const payload = readShareHash(r.link.slice(r.link.indexOf('#')))!;
    expect(decodeShareLink(payload, registry).graph.nodes).toHaveLength(5);
  });
  it('removes a node together with its wires, and a plain bad edit says why', () => {
    const first = ok(buildGraph(ctx, VHS));
    const gone = editGraph(ctx, { graph: first.link, changes: { remove_nodes: ['glow'] } });
    expect(gone.ok).toBe(false); // Output lost its wire: nothing is healed behind the person's back
    if (!gone.ok) expect(gone.errors.join('\n')).toMatch(/Output node "out" has nothing wired/);
    const bad = editGraph(ctx, { graph: first.link, changes: { set_params: { nobody: { x: 1 } }, remove_wires: ['clip.image -> out.image'] } });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.errors.length).toBe(2);
  });
  it('edits a spec and null puts a setting back to its default', () => {
    const r = ok(editGraph(ctx, { graph: VHS, changes: { set_params: { tape: { preset: null } } } }));
    expect(r.spec.nodes.find((n) => n.id === 'tape')!.params).toBeUndefined();
  });
  it('checks a graph without changing it and rejects non-links', () => {
    const first = ok(buildGraph(ctx, VHS));
    const c = checkGraph(ctx, { graph: first.link });
    expect(c.ok).toBe(true);
    expect(checkGraph(ctx, { graph: 'https://example.test/#hello' }).ok).toBe(false);
    expect(checkGraph(ctx, { graph: 'hello' }).ok).toBe(false);
  });
  it('round trips spec -> link -> spec', () => {
    const first = ok(buildGraph(ctx, VHS));
    const again = ok(checkGraph(ctx, { graph: first.link }));
    expect(again.spec).toEqual(first.spec);
    expect(graphToSpec(first.graph, registry).nodes.map((n) => n.id)).toEqual(['clip', 'tape', 'glow', 'out']);
  });
});
