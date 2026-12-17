import { describe, expect, it } from 'vitest';
import { createGraph } from '../../engine/graph';
import { GROUP_TYPE } from '../../engine/group';
import type { Edge, GraphDoc, NodeInstance } from '../../engine/types';
import { cropBlockedReason, cropSelection, withCropOpen } from './cropView';

const node = (id: string, type: string, params: Record<string, unknown> = {}, extra: Partial<NodeInstance> = {}): NodeInstance => ({ id, type, x: 0, y: 0, params, ...extra });
const edge = (id: string, a: string, b: string): Edge => ({ id, from: { node: a, port: 'image' }, to: { node: b, port: 'image' } });
const doc = (nodes: NodeInstance[], edges: Edge[]): GraphDoc => ({ ...createGraph('t'), nodes, edges });

describe('withCropOpen (the viewer-only copy)', () => {
  it('bypasses the Crop node in a copy and leaves the real document untouched', () => {
    const g = doc([node('s', 'solid'), node('c', 'crop', { position: [0.1, 0.1], size: [0.5, 0.5] })], [edge('e1', 's', 'c')]);
    const frozen = JSON.stringify(g);
    const w = withCropOpen(g, 'c');
    expect(w).not.toBe(g);
    expect(w.nodes.find((n) => n.id === 'c')?.bypass).toBe(true);
    expect(w.nodes.find((n) => n.id === 'c')?.params).toEqual({ position: [0.1, 0.1], size: [0.5, 0.5] }); // settings kept
    expect(w.nodes.find((n) => n.id === 's')).toBe(g.nodes.find((n) => n.id === 's'));
    expect(w.edges).toBe(g.edges);
    expect(JSON.stringify(g)).toBe(frozen);
    expect(g.nodes.find((n) => n.id === 'c')?.bypass).toBeUndefined(); // what is saved has no bypass flag
  });
  it('reaches a Crop inside a group, without touching the group in the document', () => {
    const inner = [node('c', 'crop')];
    const g = doc([node('g1', GROUP_TYPE, { nodes: inner, edges: [], inputs: [], outputs: [] })], []);
    const frozen = JSON.stringify(g);
    const w = withCropOpen(g, 'g1/c');
    const wi = (w.nodes[0].params.nodes as NodeInstance[])[0];
    expect(wi.bypass).toBe(true);
    expect(JSON.stringify(g)).toBe(frozen);
  });
  it('returns the graph itself when there is nothing to do', () => {
    const g = doc([node('c', 'crop', {}, { bypass: true })], []);
    expect(withCropOpen(g, 'c')).toBe(g);
    expect(withCropOpen(g, 'nope')).toBe(g);
    expect(withCropOpen(g, '')).toBe(g);
  });
});

describe('cropSelection', () => {
  const g = doc([node('s', 'solid'), node('c', 'crop'), node('b', 'blur')], [edge('e1', 's', 'c')]);
  const none = new Set<string>();
  it('is for exactly one selected Crop node', () => {
    expect(cropSelection(g, [], ['c', 'b'], 'c', none)).toBeNull();
    expect(cropSelection(g, [], ['b'], 'b', none)).toBeNull();
    expect(cropSelection(g, [], [], null, none)).toBeNull();
  });
  it('edit when viewed and wired, notviewed when another node is viewed, noinput when unwired, off after the toggle', () => {
    expect(cropSelection(g, [], ['c'], 'c', none)?.state).toBe('edit');
    expect(cropSelection(g, [], ['c'], 'b', none)?.state).toBe('notviewed');
    expect(cropSelection(doc([node('c', 'crop')], []), [], ['c'], 'c', none)?.state).toBe('noinput');
    expect(cropSelection(g, [], ['c'], 'c', new Set(['c']))?.state).toBe('off');
  });
  it('knows a Crop inside a group by its full path', () => {
    expect(cropSelection(g, ['g1'], ['c'], 'g1/c', none)?.fullId).toBe('g1/c');
    expect(cropSelection(g, ['g1'], ['c'], 'g1/c', none)?.state).toBe('edit');
    expect(cropSelection(g, ['g1'], ['c'], 'c', none)?.state).toBe('notviewed');
  });
  it('a bypassed Crop has no frame', () => {
    expect(cropSelection(doc([node('c', 'crop', {}, { bypass: true })], []), [], ['c'], 'c', none)).toBeNull();
  });
  it('says why the frame is not offered while going out', () => {
    expect(cropBlockedReason('output')).toMatch(/Output window/);
    expect(cropBlockedReason('stream')).toMatch(/live/);
    expect(cropBlockedReason('recording')).toMatch(/recording/);
  });
});
