import { describe, expect, it } from 'vitest';
import { harness, LOOP_SEAM_OK } from '../../testing';
import type { ImageValue } from '../../types';
import { compilePicture, DEFAULT_PICTURE_FORMULA, PICTURE_RECIPES, pictureShader, textureNames, validateShader, type WiredPictures } from '../../lib/picture-formula';
import { parseFormula } from '../../lib/point-formula/parse';
import { PICTURE_FUNCTIONS } from '../../lib/picture-formula/language';
import { savePreview } from '../../lib/util-preview';
import node from './picture-formula.node';

const project = { width: 64, height: 48, fps: 10, duration: 2, loop: true };
const A_ONLY: WiredPictures = { A: true, B: false, C: false, D: false };
const ALL: WiredPictures = { A: true, B: true, C: true, D: true };
const defaults = Object.fromEntries(Object.entries(node.params).map(([k, v]) => [k, (v as { default: unknown }).default]));
const summary = (formula: string, wired = ['image']) => node.summary!({ ...defaults, formula } as never, new Set(wired));

const photo = (t: Awaited<ReturnType<typeof harness>>) =>
  t.fromFn(64, 48, (x, y) => [Math.round((x / 63) * 255), Math.round((y / 47) * 200) + 20, Math.round(((x + y) % 32) * 8), 255]);

async function render(formula: string, inputs: Record<string, ImageValue> = {}, params: Record<string, unknown> = {}, seconds = 0) {
  const t = await harness();
  const src = inputs.image ?? photo(t);
  const out = (await t.run('picture-formula', { formula, ...params }, { image: src, ...inputs }, { project, seconds })).image as ImageValue;
  return { t, src, out, px: await t.pixels(out), srcPx: await t.pixels(src) };
}

const differs = (a: Uint8ClampedArray, b: Uint8ClampedArray): boolean => a.some((v, i) => v !== b[i]);

describe('reading the lines (the parser is the one Point Expression uses)', () => {
  it('names the line and a likely word for a typo', () => {
    const c = compilePicture('r = 1\nb = brigth', A_ONLY);
    if (c.ok) throw new Error('should fail');
    expect(c.line).toBe(2);
    expect(c.message).toBe("I don't know the word 'brigth'. Did you mean bright?");
    const d = compilePicture('r = 1\nb = sinn(2)', A_ONLY);
    if (d.ok) throw new Error('should fail');
    expect(d.message).toBe("I don't know the word 'sinn'. Did you mean sin?");
  });

  it('every word and function of the language compiles', () => {
    const words = ['r', 'g', 'b', 'a', 'x', 'y', 'px', 'py', 'width', 'height', 'time', 'frame', 'phase', 'bright', 'v1', 'v2', 'v3', 'v4', 'pi', 'tau'];
    for (const w of words) expect(compilePicture(`t = ${w}`, A_ONLY).ok, w).toBe(true);
    const call = (fn: string, min: number) => `${fn}(${Array.from({ length: min }, (_, i) => `x + ${i}`).join(', ')})`;
    for (const [fn, spec] of Object.entries(PICTURE_FUNCTIONS)) expect(compilePicture(`t = ${call(fn, spec.min)}`, ALL).ok, fn).toBe(true);
  });

  it('read-only words cannot be changed, with a plain reason', () => {
    const c = compilePicture('x = 1', A_ONLY);
    expect(!c.ok && c.message).toMatch(/can be read but not changed/);
    const v = compilePicture('v1 = 1', A_ONLY);
    expect(!v.ok && v.message).toMatch(/slider/);
  });

  it('a reader of a picture that has no wire says which socket to wire', () => {
    const c = compilePicture('r = redB(x, y)', A_ONLY);
    expect(c.ok).toBe(false);
    if (!c.ok) expect(c.message).toBe('Wire a picture into B to use redB. (It shows when you tap Show all inputs.)');
    expect(compilePicture('r = redB(x, y)', { ...A_ONLY, B: true }).ok).toBe(true);
    expect(summary('r = redD(x, y)')).toMatch(/^Line 1: Wire a picture into D to use redD/);
  });

  it('temporary and own names work; a name used before it has a value is refused', () => {
    expect(compilePicture('_t = r\nwobble = _t * 2\nr = wobble', A_ONLY).ok).toBe(true);
    const c = compilePicture('r = wobble', A_ONLY);
    expect(!c.ok && c.message).toMatch(/used before it has a value/);
  });

  it('refuses text that looks like shader or script code, with a plain error and never builds a shader from it', () => {
    const junk = [
      'fn fx(uv: vec2f) -> vec4f { return vec4f(1.0); }',
      'r = 1; } fn evil() { loop {} } //',
      'fetch("https://example.com")',
      'r = eval("1")',
      'let q = 1.0;',
      'r = (1);} @compute @workgroup_size(1) fn main() {',
      'r = 1 ${1+1}',
      'import x from "y"',
    ];
    for (const j of junk) {
      const c = compilePicture(j, ALL);
      expect(c.ok, j).toBe(false);
      if (!c.ok) { expect(c.line).toBeGreaterThanOrEqual(1); expect(c.message.length).toBeGreaterThan(5); }
    }
    // the shared parser, asked directly, also refuses them
    expect(parseFormula('r = 1; } fn evil() {', PICTURE_FUNCTIONS).ok).toBe(false);
  });

  it('keeps the size limits of Point Expression', () => {
    expect(compilePicture('r = 1\n'.repeat(41), A_ONLY).ok).toBe(false);
    expect(compilePicture('r = ' + '1 + '.repeat(600) + '1', A_ONLY).ok).toBe(false);
  });

  it('the generated shader contains none of the words of the formula text except through fixed names', () => {
    const c = compilePicture('zzqq = r * 2\nr = zzqq', A_ONLY);
    if (!c.ok) throw new Error(c.message);
    const wgsl = pictureShader(c.program, A_ONLY);
    expect(wgsl).toContain('w_zzqq');
    expect(wgsl).not.toMatch(/(^|[^_a-z])zzqq/);
  });
});

