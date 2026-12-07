import { describe, expect, it } from 'vitest';
import imageOut from '../nodes/output/image-out.node';
import { harness } from '../testing';
import type { ImageValue } from '../types';
import { ENLARGE, upscaleWgsl, ENLARGE_OPTIONS, enlargeMode } from './enlarge';

describe('enlarge (shared by Render Scale and Image Out)', () => {
  it('has a shader for every choice, each defining enlarge()', () => {
    for (const o of ENLARGE_OPTIONS) expect(ENLARGE[o.value]).toContain('fn enlarge(uv: vec2f)');
  });
  it('unknown values fall back to sharp pixels (what old projects did)', () => {
    expect(enlargeMode(undefined)).toBe('sharp');
    expect(enlargeMode('nonsense')).toBe('sharp');
    expect(enlargeMode('soft')).toBe('soft');
    expect(enlargeMode('smooth')).toBe('smooth');
  });
  it('Image Out: Enlarge with defaults to Sharp pixels and only shows when Upscale is above 1', () => {
    const e = imageOut.params.enlarge as { default: string; visibleIf?: (p: Record<string, unknown>) => boolean };
    expect(e.default).toBe('sharp');
    expect(e.visibleIf?.({ scale: 1 })).toBe(false);
    expect(e.visibleIf?.({ scale: 4 })).toBe(true);
    expect((imageOut.params.scale as { label: string }).label).toBe('Upscale ×');
  });

  it('the Image Out upscale pass: sharp keeps hard 4x4 blocks, smooth and soft blend across the edge', async () => {
    const t = await harness();
    const src = t.fromFn(2, 1, (x) => (x === 0 ? [0, 0, 0, 255] : [255, 255, 255, 255]));
    const row = async (mode: 'sharp' | 'smooth' | 'soft') => {
      const out = t.gpu.pass({ label: 'up', size: { width: 8, height: 4 }, textures: { src }, uniforms: { scale: 4, srcSize: [2, 1] }, wgsl: upscaleWgsl(mode) }) as ImageValue;
      const px = await t.pixels(out);
      return Array.from({ length: 8 }, (_, x) => px.at(x, 1)[0]);
    };
    const sharp = await row('sharp');
    expect(new Set(sharp)).toEqual(new Set([0, 255]));
    for (const m of ['smooth', 'soft'] as const) {
      const r = await row(m);
      expect(new Set(r).size).toBeGreaterThan(2);
      expect(r[0]).toBeLessThan(r[7]);
    }
  });
});
