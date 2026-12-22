import { describe, expect, it } from 'vitest';
import { CONVERSIONS, conversionFor, conversionWay } from './conversions';
import { RUNNERS } from './convert-run';
import { canConnect } from './define';
import { setWireConversion, createGraph } from './graph';
import type { Edge, SocketType } from './types';

const KINDS: SocketType[] = ['image', 'mask', 'palette', 'number', 'color', 'vector', 'motion', 'regions', 'camera', 'material', 'sdf', 'water', 'blast', 'audio', 'midi', 'body', 'face', 'model', 'terrain', 'track', 'blocks', 'crowd', 'ragdoll', 'path', 'sky', 'animal', 'letters', 'points', 'curve', 'plane'];

/** The hard-coded rules canConnect had before the rulebook table (points rows are new and excluded from this comparison). */
function oldCanConnect(from: SocketType, to: SocketType): boolean {
  if (from === to) return true;
  if (from === 'mask' && to === 'image') return true;
  if ((from === 'image' || from === 'mask') && to === 'color') return true;
  if (from === 'color' && to === 'image') return true;
  return false;
}

describe('the wiring rulebook table', () => {
  it('has unique way ids, a runner for each, and no same-kind or duplicate pairs', () => {
    const ids = new Set<string>();
    const pairs = new Set<string>();
    for (const c of CONVERSIONS) {
      expect(c.from).not.toBe(c.to);
      expect(pairs.has(`${c.from}>${c.to}`)).toBe(false);
      pairs.add(`${c.from}>${c.to}`);
      expect(c.ways.length).toBeGreaterThan(0);
      for (const w of c.ways) {
        expect(ids.has(w.id)).toBe(false);
        ids.add(w.id);
        expect(w.id).toMatch(/^[a-z0-9-]{1,40}$/);
        expect(w.chip.length).toBeGreaterThan(0);
        expect(w.describe.length).toBeGreaterThan(0);
        expect(typeof RUNNERS[w.id]).toBe('function');
      }
    }
  });

  it('canConnect agrees with the old rules for every pair not involving points', () => {
    for (const a of KINDS) for (const b of KINDS) {
      if (a === 'points' || b === 'points') continue;
      if (a === 'image' && b === 'mask') continue; // added by the picture → mask ways (phase 5a)
      expect(canConnect(a, b), `${a} -> ${b}`).toBe(oldCanConnect(a, b));
    }
  });

  it('picture → mask has brightness (default), alpha, red, green, blue, in that order', () => {
    const c = conversionFor('image', 'mask')!;
    expect(c.ways.map((w) => w.id)).toEqual(['picture-brightness', 'picture-auto', 'picture-alpha', 'picture-red', 'picture-green', 'picture-blue']);
    expect(c.ways[0].chip).toBe('luma → mask');
    expect(c.ways[0].insertNode).toBe('image-to-mask');
    expect(canConnect('image', 'mask')).toBe(true);
    expect(canConnect('mask', 'image')).toBe(true);
    expect(conversionWay('image', 'mask', 'picture-blue')?.id).toBe('picture-blue');
  });

  it('picks the saved way, else the default', () => {
    expect(conversionWay('image', 'color')?.id).toBe('picture-colors');
    expect(conversionWay('image', 'color', 'average-color')?.id).toBe('average-color');
    expect(conversionWay('image', 'color', 'nope')?.id).toBe('picture-colors');
    expect(conversionWay('color', 'image')?.id).toBe('color-layer');
    expect(conversionFor('image', 'image')).toBeNull();
    expect(conversionWay('number', 'image')).toBeNull();
  });

  it('setWireConversion is immutable and clears with undefined', () => {
    const g = { ...createGraph('t'), edges: [{  id: 'e1', from: { node: 'a', port: 'out' }, to: { node: 'b', port: 'in' } } as Edge] };
    const g2 = setWireConversion(g, 'e1', 'average-color');
    expect(g.edges[0].convert).toBeUndefined();
    expect(g2.edges[0].convert).toBe('average-color');
    expect('convert' in setWireConversion(g2, 'e1', undefined).edges[0]).toBe(false);
    expect(setWireConversion(g, 'zzz', 'x')).toBe(g);
  });
});
