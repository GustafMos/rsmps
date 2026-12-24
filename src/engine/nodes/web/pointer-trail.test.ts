import { describe, expect, it } from 'vitest';
import { harness } from '../../testing';
import { addNode, createGraph } from '../../graph';
import { madeUpTrail, trailBytes } from '../../lib/fall/trail';
import { restingInput, type PageInput } from '../../../live/host';
import { Visitor } from '../../../live/input';

const signalOf = (input: PageInput, name: string): number => (name.startsWith('mark:') ? (input.path[Number(name.slice(5))] ?? 0) : Number((input as unknown as Record<string, number>)[name] ?? 0));

const o = { radius: 0.11, strength: 1, speed: 0.3, aspect: 1.6 };

describe('Pointer Trail', () => {
  it('the made-up stroke is the same every time and repeats with the loop', () => {
    const a = trailBytes(madeUpTrail(0.3, 4, o));
    expect(trailBytes(madeUpTrail(0.3, 4, o))).toEqual(a);
    expect(trailBytes(madeUpTrail(1.3, 4, o))).toEqual(a);
    expect(a.some((v, i) => i % 4 === 0 && v > 40)).toBe(true);
    expect(trailBytes(madeUpTrail(0.6, 4, o))).not.toEqual(a);
  });

  it('gives a 72 by 72 map with rest velocity away from the stroke', async () => {
    const t = await harness();
    const out = await t.run('pointer-trail');
    const px = await t.pixels(out.map as never);
    expect([px.width, px.height]).toEqual([72, 72]);
    expect(px.at(0, 0)).toEqual([0, 128, 128, 255]);
  });

  it('marks where the live visitor puts a finger down, adds nothing while it rests, and bursts on a tap', async () => {
    const on = new Map<string, (e: unknown) => void>();
    const view = { innerWidth: 1000, innerHeight: 800, addEventListener: (t: string, f: (e: unknown) => void) => on.set(t, f), removeEventListener: () => undefined } as unknown as Window;
    const visitor = new Visitor({ sections: 4, autoFall: 0, restAt: 0.5, rest: 0.5, loop: true, still: false }, view);
    const input = restingInput();
    const t = await harness([], { assetInfo: () => null, assetFrame: async () => null, signal: (_n: string, name: string) => signalOf(input, name) });
    const added = addNode(createGraph('trail'), t.registry, 'pointer-trail', { x: 0, y: 0 }, {});
    const graph = added.graph;
    const id = added.node.id;
    let time = 0;
    const frame = async (params: Record<string, number> = {}) => {
      visitor.step(1 / 60, input);
      time += 1 / 60;
      Object.assign(graph.nodes.find((n) => n.id === id)!.params, params);
      return t.pixels((await t.evalGraph(graph, id, { seconds: time, port: 'map' })) as never);
    };
    await frame();
    on.get('pointerdown')!({ clientX: 750, clientY: 200, pointerType: 'mouse', button: 0, target: null, timeStamp: 0, pointerId: 1 });
    const down = await frame();
    // (right and up: a quarter in from the right, a quarter down)
    expect(down.at(54, 18)[0]).toBeGreaterThan(100);
    expect(down.at(18, 54)[0]).toBe(0);
    const rest = await frame();
    expect(rest.at(54, 18)[0]).toBeLessThanOrEqual(down.at(54, 18)[0]);
    on.get('pointerup')!({ clientX: 750, clientY: 200, pointerType: 'mouse', button: 0, target: null, timeStamp: 100, pointerId: 1 });
    await frame();
    // (that was a tap too) then one left and below: the visitor counts it, and Page Input hands the count and the place on
    const tap = { clientX: 250, clientY: 600, pointerType: 'mouse', button: 0, target: null, pointerId: 1 };
    on.get('pointerdown')!({ ...tap, timeStamp: 300 });
    on.get('pointerup')!({ ...tap, timeStamp: 400 });
    visitor.step(1 / 60, input);
    expect(input.taps).toBe(2);
    const burst = await frame({ tap: input.taps, tapX: input.tapX, tapY: input.tapY });
    expect(burst.at(18, 54)[0]).toBeGreaterThan(200);
  });

  it('draws the whole way of a quick swipe whose events all fell between two pictures', async () => {
    const on = new Map<string, (e: unknown) => void>();
    const view = { innerWidth: 400, innerHeight: 800, addEventListener: (t: string, f: (e: unknown) => void) => on.set(t, f), removeEventListener: () => undefined } as unknown as Window;
    const visitor = new Visitor({ sections: 4, autoFall: 0, restAt: 0.5, rest: 0.5, loop: true, still: false }, view);
    const input = restingInput();
    const t = await harness([], { assetInfo: () => null, assetFrame: async () => null, signal: (_n: string, name: string) => signalOf(input, name) });
    const added = addNode(createGraph('trail'), t.registry, 'pointer-trail', { x: 0, y: 0 }, {});
    let time = 0;
    const frame = async () => {
      visitor.step(0.1, input);
      time += 0.1;
      return t.pixels((await t.evalGraph(added.graph, added.node.id, { seconds: time, port: 'map' })) as never);
    };
    await frame();
    const at = (y: number) => ({ clientX: 200, clientY: y, pointerType: 'touch', button: 0, target: null, pointerId: 1, timeStamp: 10 });
    on.get('pointerdown')!(at(700));
    for (const y of [550, 400, 250, 100]) on.get('pointermove')!(at(y));
    on.get('pointerup')!(at(100));
    const map = await frame();
    // the middle of the way is marked, not only its two ends
    for (const row of [14, 26, 36, 46, 58]) expect(map.at(36, row)[0], `row ${row}`).toBeGreaterThan(80);
  });
});
