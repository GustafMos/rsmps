import { describe, expect, it } from 'vitest';
import { balloonGlyph } from '../../lib/balloon-font';
import { arrange, arrangeWord, strokeField, TILE_RES } from '../../lib/inflate';
import { SYMBOL_NAMES, symbolField, symbolName } from '../../lib/inflate-symbols';
import { defineNode } from '../../define';
import { goldenHost } from '../../../golden/golden-lib';
import { setLightDevice, setLivePage } from '../../lib/device-class';
import { addNode, createGraph } from '../../graph';
import type { ImageValue } from '../../types';
import { LOOP_SEAM_OK, harness, type Harness } from '../../testing';
import { ballRadius, sideDroplets, swapCurve, wordAt, wordColors } from './chrome-text.node';

/** A finger that is down for the first half second of the project. */
const tapper = defineNode({
  id: 'test-tapper',
  title: 'Tapper',
  category: 'input',
  description: 'test press',
  inputs: {},
  outputs: { out: { type: 'number' } },
  params: {},
  render: (ctx) => ({ out: ctx.time.seconds < 0.5 ? 1 : 0 }),
});

const SIZE = { width: 200, height: 120 };
const small = { project: SIZE };

async function shot(t: Harness, params: Record<string, unknown>, inputs: Record<string, unknown> = {}, opts: Record<string, unknown> = {}) {
  const out = await t.run('chrome-text', params, inputs as never, { ...small, ...opts });
  return (await t.pixels(out.image as never)).data;
}
const differ = (a: Uint8ClampedArray, b: Uint8ClampedArray): number => a.reduce((s, v, i) => s + Math.abs(v - b[i]), 0) / a.length;
const covered = (d: Uint8ClampedArray): number => {
  let n = 0;
  for (let i = 3; i < d.length; i += 4) if (d[i] === 255) n++;
  return n / (d.length / 4);
};

