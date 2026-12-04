import { describe, expect, it } from 'vitest';
import { Registry } from '../define';
import { addNode, connectError } from '../graph';
import { resolveParams } from '../audio/params';
import { registerBuiltins } from '../nodes';
import { DEFAULT_PROJECT, type GraphDoc } from '../types';
import { canDrawOnScope, drawOnScope } from './scope-setup';
import { TEMPLATES } from '../../io/templates';
import { pictureTapIds } from '../../io/picture-tap';

const registry = (): Registry => {
  const r = new Registry();
  registerBuiltins(r);
  return r;
};
const empty = (): GraphDoc => ({ schema: 'rsmps/graph', version: 2, name: 't', project: { ...DEFAULT_PROJECT }, nodes: [], edges: [] });

describe('draw on oscilloscope (one-step setup)', () => {
  it("keeps style 'xy' stored while the registry's Oscilloscope does not know it (runs with its default)", () => {
    const reg = registry();
    const def = reg.get('oscilloscope')!;
    const known = (def.params.style as { options: { value: string }[] }).options.map((o) => o.value);
    const o = addNode(empty(), reg, 'oscilloscope', { x: 0, y: 0 }, { style: 'xy' });
    expect(o.node.params.style).toBe('xy'); // stored as given, no throw
    if (!known.includes('xy')) expect(resolveParams(def, o.node.params).style).toBe(def.params.style.default); // falls back when run
  });


  for (const type of ['object-3d', 'shape', 'text']) {
    it(`wires a ${type} to Outlines to Sound, an Oscilloscope and an Audio Out with real, valid wires`, () => {
      const reg = registry();
      const o = addNode(empty(), reg, type, { x: 0, y: 0 });
      expect(canDrawOnScope(o.node, reg)).toBe(true);
      const r = drawOnScope(o.graph, reg, o.node.id);
      expect(r.created).toBe(true);
      expect(r.graph.nodes.map((n) => n.type)).toEqual([type, 'outlines-to-sound', 'oscilloscope', 'audio-out']);
      expect(r.graph.edges.length).toBe(type === 'object-3d' ? 4 : 3); // the 3D object also feeds its Depth
      for (const e of r.graph.edges) expect(connectError({ ...r.graph, edges: r.graph.edges.filter((x) => x.id !== e.id) }, reg, e.from, e.to), e.id).toBeNull();
      expect(r.graph.nodes.find((n) => n.id === r.outlinesId)!.x).toBeGreaterThan(o.node.x); // placed to the right
      expect(pictureTapIds(r.graph, reg)).toEqual([r.outlinesId]);
      expect(r.graph.nodes.find((n) => n.type === 'oscilloscope')!.params.style).toBe('xy');
      expect(r.graph.nodes.find((n) => n.type === 'audio-out')!.params.gain).toBe(-12);
    });
  }

  it('does not add a second set when the picture already feeds an Outlines to Sound node', () => {
    const reg = registry();
    const o = addNode(empty(), reg, 'shape');
    const first = drawOnScope(o.graph, reg, o.node.id);
    const again = drawOnScope(first.graph, reg, o.node.id);
    expect(again.created).toBe(false);
    expect(again.graph).toBe(first.graph);
    expect(again.outlinesId).toBe(first.outlinesId);
  });

  it('refuses nodes without a picture to draw', () => {
    const reg = registry();
    const o = addNode(empty(), reg, 'oscillator');
    expect(canDrawOnScope(o.node, reg)).toBe(false);
    expect(() => drawOnScope(o.graph, reg, o.node.id)).toThrow();
  });

  it('the cube template is wired validly and has one picture tap', () => {
    const reg = registry();
    const t = TEMPLATES.find((x) => x.id === 'cube-on-scope')!;
    for (const e of t.graph.edges) expect(connectError({ ...t.graph, edges: t.graph.edges.filter((x) => x.id !== e.id) }, reg, e.from, e.to), e.id).toBeNull();
    expect(pictureTapIds(t.graph, reg)).toEqual(['lines']);
    expect(t.graph.nodes.find((n) => n.id === 'scope')!.params.style).toBe('xy');
    expect(t.graph.nodes.find((n) => n.id === 'speakers')!.params.gain).toBe(-12);
  });
});
