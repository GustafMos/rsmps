import { describe, expect, it } from 'vitest';
import { createRegistry } from '../cli/nodes';
import { makeScene } from './scene-tool';
import { presetLook, sizePreset } from './scene-preset';
import { parseShareText } from '../io/share';
import { checkGraph, editGraph, fileTextOf, type ToolCtx } from './tools';
import { whiteParts } from './white-parts';

const ctx: ToolCtx = { registry: createRegistry(), appUrl: 'https://example.test/' };
const box = (x: number) => `box 1 1 1 | at ${x} 0.5 0`;
const made = async (input: Record<string, unknown>) => {
  const r = await makeScene(ctx, input as never, {});
  if (!r.ok) throw new Error(r.errors.join('\n'));
  return r;
};
const presets = (r: Awaited<ReturnType<typeof made>>) => r.build.spec.nodes.filter((n) => n.type.startsWith('preset:'));

describe('presets as looks', () => {
  it('builds one preset node per preset and settings: parts, groups, use and copies', async () => {
    const r = await made({
      unit: 'm',
      parts: {
        a: { recipe: box(0), look: 'walnut' },
        b: { recipe: box(2), look: 'brushed-steel' },
        g: { parts: { c: { recipe: box(4), look: 'walnut' } } },
        d: { use: 'a', at: [6, 0, 0], look: 'leather' },
        e: { use: 'b', copies: { row: 2, step: [2, 0, 0] }, at: [0, 0, 3] },
        f: { recipe: box(8), look: { base: 'walnut', color: '#335577', scale: 2 } },
      },
    });
    expect(presets(r).map((n) => n.type).sort()).toEqual(['preset:brushed-steel', 'preset:leather', 'preset:walnut', 'preset:walnut']);
    expect(r.build.spec.nodes.some((n) => n.type === 'material')).toBe(false);
    const changed = await made({ ...(r.request as object), parts: { ...(r.request as { parts: object }).parts, a: { recipe: box(0), look: 'maple' } } });
    expect(presets(changed).map((n) => n.type)).toContain('preset:maple');
  });

  it('says so when a look is named with "material" instead of "base"', async () => {
    const r = await makeScene(ctx, { parts: { a: { recipe: box(0), at: [1, 0, 0], look: { material: 'oak' } } } } as never, {});
    expect(r.ok).toBe(false);
    expect(!r.ok && r.errors.join('\n')).toContain('a.look.material: a look is named with "base", as in {"base": "oak"}');
  });

  it('a saved scene keeps the settings of its presets', async () => {
    const r = await made({ unit: 'm', parts: { a: { recipe: box(0), look: 'brick' }, b: { recipe: box(3), look: { base: 'walnut', color: '#335577' } } } });
    const groups = (nodes: { id: string; type: string; params: Record<string, unknown> }[]) => Object.fromEntries(nodes.filter((n) => n.type === 'group').map((n) => [n.id, Object.fromEntries(Object.entries(n.params).filter(([k]) => /^x\d+$/.test(k)))]));
    const before = groups(r.build.graph.nodes);
    expect(Object.values(before).filter((v) => Object.keys(v).length > 1)).toHaveLength(2);
    expect(groups(parseShareText(fileTextOf(r.build, ctx.registry), ctx.registry).graph.nodes)).toEqual(before);
  });

  it('keeps presets on shapes joined into one modeler', async () => {
    const kids = Object.fromEntries([0, 1, 2, 3, 4].map((i) => [`p${i}`, { recipe: box(i * 2), look: i % 2 ? 'oak' : 'brick' }]));
    const r = await made({ unit: 'm', parts: { g: { parts: kids } } });
    expect(presets(r)).toHaveLength(2);
    expect(r.build.graph.edges.filter((e) => e.to.port === 'material')).toHaveLength(2);
  });

  it('turns words into the preset settings and warns of the others', () => {
    expect(presetLook('walnut', { color: '#335577', roughness: 0.2, bump: 2 }).params).toEqual({ Color: '#335577', Roughness: 0.2 });
    expect(Object.keys(presetLook('brick', { color: '#335577' }).params)).toEqual(['Brick color']);
    expect((presetLook('mossy-brick', { color: '#335577' }).params['Brick colors'] as number[][]).length).toBe(4);
    const odd = presetLook('walnut', { metalness: 1 });
    expect(odd.params).toEqual({});
    expect(odd.warnings[0]).toContain('no "metalness"');
  });

  it('sizes the pattern in real size from the unit', () => {
    const at = (words: Record<string, unknown>, perUnit: number, perMetre: number | null) => {
      const l = presetLook('leather', words);
      sizePreset(l.params, l.pattern, perUnit, perMetre);
      return l.params;
    };
    expect(at({}, 0.5, 0.5).Size).toBe(0.075);
    expect(at({ scale: 3 }, 1, 1).Size).toBe(0.45);
    expect(at({ size: 50 }, 0.01, 1).Size).toBe(0.5);
    // the preset keeps the relief in proportion to its Size itself; only an asked "bump" is written
    expect(at({ scale: 3 }, 1, 1)['Grain depth']).toBeUndefined();
    expect(at({ scale: 3, bump: 2 }, 1, 1)['Grain depth']).toBeCloseTo(0.0007, 6);
  });

  it('says an unknown setting once with the nearest, and takes a wire that went with its node', () => {
    const spec = { nodes: [{ id: 'a', type: 'material', params: { colr: 1 } }, { id: 'b', type: 'material', params: { shne: 1 } }, { id: 'o', type: 'image-out' }], wires: [] };
    const bad = checkGraph(ctx, { graph: spec });
    const text = bad.ok ? '' : bad.errors.join('\n');
    expect(text).toContain('Nearest: ');
    expect(text.match(/All of material/g)).toHaveLength(1);
    const ok = { nodes: [{ id: 'g', type: 'grain' }, { id: 's', type: 'sky' }, { id: 'o', type: 'image-out' }], wires: ['s.sky -> g.image', 'g.image -> o.image'] };
    const r = editGraph(ctx, { graph: ok, changes: { remove_nodes: ['g'], remove_wires: ['g.image -> o.image'], add_wires: ['s.sky -> o.image'] } });
    expect(r.ok ? [] : r.errors).not.toEqual(expect.arrayContaining([expect.stringContaining('remove_wires')]));
  });

  it('names the parts that are blank or blown out', () => {
    const graph = { nodes: [{ id: 'm', type: 'material', params: {} }, { id: 'n', type: 'material', params: { baseColor: [1, 1, 1, 1] } }], edges: [{ from: { node: 'm' }, to: { node: 'floor', port: 'material' } }, { from: { node: 'n' }, to: { node: 'wall', port: 'material' } }] };
    expect(whiteParts(graph as never, '! 81% of the picture is blown out to white')).toEqual([expect.stringContaining('floor'), expect.stringContaining('wall')]);
  });
});