describe('inflated text: letters', () => {
  it('has a glyph for capitals, digits and accented letters', () => {
    for (const ch of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789.,!?ÁÉÍÓÖŐÚÜŰÄÇÑáő') expect(balloonGlyph(ch), ch).not.toBeNull();
    expect(balloonGlyph('Á')!.strokes.length).toBe(2);
    expect(balloonGlyph('∑')).toBeNull();
  });
  it('makes finite distance fields, negative on the stroke', () => {
    for (const ch of 'AŐQ8') {
      const f = strokeField(ch, 1)!;
      expect(f.sdf.every(Number.isFinite)).toBe(true);
      expect(Math.min(...f.sdf)).toBeLessThan(0);
      expect(Math.max(...f.sdf)).toBeGreaterThan(0.1);
    }
  });
  it('gives accented second lines more room', () => {
    const l = (tall: boolean) => ({ adv: 100, field: strokeField('A', 1)!, id: 'A', tall });
    const plain = arrange([[l(false)], [l(false)]], false);
    const marked = arrange([[l(false)], [l(true)]], false);
    const gap = (a: ReturnType<typeof arrange>) => (a.letters[0].y - a.letters[1].y) / a.unit;
    expect(gap(marked)).toBeGreaterThan(gap(plain) + 20);
  });
});

describe('inflated text', () => {
  it('shows shiny letters on its own, the same every time', async () => {
    const t = await harness();
    const a = await shot(t, {});
    const b = await shot(await harness(), {});
    expect(differ(a, b)).toBe(0);
    let dark = 0, colourful = 0;
    for (let i = 0; i < a.length; i += 4) {
      const max = Math.max(a[i], a[i + 1], a[i + 2]), min = Math.min(a[i], a[i + 1], a[i + 2]);
      if (max < 40) dark++;
      if (max - min > 120) colourful++;
    }
    expect(dark).toBeGreaterThan(100);
    expect(colourful).toBeGreaterThan(300);
  });

  it('empty text gives only the background', async () => {
    const t = await harness();
    const d = await shot(t, { text: '  ' });
    expect(d.every((v) => v === 255)).toBe(true);
    const e = await shot(t, { text: '', transparent: true });
    expect(e.every((v) => v === 0)).toBe(true);
  });

  it('can be transparent: clear corners, solid letters', async () => {
    const t = await harness();
    const d = await shot(t, { transparent: true, floor: false, droplets: false });
    expect(d[3]).toBe(0);
    expect(d[d.length - 1]).toBe(0);
    expect(covered(d)).toBeGreaterThan(0.08);
    expect(covered(d)).toBeLessThan(0.6);
  });

  it('mirrors the wired pictures, tinted by the material', async () => {
    const t = await harness();
    const plain = await shot(t, {});
    const red = await shot(t, {}, { reflections: [t.solid(64, 36, [230, 20, 20, 255])] });
    expect(differ(plain, red)).toBeGreaterThan(2);
    expect(differ(plain, await shot(t, { tint: [1, 0.7, 0.2, 1] }))).toBeGreaterThan(1);
    expect(differ(plain, await shot(t, { roughness: 0.8 }))).toBeGreaterThan(1);
  });

  it('melts into a pool at the bottom', async () => {
    const t = await harness();
    const rows = (d: Uint8ClampedArray, y0: number, y1: number) => {
      let n = 0;
      for (let y = y0; y < y1; y++) for (let x = 0; x < SIZE.width; x++) if (d[(y * SIZE.width + x) * 4 + 3] === 255) n++;
      return n;
    };
    const clear = { transparent: true, floor: false };
    const letters = await shot(t, clear);
    const pool = await shot(t, { ...clear, melt: 1 });
    expect(rows(pool, 20, 55)).toBeLessThan(rows(letters, 20, 55) / 4);
    expect(rows(pool, 70, 110)).toBeGreaterThan(400);
  });

  it('is dented by a press at the pointer', async () => {
    const t = await harness();
    const at = { poke: true, text: 'O', droplets: false };
    const calm = await shot(t, at);
    const poked = await shot(t, at, { press: 1, pointerX: 0, pointerY: 0.5 });
    expect(differ(calm, poked)).toBeGreaterThan(0.3);
    expect(differ(calm, await shot(t, at, { press: 0, pointerX: 0, pointerY: 0.5 }))).toBeLessThan(differ(calm, poked));
  });

  it('rings on after the finger lets go, from the history of the press alone', async () => {
    const t = await harness([tapper]);
    const project = { ...SIZE, fps: 30, duration: 6, loop: false };
    const params = { poke: true, text: 'O', droplets: false };
    const press = { node: 'test-tapper' };
    const at = async (seconds: number, inputs: Record<string, unknown>) => shot(t, params, inputs, { project, seconds });
    const rest = await at(3, {});
    expect(differ(rest, await at(0.6, { press }))).toBeGreaterThan(0.1);
    expect(differ(rest, await at(3, { press }))).toBeLessThan(0.05);
  });

  it('inflates a wired picture instead of the text', async () => {
    const t = await harness();
    const d = await shot(t, { transparent: true, floor: false, droplets: false, text: '' }, { shape: t.solid(64, 64, [0, 0, 0, 255]) });
    // an opaque picture of one colour has no shape
    expect(covered(d)).toBe(0);
    const data = new Uint8Array(64 * 64 * 4);
    for (let y = 16; y < 48; y++) for (let x = 16; x < 48; x++) data.set([0, 0, 0, 255], (y * 64 + x) * 4);
    const sq = t.gpu.upload(data, 64, 64, 1);
    t.gpu.retain(sq.texture);
    const e = await shot(t, { transparent: true, floor: false, droplets: false, text: '' }, { shape: sq });
    expect(covered(e)).toBeGreaterThan(0.06);
  });

  it('low quality, tall frames and long text still draw', async () => {
    const t = await harness();
    expect(covered(await shot(t, { quality: 'low', transparent: true }))).toBeGreaterThan(0.05);
    expect(covered(await shot(t, { transparent: true }, {}, { project: { width: 90, height: 190 } }))).toBeGreaterThan(0.05);
    expect(covered(await shot(t, { transparent: true, text: 'ABCDEFGHIJKLMNOPQRSTUVWXYZABCDEF' }))).toBeGreaterThan(0.03);
  });

  it('moves up or down, and in upright pictures moves and grows on its own', async () => {
    const t = await harness();
    const clear = { transparent: true, droplets: false };
    const rows = SIZE.width * 4 * 12;
    const at = await shot(t, clear);
    const up = await shot(t, { ...clear, shift: 0.2 });
    // 0.2 half heights of 120 are 12 rows: the same picture, that much higher
    expect(differ(up.subarray(0, up.length - rows), at.subarray(rows))).toBeLessThan(0.5);
    expect(differ(await shot(t, { ...clear, tallShift: 0.5, tallScale: 1.5 }), at)).toBe(0);
    const tall = { project: { width: 90, height: 190 } };
    const narrow = await shot(t, clear, {}, tall);
    expect(covered(await shot(t, { ...clear, tallScale: 1.4 }, {}, tall))).toBeGreaterThan(covered(narrow) * 1.4);
    const lower = await shot(t, { ...clear, shift: -0.1, tallShift: -0.1 }, {}, tall);
    expect(differ(lower, await shot(t, { ...clear, shift: -0.2 }, {}, tall))).toBe(0);
    expect(differ(lower, narrow)).toBeGreaterThan(1);
  });

  it('on Automatic draws at full size on a phone too', async () => {
    const t = await harness();
    const passes: [string, number][] = [];
    const gpu = t.gpu as unknown as { pass: (o: { label?: string; size: { width: number } }) => unknown };
    const real = gpu.pass.bind(t.gpu);
    gpu.pass = (o) => (passes.push([o.label!, o.size.width]), real(o));
    setLightDevice(true);
    try {
      await shot(t, {});
    } finally {
      setLightDevice(false);
    }
    expect(passes).toContainEqual(['inflate', SIZE.width]);
    expect(passes).toContainEqual(['inflate-shapes', SIZE.width / 2]);
    expect(passes.map((p) => p[0])).not.toContain('inflate-up');
  });

  it('smoothed between half-size shapes (Automatic) looks as when every pixel is marched', async () => {
    const t = await harness();
    const project = { project: { width: 480, height: 320 } };
    for (const more of [{ text: 'SO' }, { text: 'SO', melt: 0.5 }]) {
      const quick = await shot(t, more, {}, project);
      const slow = await shot(t, { ...more, quality: 'high' }, {}, project);
      expect(differ(quick, slow)).toBeLessThan(1);
    }
  });

  it('takes the letters of a font (a stand-in one here: tests have no fonts)', async () => {
    const t = await harness([], goldenHost);
    const font = await shot(t, { lettering: 'font', text: 'AB', transparent: true, floor: false, droplets: false });
    expect(covered(font)).toBeGreaterThan(0.05);
    expect(differ(font, await shot(t, { text: 'AB', transparent: true, floor: false, droplets: false }))).toBeGreaterThan(1);
  });

  it('sways in a loop', async () => {
    const t = await harness();
    const r = await t.loopCheck('chrome-text', { motion: 1.3, text: 'OK' }, {}, { frames: 16, size: { width: 96, height: 64 } });
    expect(r.motion).toBeGreaterThan(0);
    expect(r.seam).toBeLessThanOrEqual(LOOP_SEAM_OK);
  });
});

describe('inflated text: droplets', () => {
  it('stay beside the word all round the loop, so none reads as an accent or a dot', () => {
    const texts = ['DREAM', 'I', 'OK', 'HAPPY\nNEW YEAR'];
    for (const text of texts) {
      const lines = text.split('\n').map((l) => Array.from(l, (ch) => (ch === ' ' ? null : { adv: 100, field: strokeField(ch, 1)!, id: ch, tall: false })));
      const { halfWidth, floor } = arrange(lines, false);
      const textHalf = Math.max(0.5, -floor - 0.3);
      // a 16:9 picture around the default landscape framing
      const frameHalf = Math.max(3.15, halfWidth + 0.57);
      for (let step = 0; step < 64; step++) {
        for (const d of sideDroplets((step / 64) * Math.PI * 2, halfWidth, textHalf, frameHalf, 1)) {
          expect(d.r).toBeGreaterThan(0.012);
          expect(Math.abs(d.x) - d.r, `${text} ${step}`).toBeGreaterThan(halfWidth);
          expect(Math.abs(d.x) + d.r).toBeLessThanOrEqual(frameHalf);
          expect(Math.abs(d.y)).toBeLessThan(textHalf);
        }
      }
    }
  });
});

describe('inflated text: one word per line', () => {
  it('draws every symbol inside its tile', () => {
    expect(SYMBOL_NAMES.length).toBe(14);
    for (const name of SYMBOL_NAMES) {
      const f = symbolField(name, 1)!;
      expect(f.sdf.every(Number.isFinite), name).toBe(true);
      expect(Math.min(...f.sdf), name).toBeLessThan(-0.02);
      expect(f.box[0], name).toBeLessThan(0.49);
      expect(f.box[1], name).toBeLessThan(0.49);
      // nothing touches the border of the tile
      for (let i = 0; i < TILE_RES; i++) {
        for (const k of [i, i * TILE_RES, (TILE_RES - 1) * TILE_RES + i, i * TILE_RES + TILE_RES - 1]) expect(f.sdf[k], name).toBeGreaterThan(0);
      }
    }
    expect(symbolName(':Heart:')).toBe('heart');
    expect(symbolName(':nothing:')).toBeNull();
    expect(symbolName('heart')).toBeNull();
  });

  it('starts and ends a change of words on the plain word', () => {
    expect(swapCurve(0)).toMatchObject({ second: false, melt: 0, gather: 0, spread: 0, spin: 0, mix: 0 });
    const end = swapCurve(1);
    expect(end.second).toBe(true);
    expect(end.melt).toBe(0);
    expect(end.spin).toBeCloseTo(Math.PI * 2, 10);
    expect(end.mix).toBe(1);
    expect(swapCurve(0.5).melt).toBe(1);
  });

  it('wraps the word number', () => {
    expect(wordAt(0, 3)).toEqual({ word: 0, next: 1, f: 0 });
    expect(wordAt(5, 3)).toEqual({ word: 2, next: 0, f: 0 });
    expect(wordAt(-1, 3)).toEqual({ word: 2, next: 0, f: 0 });
    expect(wordAt(2.25, 3)).toEqual({ word: 2, next: 0, f: 0.25 });
    // one ball is as big from any number of drops
    expect(ballRadius(1, 0.8)).toBe(0.8);
    expect(ballRadius(6, 0.8)).toBeLessThan(ballRadius(3, 0.8));
    expect(wordColors('#ff0000 #0000ff 1', 0)).toEqual({ a: [1, 0, 0], b: [0, 0, 1], wash: 1 });
    expect(wordColors('#ff0000 #0000ff', 1)).toBeNull();
  });

  it('stacks a short word and pairs a long one when the picture is tall', () => {
    const l = (ch: string) => ({ adv: 100, field: strokeField(ch, 1)!, id: ch });
    const short = arrangeWord(['A', 'B', 'C'].map(l), true);
    expect(short.letters.map((p) => p.row)).toEqual([0, 1, 2]);
    expect(short.letters[0].y).toBeGreaterThan(short.letters[1].y);
    expect(arrangeWord(['A', 'B', 'C', 'D', 'E', 'F'].map(l), true).letters.map((p) => p.row)).toEqual([0, 0, 1, 1, 2, 2]);
    expect(new Set(arrangeWord(['A', 'B', 'C'].map(l), false).letters.map((p) => p.row)).size).toBe(1);
  });

  it('draws the chosen line, the same after going round, and the next word after a change', async () => {
    const t = await harness();
    const p = { perLine: true, text: 'OK\n:heart:', droplets: false };
    const first = await shot(t, p);
    expect(differ(first, await shot(t, { ...p, index: 2 }))).toBe(0);
    const heart = await shot(t, { ...p, index: 1 });
    expect(differ(first, heart)).toBeGreaterThan(3);
    expect(differ(heart, await shot(t, { ...p, index: 1.999999 }))).toBeGreaterThan(3);
    expect(differ(first, await shot(t, { ...p, index: 1.999999 }))).toBeLessThan(1);
    // in the middle of a change it is one ball, neither word
    const half = await shot(t, { ...p, index: 0.5 });
    expect(differ(half, first)).toBeGreaterThan(3);
    expect(differ(half, heart)).toBeGreaterThan(3);
  });

  it('takes colours per word and the pictures of the next word', async () => {
    const t = await harness();
    const p = { perLine: true, text: 'OK\nNO', droplets: false };
    const plain = await shot(t, p);
    expect(differ(plain, await shot(t, { ...p, colors: '#00ff00 #00ff00 1' }))).toBeGreaterThan(1);
    const red = t.solid(64, 36, [230, 20, 20, 255]);
    const blue = t.solid(64, 36, [20, 20, 230, 255]);
    const inputs = { reflections: [red], reflectionsNext: [blue] };
    expect(differ(await shot(t, p, inputs), await shot(t, p, { reflections: [red] }))).toBe(0);
    // near the end of the change the next pictures are the ones mirrored
    expect(differ(await shot(t, { ...p, index: 0.9 }, inputs), await shot(t, { ...p, index: 0.9 }, { reflections: [red] }))).toBeGreaterThan(1);
  });
});

describe('inflated text: springy letters', () => {
  const p = { perLine: true, poke: true, hands: true, text: 'OK\n:heart:', droplets: false, floor: false, transparent: true };
  /** One node that stays, asked again and again: its letters keep swinging from one picture to the next. */
  async function live(params: Record<string, unknown> = {}) {
    const t = await harness();
    const graph = createGraph('test');
    graph.project = { ...graph.project, ...SIZE };
    const added = addNode(graph, t.registry, 'chrome-text', { x: 0, y: 0 }, { ...p, ...params });
    const at = async (seconds: number, more: Record<string, unknown> = {}) => {
      const g = { ...added.graph, nodes: added.graph.nodes.map((n) => ({ ...n, params: { ...n.params, ...more } })) };
      return (await t.evalGraph(g, added.node.id, { seconds })) as ImageValue;
    };
    return { t, at, pixels: async (seconds: number, more: Record<string, unknown> = {}) => (await t.pixels(await at(seconds, more))).data };
  }

  it('a change of words is not thrown away when the same moment is asked twice', async () => {
    const once = await live();
    for (const [s, index] of [[1, 0], [1.1, 0.2], [1.2, 0.6]]) await once.at(s, { index });
    const smooth = await once.pixels(1.3, { index: 1 });
    const twice = await live();
    for (const [s, index] of [[1, 0], [1.1, 0.2], [1.1, 0.3], [1.2, 0.5], [1.2, 0.6]]) await twice.at(s, { index });
    const doubled = await twice.pixels(1.3, { index: 1 });
    expect(differ(smooth, doubled)).toBeLessThan(1);
    // still on the way: not the second word standing at rest
    expect(differ(doubled, await (await live()).pixels(1.3, { index: 1 }))).toBeGreaterThan(3);
  });

  it('melts into a puddle along the bottom and springs back', async () => {
    const { pixels } = await live();
    const rows = (d: Uint8ClampedArray, y0: number, y1: number) => covered(d.subarray(y0 * SIZE.width * 4, y1 * SIZE.width * 4));
    let s = 1;
    const run = async (melt: number, seconds: number) => {
      let d = await pixels(s, { melt });
      for (const end = s + seconds; s < end; s += 1 / 15) d = await pixels(s, { melt });
      return d;
    };
    const letters = await run(0, 0.2);
    const pool = await run(1, 2);
    expect(rows(pool, 20, 80)).toBeLessThan(0.01);
    expect(rows(pool, 114, 120)).toBeGreaterThan(0.9);
    const back = await run(0, 2.5);
    expect(rows(back, 20, 80)).toBeGreaterThan(rows(letters, 20, 80) / 2);
    expect(rows(back, 114, 120)).toBeLessThan(0.1);
  });

  it('keeps the puddle at the bottom when everything is moved', async () => {
    const { pixels } = await live({ shift: 0.4 });
    let d = await pixels(1, { melt: 1 });
    for (let s = 1; s < 3; s += 1 / 15) d = await pixels(s, { melt: 1 });
    expect(covered(d.subarray(114 * SIZE.width * 4))).toBeGreaterThan(0.9);
  });

  it('gives the balloons to a live page as things the pointer can be over', async () => {
    const { t, at } = await live();
    expect((await at(1)).spots).toBeUndefined();
    setLivePage(t.gpu.device, true);
    try {
      const spots = (await at(1.1)).spots!;
      expect(spots.length).toBe(2);
      expect(spots[0].quad[0]).toBeLessThan(spots[1].quad[0]);
    } finally {
      setLivePage(t.gpu.device, false);
    }
  });
});
