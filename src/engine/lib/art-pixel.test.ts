import { describe, expect, it } from 'vitest';
import { harness, type Harness, type Pixels } from '../testing';
import { Registry } from '../define';
import { registerBuiltins } from '../nodes';
import { createGraph, addNode, connect } from '../graph';
import { artPixelParams, canUseOnePixelSize, givesPixelSize, onePixelSizeFor, pixelSizeSources, pixelSizeWire, setPixelSizeSource } from './art-pixel';
import type { ImageValue } from '../types';

/** Random-looking picture: every cell of any grid gets its own colour. */
const noise = (t: Harness, w: number, h: number, unit = 1) =>
  t.fromFn(w, h, (x, y) => {
    const f = (a: number) => Math.floor((Math.sin(a * 12.9898 + x * 78.233 + y * 37.719) * 43758.5453 - Math.floor(Math.sin(a * 12.9898 + x * 78.233 + y * 37.719) * 43758.5453)) * 256);
    return [f(1), f(2), f(3), 255];
  }, unit);

/** A smooth picture with a clear step between any two neighbouring cells of 4 px or more, in both directions. */
const ramp = (t: Harness, w: number, h: number, unit = 1) => t.fromFn(w, h, (x, y) => [Math.round((x * 2.6) % 256), Math.round((x * 1.3 + y * 3.9) % 256), Math.round((y * 3.9) % 256), 255], unit);

/** Columns (x) where more than half of the rows change colour against the column on the left: the vertical cell edges. */
function edgesX(p: Pixels, thresh = 10): number[] {
  const out: number[] = [];
  for (let x = 1; x < p.width; x++) {
    let n = 0;
    for (let y = 0; y < p.height; y++) {
      const a = p.at(x, y);
      const b = p.at(x - 1, y);
      if (Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]) > thresh) n++;
    }
    if (n > p.height / 2) out.push(x);
  }
  return out;
}
function edgesY(p: Pixels, thresh = 10): number[] {
  const out: number[] = [];
  for (let y = 1; y < p.height; y++) {
    let n = 0;
    for (let x = 0; x < p.width; x++) {
      const a = p.at(x, y);
      const b = p.at(x, y - 1);
      if (Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]) > thresh) n++;
    }
    if (n > p.width / 2) out.push(y);
  }
  return out;
}
/** Average distance between the first and the last edge. */
const pitch = (e: number[]) => (e[e.length - 1] - e[0]) / (e.length - 1);

/** Where the ink of a picture sits inside its cells: the circular mean of the ink along x, in px from the start of a cell of width `n`. */
function inkPhaseX(p: Pixels, n: number, light = false): { phase: number; strength: number } {
  let re = 0;
  let im = 0;
  let sum = 0;
  for (let y = 0; y < p.height; y++)
    for (let x = 0; x < p.width; x++) {
      const v = light ? p.at(x, y)[0] : 255 - p.at(x, y)[0];
      const a = (2 * Math.PI * (x + 0.5)) / n;
      re += v * Math.cos(a);
      im += v * Math.sin(a);
      sum += v;
    }
  const ang = Math.atan2(im, re);
  return { phase: ((ang < 0 ? ang + 2 * Math.PI : ang) / (2 * Math.PI)) * n, strength: Math.hypot(re, im) / Math.max(1, sum) };
}

const inkY = (p: Pixels, n: number, light = false) => {
  let re = 0;
  let im = 0;
  let sum = 0;
  for (let y = 0; y < p.height; y++)
    for (let x = 0; x < p.width; x++) {
      const v = light ? p.at(x, y)[0] : 255 - p.at(x, y)[0];
      const a = (2 * Math.PI * (y + 0.5)) / n;
      re += v * Math.cos(a);
      im += v * Math.sin(a);
      sum += v;
    }
  const ang = Math.atan2(im, re);
  return ((ang < 0 ? ang + 2 * Math.PI : ang) / (2 * Math.PI)) * n + 0 * sum;
};

const PLAIN = { edgeAware: false, colorBlend: 0, preBlur: 0, sharpen: 0, keepSize: true };

