import { describe, expect, it } from 'vitest';
import { RT_BACKEND, RT_BACKENDS, RT_KERNEL } from './rt-wgsl';

describe('layer 2 hook: the BVH is read in one place', () => {
  it('the kernel contains the backend text exactly once', () => {
    const text = RT_BACKENDS[RT_BACKEND];
    expect(RT_BACKEND).toBe('compute');
    expect(RT_KERNEL.split(text).length - 1).toBe(1);
  });
  it('rtNearest and rtShadow are defined only in the backend text', () => {
    const text = RT_BACKENDS[RT_BACKEND];
    const rest = RT_KERNEL.replace(text, '');
    expect(text).toMatch(/fn rtNearest\(/);
    expect(text).toMatch(/fn rtShadow\(/);
    expect(rest).not.toMatch(/fn rtNearest\(|fn rtShadow\(|fn rtTrace\(/);
  });
  it('nothing outside the backend walks the tree (no node reads)', () => {
    const rest = RT_KERNEL.replace(RT_BACKENDS[RT_BACKEND], '');
    expect(rest).not.toMatch(/\bnodes\[/);
    // the only other triangle read is the hit lookup in rtSurface
    const reads = rest.match(/\btris\[/g) ?? [];
    expect(reads.length).toBe(1);
    expect(rest.indexOf('tris[')).toBeGreaterThan(rest.indexOf('fn rtSurface('));
  });
});