describe('picture formula node', () => {
  it('changes a picture as soon as it is added (default lines)', async () => {
    const { px, srcPx } = await render(DEFAULT_PICTURE_FORMULA);
    expect(differs(px.data, srcPx.data)).toBe(true);
    // dark pixel: red and blue swapped; bright pixel: unchanged
    const dark = srcPx.at(2, 2), darkOut = px.at(2, 2);
    expect(dark[0] + dark[1] + dark[2]).toBeLessThan(300);
    expect(Math.abs(darkOut[0] - dark[2])).toBeLessThanOrEqual(2);
    expect(Math.abs(darkOut[2] - dark[0])).toBeLessThanOrEqual(2);
    const bright = srcPx.at(60, 44), brightOut = px.at(60, 44);
    expect(Math.abs(brightOut[0] - bright[0])).toBeLessThanOrEqual(2);
  });

  it('r g b a start as the picture and keep its alpha (straight colors, premultiplied output)', async () => {
    const t = await harness();
    const src = t.fromFn(32, 32, () => [200, 100, 50, 128]);
    const { px } = await render('t = 0', { image: src });
    const p = px.at(5, 5);
    expect(p[3]).toBe(128);
    expect(Math.abs(p[0] - 200)).toBeLessThanOrEqual(2);
    expect(Math.abs(p[1] - 100)).toBeLessThanOrEqual(2);
  });

  it('x, y and the sliders work', async () => {
    const { px } = await render('r = x\ng = y\nb = v2\na = 1', {}, { v2: 0.25 });
    expect(Math.abs(px.at(63, 10)[0] - 255 * (63.5 / 64))).toBeLessThanOrEqual(2);
    expect(Math.abs(px.at(10, 47)[1] - 255 * (47.5 / 48))).toBeLessThanOrEqual(2);
    expect(Math.abs(px.at(10, 10)[2] - 64)).toBeLessThanOrEqual(2);
  });

  it('pixel words: px, py, width, height', async () => {
    const { px } = await render('r = px / width\ng = py / height\nb = (width == 64 && height == 48) ? 1 : 0\na = 1');
    expect(Math.abs(px.at(32, 0)[0] - 255 * (32.5 / 64))).toBeLessThanOrEqual(2);
    expect(px.at(0, 0)[2]).toBe(255);
  });

  it('operators, ternary, comparisons and guards stay finite', async () => {
    const { px } = await render('r = 1 / 0\ng = 0 / 0 + 5 % 0\nb = (-8) ^ 0.5 + log(-1) + sqrt(-4)\na = 1');
    for (let i = 0; i < px.data.length; i++) expect(Number.isFinite(px.data[i])).toBe(true);
    expect(px.at(3, 3).slice(0, 3)).toEqual([0, 0, 0]);
    const q = await render('r = (3 > 2) + (2 >= 3) + (1 == 1) * 2 + (1 != 1) + !0\ng = 2 < 3 ? 1 : 0\nb = (-2) ^ 2 / 8\na = 1');
    expect(q.px.at(1, 1)[0]).toBe(255);
    expect(q.px.at(1, 1)[1]).toBe(255);
    expect(Math.abs(q.px.at(1, 1)[2] - 128)).toBeLessThanOrEqual(2);
  });

  it('reads the other pictures with redB / greenC / blueD / alphaB / brightB', async () => {
    const t = await harness();
    const src = photo(t);
    const bPic = t.solid(16, 16, [255, 0, 0, 255]);
    const cPic = t.solid(8, 8, [0, 255, 0, 255]);
    const dPic = t.solid(8, 8, [0, 0, 255, 255]);
    const out = (await t.run('picture-formula', { formula: 'r = redB(x, y)\ng = greenC(x, y)\nb = blueD(x, y)\na = alphaB(x, y) * brightB(x, y) * 0 + 1' }, { image: src, imageB: bPic, imageC: cPic, imageD: dPic }, { project })).image as ImageValue;
    const px = await t.pixels(out);
    expect(px.at(20, 20).slice(0, 4)).toEqual([255, 255, 255, 255]);
    expect([out.width, out.height]).toEqual([64, 48]);
  });

  it('a reader of an unwired picture passes picture A through and says so', async () => {
    const f = 'r = redB(x, y)';
    const { px, srcPx } = await render(f);
    expect(differs(px.data, srcPx.data)).toBe(false);
    expect(summary(f)).toMatch(/^Line 1: Wire a picture into B.*the picture passes through unchanged$/);
  });

  it('a broken formula outputs the unchanged picture A (not black) and says which line', async () => {
    const f = 'r = 1\ng = brigth';
    const { px, srcPx } = await render(f);
    expect(differs(px.data, srcPx.data)).toBe(false);
    expect(summary(f)).toBe("Line 2: I don't know the word 'brigth'. Did you mean bright? · the picture passes through unchanged");
  });

  it('only a formula that uses time, frame or phase reads the clock', async () => {
    const still = await render('r = x', {}, {}, 0);
    const still2 = await render('r = x', {}, {}, 0.7);
    expect(differs(still.px.data, still2.px.data)).toBe(false);
    for (const word of ['time', 'frame', 'phase']) {
      const f = `r = fract(${word} * 0.37 + x)`;
      const c = compilePicture(f, A_ONLY);
      expect(c.ok && c.program.usesTime, word).toBe(true);
      const a = await render(f, {}, {}, 0.1), b = await render(f, {}, {}, 0.6);
      expect(differs(a.px.data, b.px.data), word).toBe(true);
    }
    const c = compilePicture('r = x', A_ONLY);
    expect(c.ok && c.program.usesTime).toBe(false);
  });

  it('rand gives the same number for the same input and different ones for different inputs', async () => {
    const { px } = await render('r = rand(floor(y * 8))\ng = rand(floor(y * 8))\nb = rand(floor(y * 8) + 1)\na = 1');
    expect(px.at(2, 20)[0]).toBe(px.at(50, 20)[0]);
    expect(px.at(2, 20)[0]).toBe(px.at(2, 20)[1]);
    expect(px.at(2, 20)[0]).not.toBe(px.at(2, 20)[2]);
  });

  it('noise is smooth and between 0 and 1 when scaled', async () => {
    const { px } = await render('n = noise(x * 6, y * 6) * 0.5 + 0.5\nr = n\ng = n\nb = n\na = 1');
    const vals = new Set<number>();
    for (let i = 0; i < px.data.length; i += 4) vals.add(px.data[i]);
    expect(vals.size).toBeGreaterThan(10);
  });

  it('every recipe compiles with one picture, renders without error, and visibly changes it', async () => {
    const t = await harness();
    const src = photo(t);
    const srcPx = await t.pixels(src);
    const rows = [];
    for (const rc of PICTURE_RECIPES) {
      const c = compilePicture(rc.code, A_ONLY);
      if (!c.ok) throw new Error(`${rc.label}: ${c.message}`);
      expect(rc.code.split('\n').length, rc.label).toBeLessThanOrEqual(6);
      expect(summary(rc.code), rc.label).not.toMatch(/^Line|passes through/);
      const out = (await t.run('picture-formula', { formula: rc.code }, { image: src }, { project, seconds: 0.3 })).image as ImageValue;
      const px = await t.pixels(out);
      expect(differs(px.data, srcPx.data), rc.label).toBe(true);
      rows.push(px);
    }
    await savePreview('picture-formula-recipes', rows, 4, 2);
  });

  it('every recipe and the default lines produce valid shader text (compile check on the real device)', async () => {
    const t = await harness();
    for (const code of [DEFAULT_PICTURE_FORMULA, ...PICTURE_RECIPES.map((r) => r.code)]) {
      const c = compilePicture(code, ALL);
      if (!c.ok) throw new Error(c.message);
      const wgsl = pictureShader(c.program, ALL);
      expect(await validateShader(t.gpu.device, wgsl, textureNames(c.program, ALL).map((n) => (n === 'A' ? 'img' : `img${n}`))), code).toBeNull();
    }
  });

  it('Wave loops perfectly (phase * tau)', async () => {
    const wave = PICTURE_RECIPES.find((r) => r.label === 'Wave')!.code;
    const t = await harness();
    const rep = await t.loopCheck('picture-formula', { formula: wave }, { image: photo(t) }, { frames: 20, exact: true });
    expect(rep.seam).toBeLessThanOrEqual(LOOP_SEAM_OK);
    expect(rep.motion).toBeGreaterThan(0);
  });

  it('fuzz: random valid formulas always compile on the device and draw finite pictures', async () => {
    const t = await harness();
    const src = photo(t);
    let seed = 12345;
    const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
    const pick = <T,>(a: readonly T[]): T => a[Math.floor(rnd() * a.length)];
    const atoms = ['r', 'g', 'b', 'a', 'x', 'y', 'px', 'py', 'bright', 'time', 'frame', 'phase', 'v1', 'v4', 'pi', 'tau', '0', '1', '0.5', '7', '1e3', '0.001'];
    const f1 = ['sin', 'cos', 'tan', 'abs', 'floor', 'ceil', 'round', 'sqrt', 'exp', 'log', 'fract', 'sign', 'rand', 'noise'];
    const f2 = ['min', 'max', 'pow', 'atan2', 'step', 'redA', 'greenA', 'blueA', 'alphaA', 'brightA'];
    const f3 = ['clamp', 'mix', 'smoothstep'];
    const ops = ['+', '-', '*', '/', '%', '^', '<', '>', '<=', '>=', '==', '!=', '&&', '||'];
    const expr = (d: number): string => {
      if (d <= 0 || rnd() < 0.25) return pick(atoms);
      const k = rnd();
      if (k < 0.3) return `(${expr(d - 1)} ${pick(ops)} ${expr(d - 1)})`;
      if (k < 0.5) return `${pick(f1)}(${expr(d - 1)})`;
      if (k < 0.7) return `${pick(f2)}(${expr(d - 1)}, ${expr(d - 1)})`;
      if (k < 0.85) return `${pick(f3)}(${expr(d - 1)}, ${expr(d - 1)}, ${expr(d - 1)})`;
      if (k < 0.93) return `(${expr(d - 1)} > ${expr(d - 1)} ? ${expr(d - 1)} : ${expr(d - 1)})`;
      return `-${expr(d - 1)}`;
    };
    for (let i = 0; i < 40; i++) {
      const lines = Array.from({ length: 1 + Math.floor(rnd() * 4) }, (_, j) => `${pick(['r', 'g', 'b', 'a', `q${j}`])} ${pick(['=', '+=', '*=', '-='])} ${expr(3)}`);
      const text = lines.join('\n');
      const c = compilePicture(text, A_ONLY);
      if (!c.ok) {
        // the only allowed refusal: a compound line on a name of our own that has no value yet
        expect(c.message, text).toMatch(/before it has a value/);
        continue;
      }
      const wgsl = pictureShader(c.program, A_ONLY);
      expect(await validateShader(t.gpu.device, wgsl, ['img']), text).toBeNull();
      const out = (await t.run('picture-formula', { formula: text }, { image: src }, { project, seconds: 0.4 })).image as ImageValue;
      const px = await t.pixels(out);
      expect(px.data.length).toBe(64 * 48 * 4);
    }
  });
});

describe('picture formula settings', () => {
  it('has the node shape the app expects', () => {
    expect(node.id).toBe('picture-formula');
    expect(Object.keys(node.params)).toEqual(['formula', 'v1', 'v2', 'v3', 'v4']);
    expect(node.guide!.steps.length).toBeLessThanOrEqual(4);
    expect(node.guide!.seeAlso).toEqual(['point-formula', 'custom-shader', 'split-channels']);
    for (const k of ['v1', 'v2', 'v3', 'v4']) expect((node.params as unknown as Record<string, { default: number; min: number; max: number }>)[k]).toMatchObject({ default: 0.5, min: 0, max: 1 });
  });
  it('the summary says what is missing or what it does', () => {
    expect(node.summary!(defaults as never, new Set())).toBe('Wire a picture into Image');
    expect(summary(DEFAULT_PICTURE_FORMULA)).toBe('Runs 4 lines on every pixel · sets r, b');
    expect(summary('r = redB(x, y) + time', ['image', 'imageB'])).toBe('Runs 1 line on every pixel · sets r · looks at B · moves with time');
  });
});