describe('Pixelate gives its Pixel size', () => {
  it('equals the measured size of one art pixel in every size mode', async () => {
    const t = await harness();
    const img = ramp(t, 96, 64);
    const cases: [string, Record<string, unknown>, number][] = [
      ['fixed-height', { mode: 'fixed-height', value: 8 }, 8],
      ['fixed-width', { mode: 'fixed-width', value: 24 }, 4],
      ['short-side', { mode: 'short-side', value: 16 }, 4],
      ['block-size', { mode: 'block-size', blockSize: 8 }, 8],
      ['block-size 6 (does not divide the frame)', { mode: 'block-size', blockSize: 6 }, 5.9],
    ];
    for (const [name, params, want] of cases) {
      const out = await t.run('pixelate', { ...PLAIN, ...params }, { image: img });
      const px = await t.pixels(out.image as ImageValue);
      const ex = edgesX(px);
      const ey = edgesY(px);
      const size = out.pixelSize as number;
      expect(size, name).toBeCloseTo(want, 0);
      // x and y pitch are each within a tenth of a pixel of the reported size (they differ a little when the frame is not a whole number of blocks)
      expect(Math.abs(pitch(ex) - size), `${name} x`).toBeLessThan(0.15);
      expect(Math.abs(pitch(ey) - size), `${name} y`).toBeLessThan(0.15);
    }
  });

  it('is 1 when it outputs the small picture, and the frame size when it keeps the size or is mixed', async () => {
    const t = await harness();
    const img = noise(t, 96, 64);
    const small = await t.run('pixelate', { ...PLAIN, keepSize: false, mode: 'block-size', blockSize: 8 }, { image: img });
    expect((small.image as ImageValue).width).toBe(12);
    expect(small.pixelSize).toBe(1);
    const mixed = await t.run('pixelate', { ...PLAIN, keepSize: false, mode: 'block-size', blockSize: 8, mix: 0.5 }, { image: img });
    expect((mixed.image as ImageValue).width).toBe(96);
    expect(mixed.pixelSize).toBe(8);
  });

  it('is in unit pixels: the same graph on a 2x frame (unit 2) gives the same number', async () => {
    const t = await harness();
    const a = await t.run('pixelate', { ...PLAIN, mode: 'block-size', blockSize: 8 }, { image: ramp(t, 96, 64, 1) });
    const b = await t.run('pixelate', { ...PLAIN, mode: 'block-size', blockSize: 8 }, { image: ramp(t, 192, 128, 2) });
    expect(a.pixelSize).toBe(8);
    expect(b.pixelSize).toBe(8);
  });
});

describe('Mosaic', () => {
  it('gives its block size, and with On the pixel grid its edges match Pixelate at the same fractional size', async () => {
    const t = await harness();
    const img = ramp(t, 100, 50);
    const pix = await t.run('pixelate', { ...PLAIN, mode: 'block-size', blockSize: 12.5 }, { image: img });
    const want = edgesX(await t.pixels(pix.image as ImageValue));
    const mos = await t.run('mosaic', { block: pix.pixelSize as number, align: true }, { image: img });
    expect(mos.pixelSize).toBeCloseTo(12.5, 3);
    expect(edgesX(await t.pixels(mos.image as ImageValue))).toEqual(want);
    // switch off: rounded to whole texels as before, so the edges are somewhere else
    const old = await t.run('mosaic', { block: 12.5, align: false }, { image: img });
    expect(old.pixelSize).toBe(13);
    expect(edgesX(await t.pixels(old.image as ImageValue))).not.toEqual(want);
  });
});

