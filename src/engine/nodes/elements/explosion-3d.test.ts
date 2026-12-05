import { describe, expect, it } from 'vitest';
import { harness } from '../../testing';

const proj = { width: 96, height: 72, fps: 30, duration: 3, loop: false };
let shared: ReturnType<typeof harness> | null = null;
const H = () => (shared ??= harness());

async function pic(params: Record<string, unknown> = {}, seconds = 0, project: Partial<typeof proj> = {}) {
  const t = await H();
  const out = await t.run('explosion-3d', params, {}, { project: { ...proj, ...project }, seconds });
  return { t, out, px: await t.pixels(out.image as never) };
}
const coverage = (px: { data: Uint8ClampedArray }) => {
  let a = 0;
  let hot = 0;
  for (let i = 0; i < px.data.length; i += 4) {
    a += px.data[i + 3];
    if (px.data[i + 3] > 100 && px.data[i] > 200) hot++;
  }
  return { a, hot };
};

describe('explosion-3d', () => {
  it('is empty before Go off at and shows a fireball just after it, with nothing wired', async () => {
    const before = await pic({}, 0.3);
    expect(coverage(before.px).a).toBe(0);
    const after = await pic({}, 1.0);
    const c = coverage(after.px);
    expect(c.a).toBeGreaterThan(20000);
    expect(c.hot).toBeGreaterThan(30);
  });

  it('Go off at moves the explosion in time', async () => {
    const late = await pic({ goOffAt: 1.5 }, 1.0);
    expect(coverage(late.px).a).toBe(0);
    const on = await pic({ goOffAt: 1.5 }, 2.0);
    expect(coverage(on.px).a).toBeGreaterThan(5000);
  });

  it('after the flames die a smoke cloud stays, and Dust burst has no fire', async () => {
    const later = await pic({}, 2.8);
    const c = coverage(later.px);
    expect(c.a).toBeGreaterThan(5000);
    expect(c.hot).toBeLessThan(coverage((await pic({}, 0.8)).px).hot);
    const dust = await pic({ look: 'dust' }, 1.0);
    expect(coverage(dust.px).a).toBeGreaterThan(3000);
    expect(coverage(dust.px).hot).toBeLessThan(10);
  });

  it('scrubbing back gives the same picture, and with Loop on it goes off again every loop', async () => {
    const t = await H();
    const a = await pic({}, 0.8);
    await pic({}, 1.4);
    const back = await pic({}, 0.8);
    expect(await t.diff(a.out.image as never, back.out.image as never)).toBeLessThan(0.01);
    const p = { ...proj, duration: 1.5, loop: true };
    const f1 = await t.run('explosion-3d', {}, {}, { project: p, seconds: 0.9 });
    const f2 = await t.run('explosion-3d', {}, {}, { project: p, seconds: 2.4 });
    expect(await t.diff(f1.image as never, f2.image as never)).toBeLessThan(0.01);
  });
});
