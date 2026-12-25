/** Pop-up Book: the spreads as text, the paper that never cuts through itself, and drawn (needs the headless graphics device). */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { traceShaders } from '../../../live/trace';
import { loadTranslator } from '../../../live/translate';
import { Registry } from '../../define';
import { createHeadlessDevice } from '../../gpu/gpu';
import { addNode, createGraph } from '../../graph';
import { registerBuiltins } from '../../nodes';
import { harness } from '../../testing';
import type { Host, ImageValue } from '../../types';
import { machinesOf, placeParts } from './book';
import { PD, PW, SEG, wedgeOf, type Wedge } from './mech';
import { DEMO_TEXT, autoSpread, parseSpreads } from './spreads';

const project = { width: 320, height: 200, fps: 25, duration: 4, loop: true };
const run = async (params: Record<string, unknown>, size = project) => {
  const t = await harness();
  const out = (await t.run('popup-book', params, {}, { project: size })).image as ImageValue;
  return { t, out, px: await t.pixels(out) };
};

/** How far (as a length) a point sticks out of the two pages at its radius. */
function outside(x: number, y: number, w: Wedge): number {
  const r = Math.hypot(x, y);
  if (r < 0.15 || r > PW) return 0;
  const j = Math.min(SEG, Math.max(1, (r / PW) * SEG));
  const j0 = Math.min(SEG - 1, Math.floor(j));
  const f = j - j0;
  const lo = w.lo[j0] + (w.lo[j0 + 1] - w.lo[j0]) * f;
  const up = w.up[j0] + (w.up[j0 + 1] - w.up[j0]) * f;
  let d = Math.atan2(y, x) - (up + lo) / 2;
  if (d > Math.PI) d -= Math.PI * 2;
  else if (d < -Math.PI) d += Math.PI * 2;
  return Math.max(0, Math.abs(d) - Math.max(0, up - lo) / 2) * r;
}

describe('Pop-up Book numbers', () => {
  it('reads spreads from text and makes a good one when there are only pictures', () => {
    const s = parseSpreads(DEMO_TEXT);
    expect(s).toHaveLength(4);
    expect(s[0].parts.length).toBeGreaterThan(6);
    expect(parseSpreads('')).toEqual([]);
    expect(parseSpreads('spread A\nfloating wheel #123\ncard photo 1 carriage')[0].parts).toMatchObject([{ shape: 'wheel' }, { shape: 'photo', mask: 'carriage' }]);
    expect(autoSpread(2, 'Title', 'By').parts.length).toBeGreaterThan(4);
  });

  it('no part ever cuts through a page, at any position, wide or tall', () => {
    const specs = [...parseSpreads(DEMO_TEXT), autoSpread(0, 'A', 'B'), autoSpread(1, 'C', 'D')];
    const n = specs.length + 1;
    let worst = 0;
    let seen = 0;
    for (const [k, spec] of specs.entries()) {
      const i = k + 1;
      for (const portrait of [false, true]) {
        const parts = machinesOf(spec, [], portrait);
        for (let step = -20; step <= 20; step++) {
          const w = wedgeOf(i, i + step / 20, n, 0.35);
          if (!w) continue;
          for (const placed of placeParts(parts, w.wedge, step * 0.31, 0.5)) {
            for (let v = 0; v < placed.pos.length; v += 3) {
              if (Math.abs(placed.pos[v + 2]) > PD / 2) continue;
              worst = Math.max(worst, outside(placed.pos[v], placed.pos[v + 1], w.wedge));
              seen++;
            }
          }
        }
      }
    }
    expect(seen).toBeGreaterThan(50000);
    expect(worst).toBeLessThan(0.002);
  });
});

describe('Pop-up Book drawn', () => {
  it('shows a made-up spread at once, with places to click', async () => {
    const { out, px } = await run({});
    expect(out.spots!.length).toBeGreaterThan(2);
    expect(out.spots!.every((s) => s.item === 0)).toBe(true);
    expect(new Set(px.data).size).toBeGreaterThan(80);
  }, 90000);

  it('position, open and a tall picture change it; it repeats with the loop', async () => {
    const a = await run({ position: 1 });
    for (const [params, size] of [[{ position: 0 }, project], [{ position: 1.5 }, project], [{ position: 1, open: 1 }, project], [{ position: 1 }, { ...project, width: 200, height: 420 }]] as const) {
      const b = await run(params, size);
      expect(b.px.data.length === a.px.data.length && b.px.data.every((v, i) => Math.abs(v - a.px.data[i]) < 8)).toBe(false);
    }
    const r = await a.t.loopCheck('popup-book', { position: 1 }, {}, { frames: 12, size: { width: 320, height: 200 }, exact: true });
    expect(r.exactDiff, r.text).toBe(0);
  }, 180000);

  it('runs on a live page: no compute, no storage, every shader translates', async () => {
    const registry = new Registry();
    registerBuiltins(registry);
    const made = addNode({ ...createGraph(), project: { ...createGraph().project, width: 160, height: 100 } }, registry, 'popup-book');
    const host: Host = { assetInfo: () => null, assetFrame: async () => null };
    const traced = await traceShaders({ device: await createHeadlessDevice(), registry, host, graph: made.graph, output: made.node.id, translate: await loadTranslator(readFileSync('public/live/rsmps-shaders.wasm')), samples: [{ seconds: 0, input: {}, canvas: { width: 160, height: 100 }, light: false }] });
    expect(traced.problems).toEqual([]);
    expect(Object.keys(traced.book).length).toBeGreaterThan(4);
  }, 90000);
});