describe('every pixel effect lines up with the size Pixelate gives', () => {
  it('Quantize and Dither on a grid of that size have their cell edges where Pixelate has them', async () => {
    const t = await harness();
    const img = noise(t, 96, 96);
    const pix = await t.run('pixelate', { ...PLAIN, mode: 'block-size', blockSize: 12 }, { image: img });
    const n = pix.pixelSize as number;
    const want = edgesX(await t.pixels(pix.image as ImageValue));
    expect(want.every((x) => x % 12 === 0)).toBe(true);
    for (const type of ['quantize', 'dither']) {
      const out = await t.run(type, { pixelSize: n, ...(type === 'quantize' ? { levels: 64 } : { method: 'none' }) }, { image: img });
      const e = edgesX(await t.pixels(out.image as ImageValue));
      expect(e.length, type).toBeGreaterThanOrEqual(4);
      expect(e.every((x) => x % 12 === 0), type).toBe(true);
    }
  });

  it('Halftone (On the pixel grid) and Dot Screen centre one dot in each cell, counted from the top left', async () => {
    const t = await harness();
    const grey = t.solid(96, 96, [128, 128, 128, 255]);
    const n = 12;
    const ht = await t.run('halftone', { dotSize: n, align: true, ink: [0, 0, 0, 1], paper: [1, 1, 1, 1], contrast: 1 }, { image: grey });
    const h = await t.pixels(ht.image as ImageValue);
    const px = inkPhaseX(h, n);
    expect(px.strength).toBeGreaterThan(0.05);
    expect(Math.abs(px.phase - n / 2)).toBeLessThan(0.6);
    expect(Math.abs(inkY(h, n) - n / 2)).toBeLessThan(0.6);
    const ds = await t.run('dot-screen', { spacing: n, glow: 0, background: [0, 0, 0, 1], bright: [1, 1, 1, 1], mid: [1, 1, 1, 1] }, { image: grey });
    const d = await t.pixels(ds.image as ImageValue);
    expect(Math.abs(inkPhaseX(d, n, true).phase - n / 2)).toBeLessThan(0.6);
    expect(Math.abs(inkY(d, n, true) - n / 2)).toBeLessThan(0.6);
  });

  it('Halftone: old settings render as before (angle used), the switch off is the default', async () => {
    const t = await harness();
    const img = t.scene(64, 64);
    const old = await t.run('halftone', { dotSize: 8 }, { image: img });
    const explicitOff = await t.run('halftone', { dotSize: 8, align: false }, { image: img });
    expect(await t.diff(old.image as ImageValue, explicitOff.image as ImageValue)).toBe(0);
    const angled0 = await t.run('halftone', { dotSize: 8, angle: 0 }, { image: img });
    const aligned = await t.run('halftone', { dotSize: 8, align: true }, { image: img });
    expect(await t.diff(aligned.image as ImageValue, angled0.image as ImageValue)).toBe(0);
    expect(await t.diff(old.image as ImageValue, aligned.image as ImageValue)).toBeGreaterThan(1);
  });

  it('Pattern: at Angle 0 the checkerboard squares start at the top left, so a wired Pixel size lines up', async () => {
    const t = await harness();
    const frame = t.solid(108, 60, [0, 0, 0, 255]);
    const out = await t.run('pattern', { kind: 'checker', cellSize: 12, colorA: [0, 0, 0, 1], colorB: [1, 1, 1, 1] }, { size: frame });
    const p = await t.pixels(out.image as ImageValue);
    for (let i = 1; i <= 8; i++) expect(Math.abs(p.at(12 * i - 2, 30)[0] - p.at(12 * i + 2, 30)[0])).toBeGreaterThan(200);
    for (let i = 0; i < 8; i++) expect(Math.abs(p.at(12 * i + 3, 30)[0] - p.at(12 * i + 9, 30)[0])).toBeLessThan(5);
  });

  it('ASCII Art (On the pixel grid): a letter covers whole art pixels, so a step at a multiple of Pixel size stays on a cell edge', async () => {
    const t = await harness();
    // 96 x 96, dark on top / left of the step, bright after it. Pixel size 4, 2 pixels per letter: letters are 8 wide.
    const step = (x: number, y: number): [number, number, number, number] => (x >= 48 && y >= 48 ? [255, 255, 255, 255] : [0, 0, 0, 255]);
    const img = t.fromFn(96, 96, step);
    const out = await t.run('ascii-art', { align: true, pixelSize: 4, charPixels: 2, charset: 'custom', custom: ' @', colorMode: 'ink', ink: [1, 1, 1, 1], background: 'black', match: 'brightness', motion: 'still', contrast: 4 }, { image: img });
    const p = await t.pixels(out.image as ImageValue);
    let before = 0;
    for (let y = 0; y < 96; y++) for (let x = 0; x < 96; x++) if ((x < 48 || y < 48) && p.at(x, y)[0] > 20) before++;
    let after = 0;
    for (let y = 48; y < 96; y++) for (let x = 48; x < 96; x++) if (p.at(x, y)[0] > 20) after++;
    expect(before).toBe(0);
    expect(after).toBeGreaterThan(50);
  });
});

