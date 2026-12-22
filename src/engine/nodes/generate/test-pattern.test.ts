import { describe, expect, it } from 'vitest';
import { harness } from '../../testing';

describe('test-pattern', () => {
  it('the output follows the project canvas, or the wired picture', async () => {
    const t = await harness();
    const a = (await t.run('test-pattern', {}, {}, { project: { width: 160, height: 90 } })).image as { width: number; height: number };
    expect([a.width, a.height]).toEqual([160, 90]);
    const b = (await t.run('test-pattern', {}, { reference: t.solid(48, 32, [0, 0, 0, 255]) }, { project: { width: 160, height: 90 } })).image as { width: number; height: number };
    expect([b.width, b.height]).toEqual([48, 32]);
  });

  it('the grid: centre is the line colour, ground is black, the edge outline is one pixel exactly', async () => {
    const t = await harness();
    const px = await t.pixels((await t.run('test-pattern', { color: [1, 0.5, 0, 1] }, {}, { project: { width: 200, height: 120 } })).image as never);
    const c = px.at(100, 60);
    expect(c[0]).toBe(255);
    expect(Math.abs(c[1] - 128)).toBeLessThan(3);
    expect(c[2]).toBe(0);
    expect(px.at(0, 40)[0]).toBeGreaterThan(200);
    expect(px.at(199, 40)[0]).toBeGreaterThan(200);
    expect(px.at(1, 25)[0]).toBeLessThan(10);
    expect(px.at(198, 25)[0]).toBeLessThan(10);
    expect(px.at(30, 40)[0]).toBeLessThan(10); // plain ground
  });

  it('colour bars run white to black, ramp goes black to white', async () => {
    const t = await harness();
    const bars = await t.pixels((await t.run('test-pattern', { pattern: 'bars' }, {}, { project: { width: 160, height: 90 } })).image as never);
    expect(bars.at(5, 40).slice(0, 3)).toEqual([255, 255, 255]);
    expect(bars.at(154, 40).slice(0, 3)).toEqual([0, 0, 0]);
    expect(bars.at(30, 40).slice(0, 3)).toEqual([255, 255, 0]);
    const ramp = await t.pixels((await t.run('test-pattern', { pattern: 'ramp' }, {}, { project: { width: 160, height: 90 } })).image as never);
    expect(ramp.at(0, 10)[0]).toBeLessThan(5);
    expect(ramp.at(159, 10)[0]).toBeGreaterThan(250);
    expect(ramp.at(0, 80)[0]).toBe(0);
    expect(ramp.at(159, 80)[0]).toBe(255);
  });

  it('full white and the pixel check', async () => {
    const t = await harness();
    const w = await t.pixels((await t.run('test-pattern', { pattern: 'white' }, {}, { project: { width: 32, height: 32 } })).image as never);
    expect(w.at(7, 9).slice(0, 3)).toEqual([255, 255, 255]);
    const p = await t.pixels((await t.run('test-pattern', { pattern: 'pixels' }, {}, { project: { width: 32, height: 32 } })).image as never);
    expect(p.at(0, 0)[0]).toBe(0);
    expect(p.at(1, 0)[0]).toBe(255);
    expect(p.at(0, 1)[0]).toBe(255);
    expect(p.at(20, 5)[0]).toBe(0); // right half: even column dark
    expect(p.at(21, 5)[0]).toBe(255);
  });
});
