import { describe, expect, it } from 'vitest';
import { balloonGlyph } from '../../lib/balloon-font';
import { arrange, strokeField } from '../../lib/inflate';
import { defineNode } from '../../define';
import { goldenHost } from '../../../golden/golden-lib';
import { LOOP_SEAM_OK, harness, type Harness } from '../../testing';
import { sideDroplets } from './chrome-text.node';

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