describe('the registry', () => {
  const registry = new Registry();
  registerBuiltins(registry);

  it('only Pixelate and Mosaic give a Pixel size; the flagged settings are found without a list', () => {
    const givers = registry.list().filter((d) => d.outputs.pixelSize?.type === 'number').map((d) => d.id).sort();
    expect(givers).toEqual(['mosaic', 'pixelate']);
    const flagged = registry.list().filter((d) => artPixelParams(d).length).map((d) => `${d.id}.${artPixelParams(d).join(',')}`);
    expect(flagged).toEqual(expect.arrayContaining(['pixelate.blockSize', 'mosaic.block', 'halftone.dotSize', 'dot-screen.spacing', 'ascii-art.pixelSize', 'dither.pixelSize', 'quantize.pixelSize', 'pattern.cellSize', 'glitch.block']));
  });

  it('a param never shares its name with an input or an output (new Pixel size outputs and settings)', () => {
    for (const id of ['pixelate', 'mosaic', 'halftone', 'dot-screen', 'ascii-art', 'pattern', 'glitch']) {
      const d = registry.get(id)!;
      for (const k of Object.keys(d.params)) expect(k in d.inputs || k in d.outputs, `${d.id}.${k}`).toBe(false);
    }
  });

  function setup() {
    let g = createGraph('t');
    const add = (type: string, params: Record<string, unknown> = {}) => {
      const r = addNode(g, registry, type, { x: 0, y: 0 }, params);
      g = r.graph;
      return r.node.id;
    };
    return { get g() { return g; }, set g(v) { g = v; }, add };
  }

  it('setPixelSizeSource makes a real wire, switches the grid mode on, and cuts it again', () => {
    const s = setup();
    const pix = s.add('pixelate', { mode: 'block-size', blockSize: 10 });
    const ht = s.add('halftone', { dotSize: 5 });
    expect(givesPixelSize(s.g.nodes.find((n) => n.id === pix)!, registry)).toBe(true);
    expect(pixelSizeSources(s.g, registry, ht, 'dotSize').map((n) => n.id)).toEqual([pix]);
    expect(pixelSizeSources(s.g, registry, pix, 'blockSize')).toEqual([]);
    s.g = setPixelSizeSource(s.g, registry, ht, 'dotSize', pix);
    expect(s.g.edges.map((e) => `${e.from.node}:${e.from.port}>${e.to.node}:${e.to.port}`)).toEqual([`${pix}:pixelSize>${ht}:dotSize`]);
    const node = s.g.nodes.find((n) => n.id === ht)!;
    expect(node.params.align).toBe(true);
    expect(node.params.dotSize).toBe(10);
    expect(pixelSizeWire(s.g, ht, 'dotSize')?.source).toBe(pix);
    s.g = setPixelSizeSource(s.g, registry, ht, 'dotSize', null);
    expect(s.g.edges).toHaveLength(0);
    expect(s.g.nodes.find((n) => n.id === ht)!.params.dotSize).toBe(10);
  });

  it('Use one pixel size: wires every effect to the first Pixelate or Mosaic, or adds a Number named Pixel size', () => {
    const s = setup();
    const a = s.add('halftone', { dotSize: 6 });
    const b = s.add('dot-screen', { spacing: 9 });
    const p = s.add('pixelate', { mode: 'block-size', blockSize: 12 });
    expect(canUseOnePixelSize(s.g, registry, [a, b, p])).toBe(true);
    const r = onePixelSizeFor(s.g, registry, [a, b, p]);
    expect(r.sourceId).toBe(p);
    expect(r.graph.edges.map((e) => `${e.from.node}>${e.to.node}:${e.to.port}`).sort()).toEqual([`${p}>${a}:dotSize`, `${p}>${b}:spacing`].sort());
    // none selected that gives one: a Number named "Pixel size" holding the first effect's size
    const r2 = onePixelSizeFor(s.g, registry, [a, b]);
    const num = r2.graph.nodes.find((n) => n.id === r2.sourceId)!;
    expect(num.type).toBe('value');
    expect(num.label).toBe('Pixel size');
    expect(num.params.value).toBe(6);
    expect(r2.graph.edges).toHaveLength(2);
    expect(r2.graph.nodes.find((n) => n.id === a)!.params.align).toBe(true);
    // an effect upstream of the Pixelate is left alone (no loop)
    let g = s.g;
    g = connect(g, registry, { node: a, port: 'image' }, { node: p, port: 'image' });
    const r3 = onePixelSizeFor(g, registry, [a, b, p]);
    expect(r3.graph.edges.filter((e) => e.from.port === 'pixelSize').map((e) => e.to.node)).toEqual([b]);
  });
});
