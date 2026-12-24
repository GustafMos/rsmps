import { describe, expect, it } from 'vitest';
import { Registry } from '../define';
import { addNode, connectError } from '../graph';
import { registerBuiltins } from '../nodes';
import { DEFAULT_PROJECT, type GraphDoc } from '../types';
import { evalCurve } from './util-curve';
import { canFormFromParticles, formFromParticles, gatherAndRest } from './particle-reveal-setup';

const registry = (): Registry => {
  const r = new Registry();
  registerBuiltins(r);
  return r;
};
const empty = (): GraphDoc => ({ schema: 'rsmps/graph', version: 2, name: 't', project: { ...DEFAULT_PROJECT }, nodes: [], edges: [] });

describe('form from particles (one-step setup)', () => {
  it('adds Particle Reveal after the picture and Keyframes into Amount, all valid', () => {
    const reg = registry();
    const src = addNode(empty(), reg, 'media-in', { x: 0, y: 0 }, {});
    expect(canFormFromParticles(src.node, reg)).toBe(true);
    const r = formFromParticles(src.graph, reg, src.node.id);
    expect(r.graph.nodes.map((n) => n.type).sort()).toEqual(['keyframes', 'media-in', 'particle-reveal']);
    expect(r.graph.edges.filter((e) => e.to.node === r.revealId).map((e) => e.to.port).sort()).toEqual(['amount', 'image']);
    for (const e of r.graph.edges) expect(connectError({ ...r.graph, edges: r.graph.edges.filter((x) => x.id !== e.id) }, reg, e.from, e.to)).toBeNull();
  });

  it('adds nothing twice, and is not offered on itself', () => {
    const reg = registry();
    const src = addNode(empty(), reg, 'media-in', { x: 0, y: 0 }, {});
    const a = formFromParticles(src.graph, reg, src.node.id);
    const b = formFromParticles(a.graph, reg, src.node.id);
    expect(b).toMatchObject({ created: false, revealId: a.revealId });
    expect(b.graph).toBe(a.graph);
    expect(canFormFromParticles(a.graph.nodes.find((n) => n.id === a.revealId), reg)).toBe(false);
  });

  it('the curve goes 0, 1, 0 over the loop and rests at 1', () => {
    const c = gatherAndRest();
    const at = (t: number) => evalCurve(c, t, { loop: true });
    expect(at(0)).toBeCloseTo(0, 6);
    for (const t of [0.35, 0.42, 0.5, 0.6, 0.65]) expect(at(t)).toBe(1);
    expect(at(0.999)).toBeLessThan(0.02);
    expect(at(0.15)).toBeGreaterThan(0.1);
    expect(at(0.15)).toBeLessThan(0.9);
  });
});
