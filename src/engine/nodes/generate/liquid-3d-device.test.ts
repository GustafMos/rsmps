import { describe, expect, it, vi } from 'vitest';
import { harness } from '../../testing';
import liquid from './liquid-3d.node';
import { liquidGpuStatus } from '../../lib/liquid/gpu-sim';
import { clearLiquidRuns } from '../../lib/liquid/sim';

// the graphics card solver can be made to "fail" for the fallback test
const failing = vi.hoisted(() => ({ on: false }));
vi.mock('../../lib/liquid/gpu-sim', async (orig) => {
  const m = await orig<typeof import('../../lib/liquid/gpu-sim')>();
  return { ...m, makeLiquidGpuRun: (...a: Parameters<typeof m.makeLiquidGpuRun>) => (failing.on ? null : m.makeLiquidGpuRun(...a)) };
});

const proj = { width: 96, height: 72, fps: 30, duration: 10, loop: false };
const summary = (p: Record<string, unknown>) => liquid.summary!({ ...Object.fromEntries(Object.entries(liquid.params).map(([k, v]) => [k, (v as { default: unknown }).default])), ...p } as never);

describe('liquid-3d: calculate on', () => {
  it('defaults to the graphics card and offers the bigger qualities', () => {
    expect((liquid.params.device as { default: string }).default).toBe('gpu');
    const q = (liquid.params.quality as unknown as { options: readonly { value: string }[] }).options.map((o) => o.value);
    expect(q).toEqual(['phone', 'normal', 'high', 'veryHigh', 'ultra']);
    expect(summary({ quality: 'veryHigh' })).toBe('Water · 30k particles · graphics card');
    expect(summary({ quality: 'phone', device: 'cpu' })).toBe('Water · 1.5k particles · processor');
    expect(summary({ quality: 'ultra', device: 'cpu' })).toBe('Water · 8k particles · processor');
  });

  it('a project saved before the option existed (no device) renders on the graphics card', async () => {
    liquidGpuStatus.unavailable = false;
    clearLiquidRuns();
    const t = await harness();
    const out = await t.run('liquid-3d', { quality: 'normal' }, {}, { project: proj, seconds: 1 });
    const px = await t.pixels(out.image as never);
    let sum = 0;
    for (let i = 3; i < px.data.length; i += 4) sum += px.data[i];
    expect(sum).toBeGreaterThan(20000);
  }, 120000);

  it('falls back to the processor (8k at most) when the graphics card solver cannot be made', async () => {
    failing.on = true;
    clearLiquidRuns();
    liquidGpuStatus.unavailable = false;
    const t = await harness();
    const out = await t.run('liquid-3d', { quality: 'veryHigh' }, {}, { project: proj, seconds: 1 });
    const px = await t.pixels(out.image as never);
    let sum = 0;
    for (let i = 3; i < px.data.length; i += 4) sum += px.data[i];
    expect(sum).toBeGreaterThan(20000);
    expect(liquidGpuStatus.unavailable).toBe(true);
    expect(summary({ quality: 'veryHigh' })).toBe('Water · 8k particles · processor (graphics card not available)');
    failing.on = false;
    liquidGpuStatus.unavailable = false;
  }, 180000);
});
