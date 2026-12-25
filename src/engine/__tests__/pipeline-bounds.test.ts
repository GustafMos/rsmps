import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { harness } from '../testing';
import { PARTS } from './pipeline-audit';

/**
 * Pipelines (compiled shaders) cannot be destroyed, so a node that bakes a varying number into its WGSL text grows the cache with
 * every slider position. pipeline-audit-<n>.test.ts looks for such nodes. The cache itself is also bounded (LRU), tested here.
 */
describe('shader cache', () => {
  it('is bounded: distinct shaders beyond the cap evict the oldest and the process keeps working', { timeout: 60_000 }, async () => {
    const t = await harness();
    const gpu = t.gpu;
    const cap = gpu.limits.pipelines;
    const before = gpu.stats().objects.pipelinesCreated;
    for (let i = 0; i < cap + 40; i++) {
      gpu.scoped(() => gpu.pass({ label: 'bounds', size: { width: 4, height: 4 }, wgsl: `fn fx(uv: vec2f, px: vec2f) -> vec4f { return vec4f(${(i / 1000).toFixed(4)}); }` }));
    }
    const st = gpu.stats();
    expect(st.objects.pipelinesCreated - before).toBe(cap + 40);
    expect(st.objects.livePipelines).toBeLessThanOrEqual(cap + 64); // render pipelines capped; compute and blit pipelines have their own small caps
    expect(st.caches.pipelineEvictions).toBeGreaterThanOrEqual(40);
    // the oldest was evicted: using it again compiles again, and still renders correctly
    const out = gpu.pass({ label: 'bounds', size: { width: 4, height: 4 }, wgsl: 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return vec4f(0.0000); }' });
    const px = await gpu.read(out, false);
    expect(px[0]).toBe(0);
    gpu.retain(out.texture);
    gpu.release(out.texture);
  });

  it('the audit has a test file for each of its parts', () => {
    const files = Array.from({ length: PARTS + 1 }, (_, i) => existsSync(new URL(`./pipeline-audit-${i + 1}.test.ts`, import.meta.url)));
    expect(files).toEqual([...Array.from({ length: PARTS }, () => true), false]);
  });
});
