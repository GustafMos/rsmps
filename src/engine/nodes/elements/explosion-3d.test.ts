import { describe, expect, it } from 'vitest';
import { addNode, connect, createGraph } from '../../graph';
import { setBlastObject } from '../../lib/blast-setup';
import { harness } from '../../testing';
import type { GraphDoc, ImageValue } from '../../types';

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

  it('Things in blast: a solid object changes how the smoke flows, and the Blast push still comes out', async () => {
    const run = async (things: boolean) => {
      const t = await H();
      const base = createGraph('t');
      const g: GraphDoc = {
        ...base,
        project: { ...base.project, ...proj },
        nodes: [
          { id: 'o', type: 'object-3d', x: 0, y: 0, params: { shape: 'cube', objectScale: 1.2, posY: 0.3 } },
          { id: 'e', type: 'explosion-3d', x: 0, y: 0, params: {} },
        ],
        edges: things ? [{ id: 'w', from: { node: 'o', port: 'model' }, to: { node: 'e', port: 'things' } }] : [],
      };
      const img = await t.pixels((await t.evalGraph(g, 'e', { port: 'image', seconds: 1.2 })) as ImageValue);
      const blast = await t.evalGraph(g, 'e', { port: 'blast', seconds: 1.2 });
      return { img, blast };
    };
    const open = await run(false);
    const blocked = await run(true);
    let changed = 0;
    for (let i = 3; i < open.img.data.length; i += 4) if (Math.abs(open.img.data[i] - blocked.img.data[i]) > 8) changed++;
    expect(changed).toBeGreaterThan(100);
    expect(blocked.blast).toMatchObject({ kind: 'blast' });
  });

  it('an object it blows away (Physics) can block it at the same time: it evaluates, no cycle', async () => {
    const t = await H();
    let g: GraphDoc = createGraph('t');
    g = { ...g, project: { ...g.project, ...proj } };
    const boom = addNode(g, t.registry, 'explosion-3d', { x: 0, y: 0 });
    const ball = addNode(boom.graph, t.registry, 'object-3d', { x: 0, y: 200 }, { shape: 'sphere' });
    g = setBlastObject(ball.graph, t.registry, boom.node.id, ball.node.id, true);
    g = connect(g, t.registry, { node: ball.node.id, port: 'model' }, { node: boom.node.id, port: 'things' });
    for (const seconds of [0.6, 1]) {
      const img = await t.evalGraph(g, boom.node.id, { port: 'image', seconds });
      expect((await t.pixels(img as ImageValue)).data.some((v) => v > 0)).toBe(true);
    }
  });
});
