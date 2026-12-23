/**
 * "Wear and dirt" one-step setups: REAL nodes and wires, one undo step (the editor runs each as one edit). On a Material or Mix
 * Material that is wired into something:
 *   this material ─► Mix Material A ─► whatever took this material
 *   a new Material ─► Mix Material B, a Wear Mask ─► Where
 * On a Scatter on Surface: a Wear Mask into Where. Pure functions on one graph level.
 */
import type { Registry } from '../define';
import { addNode, connect } from '../graph';
import type { GraphDoc, NodeInstance } from '../types';
import { downstreamOf } from './boolean-setup';

export const WEAR_KINDS = ['edges', 'corners', 'moss', 'grime'] as const;
export type WearKind = (typeof WEAR_KINDS)[number];
export const WEAR_LABEL: Record<WearKind, string> = { edges: 'Worn edges', corners: 'Dirt in corners', moss: 'Moss on top', grime: 'Grime below ledges' };

const MASKS: Record<WearKind, Record<string, unknown>> = {
  edges: { where: 'edges', width: 0.06, strength: 0.6, breakup: 0.6 },
  corners: { where: 'corners', width: 0.12, strength: 0.65, breakup: 0.5 },
  // moss grows where the sky is, whichever way the thing was turned
  moss: { where: 'top', up: 'world', strength: 0.6, breakup: 0.75, breakupSize: 0.15 },
  grime: { where: 'under', width: 0.12, strength: 0.6, breakup: 0.6, streaks: 0.7 },
};

/** The second material of each. Worn edges: bare metal under paint on a metal, otherwise the light wood or plaster underneath. */
function overMaterial(kind: WearKind, metal: boolean): Record<string, unknown> {
  const look = (r: number, g: number, b: number, roughness: number, more: Record<string, unknown> = {}) => ({ model: 'physical', baseColor: [r, g, b, 1], roughness, metallic: 0, ...more });
  if (kind === 'edges') return metal ? look(0.76, 0.77, 0.8, 0.3, { metallic: 1 }) : look(0.78, 0.66, 0.48, 0.75);
  if (kind === 'corners') return look(0.14, 0.09, 0.05, 0.95);
  if (kind === 'moss') return look(0.2, 0.34, 0.08, 0.9, { sheen: 0.6, sheenTint: [0.7, 0.9, 0.35, 1] });
  return look(0.08, 0.075, 0.055, 0.55);
}

const NEEDED = ['mix-material', 'material', 'wear-mask'];
const takes = (g: GraphDoc, id: string) => g.edges.filter((e) => e.from.node === id && e.from.port === 'material');

export const canWear = (g: GraphDoc, registry: Registry, node: NodeInstance | undefined): boolean =>
  !!node && (node.type === 'material' || node.type === 'mix-material') && NEEDED.every((t) => !!registry.get(t)) && takes(g, node.id).length > 0;

/** Is the bottom of this material bare metal? Follows Mix Material's A down to the Material. */
function isMetal(g: GraphDoc, id: string, seen = new Set<string>()): boolean {
  const node = g.nodes.find((n) => n.id === id);
  if (!node || seen.has(id)) return false;
  seen.add(id);
  if (node.type === 'mix-material') {
    const a = g.edges.find((e) => e.to.node === id && e.to.port === 'a');
    return !!a && isMetal(g, a.from.node, seen);
  }
  const p = node.params;
  if (p.model === 'metal') return true;
  return (p.model === 'physical' || p.model === 'pbr') && Number(p.metallic ?? 0) > 0.5;
}

const STEP = 320;

export function addWear(g: GraphDoc, registry: Registry, id: string, kind: WearKind): { graph: GraphDoc; maskId: string; mixId: string } {
  const node = g.nodes.find((n) => n.id === id);
  if (!node || !canWear(g, registry, node)) throw new Error('Select a Material that is wired into something, to add wear to it.');
  const out = takes(g, id);
  // make room for the Mix Material between this node and what takes its material
  const down = downstreamOf(g, id);
  const spaced: GraphDoc = { ...g, nodes: g.nodes.map((n) => (down.has(n.id) && n.x >= node.x ? { ...n, x: n.x + STEP } : n)) };
  const over = addNode(spaced, registry, 'material', { x: node.x, y: node.y + 260 }, overMaterial(kind, isMetal(g, id)));
  const mask = addNode(over.graph, registry, 'wear-mask', { x: node.x, y: node.y + 560 }, MASKS[kind]);
  const mix = addNode(mask.graph, registry, 'mix-material', { x: node.x + STEP, y: node.y });
  const moved = new Set(out.map((e) => e.id));
  let next: GraphDoc = { ...mix.graph, edges: mix.graph.edges.map((e) => (moved.has(e.id) ? { ...e, from: { node: mix.node.id, port: 'material' } } : e)) };
  next = connect(next, registry, { node: id, port: 'material' }, { node: mix.node.id, port: 'a' });
  next = connect(next, registry, { node: over.node.id, port: 'material' }, { node: mix.node.id, port: 'b' });
  next = connect(next, registry, { node: mask.node.id, port: 'mask' }, { node: mix.node.id, port: 'where' });
  return { graph: next, maskId: mask.node.id, mixId: mix.node.id };
}

/** The Wear Mask wired into this Scatter on Surface's Where (null when none). */
export function growMaskOf(g: GraphDoc, id: string): string | null {
  const e = g.edges.find((x) => x.to.node === id && x.to.port === 'where');
  return e && g.nodes.find((n) => n.id === e.from.node)?.type === 'wear-mask' ? e.from.node : null;
}

/** Offered while Where is free, or holds a Wear Mask to go to. */
export const canChooseGrowth = (g: GraphDoc, registry: Registry, node: NodeInstance | undefined): boolean =>
  !!node && node.type === 'scatter-surface' && !!registry.get('wear-mask') && (growMaskOf(g, node.id) !== null || !g.edges.some((e) => e.to.node === node.id && e.to.port === 'where'));

export function chooseGrowth(g: GraphDoc, registry: Registry, id: string): { graph: GraphDoc; maskId: string; created: boolean } {
  const node = g.nodes.find((n) => n.id === id);
  if (!node || !canChooseGrowth(g, registry, node)) throw new Error('Select a Scatter on Surface with nothing wired into Where.');
  const already = growMaskOf(g, id);
  if (already) return { graph: g, maskId: already, created: false };
  const mask = addNode(g, registry, 'wear-mask', { x: node.x - STEP, y: node.y + 320 }, { where: 'top' });
  return { graph: connect(mask.graph, registry, { node: mask.node.id, port: 'mask' }, { node: id, port: 'where' }), maskId: mask.node.id, created: true };
}
