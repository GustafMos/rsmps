import { describe, expect, it } from 'vitest';
import { harness } from '../../testing';
import type { ImageValue } from '../../types';

const project = { width: 160, height: 100 };

describe('Cloud Tunnel', () => {
  it('shows an opaque sky by itself and streams when Fall moves', async () => {
    const t = await harness();
    const a = (await t.run('cloud-tunnel', {}, {}, { project })).image as ImageValue;
    const px = await t.pixels(a);
    expect([px.width, px.height]).toEqual([160, 100]);
    expect(px.at(80, 50)[3]).toBe(255);
    const b = (await t.run('cloud-tunnel', { fall: 0.5 }, {}, { project })).image as ImageValue;
    expect(await t.diff(a, b)).toBeGreaterThan(1);
  });

  it('keeps the smoke behind what the depth map says is near', async () => {
    const t = await harness();
    const behind = t.solid(160, 100, [200, 30, 30, 255]);
    const near = t.solid(160, 100, [255, 255, 255, 255]);
    const covered = (await t.run('cloud-tunnel', { amount: 1.5 }, { behind, depth: near }, { project })).image as ImageValue;
    const open = (await t.run('cloud-tunnel', { amount: 1.5 }, { behind }, { project })).image as ImageValue;
    const clean = (await t.run('cloud-tunnel', { amount: 0 }, { behind }, { project })).image as ImageValue;
    expect(await t.diff(covered, clean)).toBeLessThan(await t.diff(open, clean));
  });

  it('takes its colours from a wired picture and repeats exactly with the loop', async () => {
    const t = await harness();
    const colors = t.solid(64, 64, [20, 160, 90, 255]);
    const plain = (await t.run('cloud-tunnel', { deep: 1 }, {}, { project })).image as ImageValue;
    const tinted = (await t.run('cloud-tunnel', { deep: 1 }, { colors }, { project })).image as ImageValue;
    expect(await t.diff(plain, tinted)).toBeGreaterThan(20);
    const r = await t.loopCheck('cloud-tunnel', {}, {}, { frames: 24, size: project, exact: true });
    expect(r.motion, r.text).toBeGreaterThan(0.05);
    expect(r.exactDiff, r.text).toBe(0);
  });
});
