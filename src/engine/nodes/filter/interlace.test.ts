import { describe, expect, it } from 'vitest';
import { harness } from '../../testing';
import { movingBarSource, timeChain } from '../../lib/fx-testutil';

describe('interlace', () => {
  it('moving bar: bands from the two moments show the bar at different x', async () => {
    const t = await harness([movingBarSource()]);
    const { graph, node } = timeChain(t, 'fx-moving-bar', 'interlace', { thickness: 2, gap: 2, darken: 0 });
    const px = await t.pixels((await t.evalGraph(graph, node, { seconds: 1 })) as never); // frame 10: bar at 20; frame 8: bar at 16
    expect(px.at(20, 0)[0]).toBeGreaterThan(200); // band 0 (new)
    expect(px.at(16, 0)[0]).toBeLessThan(60);
    expect(px.at(16, 2)[0]).toBeGreaterThan(200); // band 1 (old)
    expect(px.at(20, 2)[0]).toBeLessThan(60);
    expect(px.at(20, 4)[0]).toBeGreaterThan(200); // band 2 (new)
    expect(px.at(20, 1)[0]).toBeGreaterThan(200); // same band
  });

  it('order bottom swaps which bands are old', async () => {
    const t = await harness([movingBarSource()]);
    const { graph, node } = timeChain(t, 'fx-moving-bar', 'interlace', { thickness: 2, gap: 2, darken: 0, order: 'bottom' });
    const px = await t.pixels((await t.evalGraph(graph, node, { seconds: 1 })) as never);
    expect(px.at(16, 0)[0]).toBeGreaterThan(200);
    expect(px.at(20, 2)[0]).toBeGreaterThan(200);
  });

  it('flicker swaps on alternate frames', async () => {
    const t = await harness([movingBarSource()]);
    const { graph, node } = timeChain(t, 'fx-moving-bar', 'interlace', { thickness: 2, gap: 2, darken: 0, flicker: true });
    const even = await t.pixels((await t.evalGraph(graph, node, { seconds: 1 })) as never); // frame 10, bar 20, old 16
    expect(even.at(20, 0)[0]).toBeGreaterThan(200);
    const odd = await t.pixels((await t.evalGraph(graph, node, { seconds: 1.1 })) as never); // frame 11, bar 22, old (9) 18
    expect(odd.at(18, 0)[0]).toBeGreaterThan(200);
    expect(odd.at(22, 2)[0]).toBeGreaterThan(200);
  });

  it('still picture: no combing, old rows darker by darken; darken 0 is identical', async () => {
    const t = await harness();
    const src = t.fromFn(8, 8, () => [200, 100, 50, 255]);
    const px = await t.pixels((await t.run('interlace', { thickness: 1, darken: 0.5 }, { image: src })).image as never);
    expect(px.at(3, 0)[0]).toBeGreaterThan(195);
    expect(px.at(3, 0)[0]).toBeLessThan(205);
    expect(px.at(3, 1)[0]).toBeGreaterThan(95);
    expect(px.at(3, 1)[0]).toBeLessThan(105);
    const same = await t.pixels((await t.run('interlace', { thickness: 1, darken: 0 }, { image: src })).image as never);
    for (let y = 0; y < 8; y++) expect(same.at(3, y)[0]).toBeGreaterThan(195);
  });

  it('keeps alpha', async () => {
    const t = await harness();
    const clear = await t.pixels((await t.run('interlace', { thickness: 1 }, { image: t.solid(8, 8, [0, 0, 0, 0]) })).image as never);
    expect(clear.at(3, 1)[3]).toBe(0);
  });
});
