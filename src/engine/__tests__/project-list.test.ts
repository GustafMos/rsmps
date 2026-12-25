/**
 * The Projects wire in the engine (`NodeDef.projects`): the list's settings win, a setting's own wire wins over them, and the
 * engine resolves the same settings as `inlineProjects` writes for code that reads a graph without running it.
 */
import { describe, expect, it } from 'vitest';
import { Registry, validateDef } from '../define';
import { inlineProjects } from '../lib/project-list-inline';
import { registerBuiltins } from '../nodes';
import { harness } from '../testing';
import type { AnyNodeDef, GraphDoc } from '../types';

const registry = new Registry();
registerBuiltins(registry);
const takers = registry.list().filter((d) => d.projects);

let seen: Record<string, unknown> = {};
/** The real node, but it only notes the settings it was given. */
const probe = (d: AnyNodeDef): AnyNodeDef => ({
  ...d,
  id: `${d.id}-probe`,
  keepsState: false,
  outputs: { n: { type: 'number' } },
  optionalOutputs: [],
  previewOutput: undefined,
  render: (ctx) => {
    seen = { ...ctx.params };
    return { n: 1 };
  },
});

const T = { timeout: 180_000 };
const item = (title: string, count: number) => ({ title, line: 'l', text: '', links: [], video: '', still: 0, tags: 'a, b', count });
const items = [item('One', 2), item('Two', 1)];
type N = [id: string, type: string, params?: Record<string, unknown>];
type E = [from: string, fromPort: string, to: string, toPort: string];
const mk = (nodes: N[], edges: E[]): GraphDoc => ({
  schema: 'rsmps/graph',
  version: 2,
  name: 't',
  project: { width: 32, height: 32, fps: 10, loop: false, duration: 2 },
  nodes: nodes.map(([id, type, params], i) => ({ id, type, x: i * 100, y: 0, params: params ?? {} })),
  edges: edges.map(([a, ap, b, bp], i) => ({ id: `e${i}`, from: { node: a, port: ap }, to: { node: b, port: bp } })),
}) as GraphDoc;
const WIRE: E = ['l', 'projects', 'w', 'list'];

describe('the Projects wire', () => {
  it('is taken by these nodes, each with a `list` input', () => {
    expect(takers.map((d) => d.id).sort()).toEqual(['disc-gallery', 'endless-road', 'flower-net', 'free-fall', 'media-pick', 'page-input', 'picture-column', 'subject-point', 'tv-wall']);
    for (const d of takers) expect(validateDef(d), d.id).toEqual([]);
    expect(validateDef({ ...takers[0], inputs: {} } as AnyNodeDef).join()).toContain('needs an input');
  });

  it('gives the same settings in the engine as inlined, for every node that takes it', T, async () => {
    const t = await harness(takers.map(probe));
    for (const d of takers) {
      for (const pictures of [['a', 'b', 'c'], []]) {
        const own = { pictures: ['keep'], assets: ['keep'] };
        const type = `${d.id}-probe`;
        const mine = Object.fromEntries(Object.entries(own).filter(([k]) => k in d.params));
        const graph = mk([['l', 'project-list', { items, pictures, subjects: pictures.length ? '0.1 0.2, -, 0.3 0.4' : '' }], ['w', type, mine]], [WIRE]);
        t.engine.clear();
        const other = await harness(takers.map(probe));
        seen = {};
        await t.evalGraph(graph, 'w', { port: 'n' });
        const engine = seen;
        const flat = inlineProjects(graph, t.registry);
        expect(flat.nodes.map((n) => n.id), d.id).toEqual(['w']);
        // an engine of its own: the same settings give the same key
        seen = {};
        await other.evalGraph(flat, 'w', { port: 'n' });
        expect(engine, `${d.id} ${pictures.length}`).toEqual(seen);
        if (!pictures.length) for (const [k, v] of Object.entries(mine)) expect(engine[k], `${d.id} ${k}`).toEqual(v);
        if (pictures.length) for (const k of Object.keys(mine)) expect(engine[k], `${d.id} ${k}`).not.toEqual(['keep']);
      }
    }
  });

  it("a setting's own wire wins over the list", T, async () => {
    const t = await harness(takers.map(probe));
    await t.evalGraph(mk([['l', 'project-list', { items }], ['v', 'value', { value: 7 }], ['w', 'page-input-probe']], [WIRE, ['v', 'value', 'w', 'sections']]), 'w', { port: 'n' });
    expect(seen.sections).toBe(7);
    await t.evalGraph(mk([['l', 'project-list', { items }], ['w', 'page-input-probe', { sections: 9 }]], [WIRE]), 'w', { port: 'n' });
    expect(seen.sections).toBe(2);
  });

  it('renders again only when what the node takes changes', T, async () => {
    const t = await harness(takers.map(probe));
    const run = async (list: unknown[]) => (await t.engine.evaluate({ graph: mk([['l', 'project-list', { items: list }], ['w', 'page-input-probe']], [WIRE]), node: 'w', seconds: 0 })).timings.has('w');
    expect(await run(items)).toBe(true);
    expect(await run([item('Changed', 0), items[1]])).toBe(false);
    expect(await run([items[0]])).toBe(true);
  });
});
