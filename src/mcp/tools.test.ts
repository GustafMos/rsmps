import { describe, expect, it } from 'vitest';
import { createRegistry } from '../cli/nodes';
import { decodeShareLink, readShareHash } from '../io/share';
import { buildGraph, checkGraph, compile, describeNode, editGraph, findNodes, formatResult, getLook, graphToSpec, listLooks, type BuildSuccess, type ToolCtx } from './tools';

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
    // presets start from a stand-in picture (so the look shows at once); footage looks still ask for media
    const look = getLook(ctx, { id: 'pixel-crt' });
    if ('error' in look) throw new Error(look.error);
    expect(look.spec.nodes.some((n) => n.type === 'media-in')).toBe(false);
    expect(look.spec.nodes.some((n) => n.type === 'gradient')).toBe(true);
    const r = ok(buildGraph(ctx, look.spec));
    expect(r.media_to_drop).toHaveLength(0);
    expect(r.link.startsWith('https://example.test/app/#g=')).toBe(true);
    const footage = getLook(ctx, { id: 'regions-different-effects' });
    if ('error' in footage) throw new Error(footage.error);
    expect(ok(buildGraph(ctx, footage.spec)).media_to_drop.length).toBeGreaterThan(0);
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

describe('Screen Wall touches go round', () => {
  const nodes = [
    { id: 'pic', type: 'noise' },
    { id: 'touch', type: 'screen-touch' },
    { id: 'ring', type: 'shape' },
    { id: 'over', type: 'stack' },
    { id: 'wall', type: 'screen-wall' },
    { id: 'out', type: 'image-out' },
  ];
  const wires = ['pic.image -> over.images', 'ring.image -> over.images', 'touch.position -> ring.@xyz', 'over.image -> wall.image', 'wall.image -> out.image', 'wall.touches -> touch.touches'];
  it('accepts the loop through Touches', () => {
    expect(ok(buildGraph(ctx, { name: 'Touch', nodes, wires })).graph.edges).toHaveLength(wires.length);
  });
  it('still refuses the loop through the picture', () => {
    const r = buildGraph(ctx, { name: 'Touch', nodes, wires: [...wires, 'wall.image -> touch.picture'] });
    expect(r.ok).toBe(false);
    expect(r.ok ? '' : r.errors.join()).toMatch(/loop/);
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

describe('games, advanced settings, curves and project settings', () => {
  const linkKind = (link: string) => decodeShareLink(readShareHash(link.slice(link.indexOf('#')))!, registry).kind;
  it('keeps kind "game" from build_graph through the link to check_graph and edit_graph', () => {
    const r = ok(buildGraph(ctx, { ...VHS, kind: 'game' }));
    expect(r.spec.kind).toBe('game');
    expect(linkKind(r.link)).toBe('game');
    const c = ok(checkGraph(ctx, { graph: r.link }));
    expect(c.spec.kind).toBe('game');
    expect(linkKind(c.link)).toBe('game');
    const e = ok(editGraph(ctx, { graph: r.link, changes: { set_label: { tape: 'Old tape' } } }));
    expect(linkKind(e.link)).toBe('game');
    expect(linkKind(ok(buildGraph(ctx, VHS)).link)).toBeUndefined();
    expect(buildGraph(ctx, { ...VHS, kind: 'scan' as never }).ok).toBe(false);
  });
  it('shows game looks as games', () => {
    const game = listLooks(ctx).looks.find((l) => l.kind === 'game');
    expect(game).toBeDefined();
    const look = getLook(ctx, { id: game!.id });
    expect('spec' in look && look.spec.kind).toBe('game');
  });
  it('lists looks that cannot be used here instead of hiding them', () => {
    expect(listLooks(ctx).not_available_here.map((x) => x.id)).toContain('falling-shapes');
  });
  it('marks advanced settings and ticks the box when one is changed', () => {
    const d = describeNode(ctx, { type: 'character-3d' }) as Record<string, any>;
    expect(d.params.scale.advanced).toBe(true);
    expect(d.params.scale.group).toBe('Built-in camera');
    expect(d.note).toMatch(/Advanced settings/);
    const r = ok(buildGraph(ctx, { nodes: [{ id: 'c', type: 'character-3d', params: { scale: 3.4 } }, { id: 'out', type: 'image-out' }], wires: ['c.image -> out.image'] }));
    expect(r.graph.nodes.find((n) => n.id === 'c')!.showAdvanced).toBe(true);
    const plain = ok(buildGraph(ctx, { nodes: [{ id: 'c', type: 'character-3d', params: { scale: 0.85 } }, { id: 'out', type: 'image-out' }], wires: ['c.image -> out.image'] }));
    expect(plain.graph.nodes.find((n) => n.id === 'c')!.showAdvanced).toBeUndefined();
  });
  it('describes every input and output in plain words', () => {
    const d = describeNode(ctx, { type: 'blur' }) as Record<string, any>;
    expect(d.inputs.image.means).toMatch(/picture/);
    expect(d.outputs.image.means).toMatch(/picture/);
    const f = findNodes(ctx, { query: '' });
    expect('wire_types' in f && f.wire_types!.length).toBeGreaterThan(10);
  });
  it('checks curves', () => {
    const curveNode = registry.list().find((n) => Object.values(n.params).some((p) => (p as { type: string }).type === 'curve'))!;
    const key = Object.entries(curveNode.params).find(([, p]) => (p as { type: string }).type === 'curve')![0];
    const build = (v: unknown) => compile(ctx, { nodes: [{ id: 'x', type: curveNode.id, params: { [key]: v } }], wires: [] });
    const errs = (v: unknown) => (build(v).ok ? [] : (build(v) as { errors: string[] }).errors.filter((e) => e.includes(`"${key}"`)));
    expect(errs({ keys: [{ t: 0, v: 0, interp: 'smooth' }, { t: 1, v: 1, interp: 'bezier', out: [0.1, 0] }] })).toEqual([]);
    expect(errs({ keys: [] }).length).toBe(1);
    expect(errs('nope').length).toBe(1);
    expect(errs({ keys: [{ t: 2, v: 0, interp: 'linear' }] }).join()).toMatch(/0 to 1/);
    expect(errs({ keys: [{ t: 0, v: 0, interp: 'wobble' }] }).join()).toMatch(/interp/);
    expect((describeNode(ctx, { type: curveNode.id }) as Record<string, any>).params[key].format).toMatch(/keys/);
  });
  it('accepts lengthMode and loops and gives them back', () => {
    const r = ok(buildGraph(ctx, { ...VHS, project: { lengthMode: 'absolute', loops: 3 } }));
    expect(r.graph.project.lengthMode).toBe('absolute');
    expect(r.graph.project.loops).toBe(3);
    expect(r.spec.project).toMatchObject({ lengthMode: 'absolute', loops: 3 });
    const again = ok(checkGraph(ctx, { graph: r.link }));
    expect(again.spec.project).toMatchObject({ lengthMode: 'absolute', loops: 3 });
    expect(buildGraph(ctx, { ...VHS, project: { loops: 0 } }).ok).toBe(false);
    expect(buildGraph(ctx, { ...VHS, project: { loops: 2.5 } }).ok).toBe(false);
    expect(buildGraph(ctx, { ...VHS, project: { lengthMode: 'big' as never } }).ok).toBe(false);
  });
  it('face-capture-avatar can be rebuilt (its frame values are in range)', () => {
    expect(listLooks(ctx).looks.map((l) => l.id)).toContain('face-capture-avatar');
  });
  it('reports the same version as package.json', async () => {
    const { createMcpServer } = await import('./server');
    const pkg = (await import('../../package.json')).default;
    const s = createMcpServer(registry, { appUrl: 'https://example.test/', allowFiles: false });
    const v = (s.server as unknown as { _serverInfo: { version: string } })._serverInfo.version;
    expect(v).toBe(pkg.version);
  });
});

describe('handbook tool', () => {
  it('returns a node page, a wire page, the index and search results', async () => {
    const { handbookTool } = await import('./handbook-tool');
    const node = handbookTool(ctx, { page: 'bloom' }) as { text: string };
    expect(node.text).toMatch(/^# /);
    expect(node.text).toMatch(/## Settings/);
    expect(node.text).toMatch(/## Wires in/);
    expect((handbookTool(ctx, { page: 'node/bloom' }) as { text: string }).text).toBe(node.text);
    const wire = handbookTool(ctx, { page: 'image' }) as { text: string };
    expect(wire.text).toMatch(/Wire type/);
    expect((handbookTool(ctx, {}) as { text: string }).text).toMatch(/Node handbook/);
    expect((handbookTool(ctx, { query: 'glow' }) as { text: string }).text).toMatch(/node\/bloom/);
    expect(handbookTool(ctx, { page: 'zzzz-nothing' })).toHaveProperty('error');
  });
});

describe('check_model tool and recipes', () => {
  it('measures recipe parts and gives a PNG when asked', async () => {
    const { checkModelTool, CHECK_MODEL_DESCRIPTION } = await import('./model-tool');
    const r = await checkModelTool({ parts: { lens: 'slab (ellipse 48 40) 2', ring: 'slab (ellipse 54 46) 4 | cut (slab (ellipse 50 42) 8)' }, gaps: [['lens', 'ring']], preview: 'iso', size: 96 });
    expect(r.ok).toBe(true);
    expect(r.text).toMatch(/^lens \(blue\): 48x40x2 .*\nring \(orange\): .*\nlens~ring: gap \d/);
    expect([...r.png!.slice(1, 4)]).toEqual([80, 78, 71]);
    expect(CHECK_MODEL_DESCRIPTION.length / 4).toBeLessThan(130);
  });
  it('serves the language through the handbook', async () => {
    const { handbookTool } = await import('./handbook-tool');
    expect((handbookTool(ctx, { page: 'recipe' }) as { text: string }).text).toMatch(/^MODEL RECIPE/);
  });
  it('build_graph takes a recipe on 3D Modeler nodes wired into a 3D Scene', () => {
    const part = (id: string, recipe: string) => ({ id, type: 'modeler-3d', params: { startShape: 'recipe', recipe, rotX: 0, rotY: 0, objectScale: 1 } });
    const r = buildGraph(ctx, {
      name: 'Glasses',
      nodes: [part('frame', 'slab (rrect 3 1 0.3) 0.1'), part('lens', 'slab (ellipse 1 0.8) 0.05'), { id: 'glass', type: 'material' }, { id: 'scene', type: 'scene-3d' }, { id: 'out', type: 'image-out' }],
      wires: ['glass.material -> lens.material', 'frame.model -> scene.models', 'lens.model -> scene.models', 'scene.image -> out.image'],
    });
    const made = ok(r);
    const lens = made.graph.nodes.find((n) => n.params.recipe === 'slab (ellipse 1 0.8) 0.05')!;
    expect(lens.params.startShape).toBe('recipe');
  });
});
