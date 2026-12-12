import { describe, expect, it } from 'vitest';
import type { PointsValue } from '../../types';
import { compileFormula, formulaProblem, runFormula, parseFormula, MAX_TEXT, MAX_LINES } from './index';

const cloud = (): PointsValue => ({
  kind: 'points',
  count: 4,
  P: new Float32Array([0, 0, 0, 1, 0, 0, 1, 2, 0, 0, 2, 4]),
  attrs: { Cd: { size: 4, data: new Float32Array([1, 0, 0, 1, 0, 1, 0, 1, 0, 0, 1, 1, 1, 1, 0, 1]) }, size: { size: 1, data: new Float32Array([0.1, 0.2, 0.3, 0.4]) } },
});
const clock = { time: 1.5, frame: 36, phase: 0.25 };
const run = (text: string, pv = cloud(), c = clock): PointsValue => {
  const k = compileFormula(text);
  if (!k.ok) throw new Error(`Line ${k.line}: ${k.message}`);
  return runFormula(pv, k.program, c);
};
/** Value of `expr` for point 0 via a custom value. */
const val = (expr: string, pv = cloud()): number => Array.from(run(`out = ${expr}`, pv).attrs.out.data)[0];

describe('point formula parser', () => {
  it('follows the usual order of sums', () => {
    expect(val('1 + 2 * 3')).toBe(7);
    expect(val('(1 + 2) * 3')).toBe(9);
    expect(val('2 ^ 3 ^ 2')).toBe(512);
    expect(val('-2 ^ 2')).toBe(-4);
    expect(val('2 ^ -1')).toBe(0.5);
    expect(val('10 - 4 - 3')).toBe(3);
    expect(val('7 % 4')).toBe(3);
    expect(val('-1 % 4')).toBe(3);
    expect(val('1 + 2 < 4 ? 10 : 20')).toBe(10);
    expect(val('1 > 2 ? 10 : 2 > 1 ? 30 : 40')).toBe(30);
    expect(val('1 < 2 && 2 < 1 || 1')).toBe(1);
    expect(val('!0 + !5')).toBe(1);
    expect(val('1 == 1')).toBe(1);
    expect(val('1 != 1')).toBe(0);
    expect(val('1 <= 1')).toBe(1);
    expect(val('.5 + 1e2')).toBe(100.5);
  });

  it('separates statements with new lines and ;, and ignores # notes', () => {
    const r = run('# hello\nx = 1 ; y = 2 # note\n\n z = 3;');
    expect(Array.from(r.P.slice(0, 3))).toEqual([1, 2, 3]);
  });

  it('shows the line number and a plain message for every kind of mistake', () => {
    expect(formulaProblem('y = 1\nx = sinn(2)')).toBe("Line 2: I don't know the word 'sinn'. Did you mean sin?");
    expect(formulaProblem('y = heigth01')).toBe("Line 1: I don't know the word 'heigth01'. Did you mean height01?");
    expect(formulaProblem('\n\ny = (1 + 2')).toMatch(/^Line 3: A bracket/);
    expect(formulaProblem('y = 1 +')).toMatch(/^Line 1: The line stops too early/);
    expect(formulaProblem('y = clamp(1, 2)')).toBe("Line 1: 'clamp' needs three numbers (value, lowest, highest), but I found 2.");
    expect(formulaProblem('time = 3')).toBe("Line 1: 'time' can be read but not changed.");
    expect(formulaProblem('selected = 1')).toMatch(/Select Points/);
    expect(formulaProblem('y = 3 @ 2')).toBe("Line 1: I don't understand the sign '@'.");
    expect(formulaProblem('y + 1')).toMatch(/^Line 1: Each line should look like/);
    expect(formulaProblem('y == 1')).toMatch(/one =/);
    expect(formulaProblem('y = sin')).toMatch(/needs brackets/);
    expect(formulaProblem('y = a ? 1')).toMatch(/needs a :/);
    expect(formulaProblem('y = 2x')).toMatch(/Put \* between/);
    expect(formulaProblem('y = _k')).toMatch(/before it has a value/);
    expect(formulaProblem('y = 1 2')).toMatch(/Two things are stuck/);
    expect(formulaProblem('min = 1')).toMatch(/I don't know the word 'min'|function/);
    expect(formulaProblem('y = 1')).toBeNull();
    expect(formulaProblem('')).toBeNull();
  });

  it('never throws, whatever the text', () => {
    for (const t of ['(', ')', '?', '=', ';;;', '\n\n', 'y = ((((', '1e999', 'y = 1e999', '\u0000', 'y = "a"', 'x = `${1}`', 'y = 1 ? 2 ? 3', '%', 'x y z']) {
      expect(() => parseFormula(t)).not.toThrow();
      expect(() => compileFormula(t)).not.toThrow();
    }
  });

  it('rejects text that tries to reach into the program', () => {
    for (const t of ['constructor = 1', '__proto__ = 1', 'y = constructor', 'y = __proto__', 'toString = 1', 'y = hasOwnProperty', 'y = constructor(1)', 'y = eval(1)', 'y = Function(1)', 'y = [1]', 'y = a.b', 'y = x["a"]', 'y = (1)(2)', 'y = import(1)', 'y = {}']) {
      expect(compileFormula(t).ok, t).toBe(false);
    }
    // plain words like these are just names of values the points do not have: they read as 0
    expect(val('this + window + process')).toBe(0);
    // a custom value can never be called __proto__ on the points
    const r = run('wobble = 1');
    expect(Object.getPrototypeOf(r.attrs)).toBe(Object.prototype);
    expect(Object.keys(r.attrs)).toContain('wobble');
  });

  it('limits length, lines and nesting', () => {
    expect(compileFormula('y = ' + '1 + '.repeat(MAX_TEXT) + '1').ok).toBe(false);
    expect(formulaProblem('y = 1\n'.repeat(MAX_LINES + 1))).toMatch(/too many lines/);
    expect(formulaProblem('y = 1;'.repeat(41))).toMatch(/too many/);
    expect(formulaProblem('y = ' + '('.repeat(200) + '1' + ')'.repeat(200))).toMatch(/nested/);
    expect(formulaProblem('y = ' + '-'.repeat(500) + '1')).toMatch(/nested/);
    expect(formulaProblem('y = ' + 'a ? 1 : '.repeat(100) + '1')).toMatch(/nested/);
  });
});

describe('point formula functions', () => {
  it('every function gives the right number', () => {
    const cases: [string, number][] = [
      ['sin(0)', 0], ['cos(0)', 1], ['tan(0)', 0], ['abs(-3)', 3], ['floor(1.7)', 1], ['ceil(1.2)', 2], ['round(1.5)', 2], ['sqrt(9)', 3], ['sqrt(-1)', 0],
      ['exp(0)', 1], ['log(1)', 0], ['log(-1)', 0], ['fract(1.25)', 0.25], ['fract(-0.25)', 0.75], ['sign(-4)', -1], ['min(1, 2)', 1], ['max(1, 2)', 2], ['pow(2, 10)', 1024],
      ['atan2(1, 1)', Math.PI / 4], ['step(0.5, 0.7)', 1], ['step(0.5, 0.2)', 0], ['clamp(5, 0, 1)', 1], ['clamp(-5, 0, 1)', 0], ['mix(10, 20, 0.25)', 12.5],
      ['smoothstep(0, 1, 0.5)', 0.5], ['smoothstep(0, 1, 2)', 1], ['smoothstep(0, 1, -2)', 0], ['length(3, 4)', 5], ['length(2, 3, 6)', 7], ['length(-3)', 3],
      ['dist(0, 0, 3, 4)', 5], ['dist(0, 0, 0, 2, 3, 6)', 7], ['pi', Math.PI], ['tau', Math.PI * 2], ['1 / 0', 0], ['5 % 0', 0],
    ];
    for (const [e, want] of cases) expect(val(e), e).toBeCloseTo(want, 6);
  });

  it('rand is steady, between 0 and 1, and different for different numbers', () => {
    const r = run('out = rand(index)').attrs.out.data;
    expect(Array.from(r)).toEqual(Array.from(run('out = rand(index)').attrs.out.data));
    expect(new Set(Array.from(r)).size).toBe(4);
    for (const v of r) { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThan(1); }
    expect(val('rand(1.5)')).not.toBe(val('rand(1)'));
  });

  it('noise is smooth and between -1 and 1', () => {
    const a = val('noise(0.3, 0.4, 0.5)');
    expect(Math.abs(a)).toBeLessThanOrEqual(1);
    expect(Math.abs(val('noise(0.3001, 0.4, 0.5)') - a)).toBeLessThan(0.01);
    expect(val('noise(0.3, 0.4, 0.5)')).toBe(a);
    expect(Number.isFinite(val('noise(2)'))).toBe(true);
  });
});

describe('point formula writes', () => {
  it('writes every attribute and leaves the input untouched', () => {
    const pv = cloud();
    const before = JSON.stringify([Array.from(pv.P), Array.from(pv.attrs.Cd.data), Array.from(pv.attrs.size.data)]);
    const r = run('x = 1; y = 2; z = 3; r = 0.1; g = 0.2; b = 0.3; a = 0.4; size = 0.5; nx = 1; ny = 2; nz = 3; age = 9', pv);
    for (let i = 0; i < 4; i++) {
      expect(Array.from(r.P.slice(i * 3, i * 3 + 3))).toEqual([1, 2, 3]);
      expect(Array.from(r.attrs.Cd.data.slice(i * 4, i * 4 + 4)).map((v) => +v.toFixed(5))).toEqual([0.1, 0.2, 0.3, 0.4]);
      expect(r.attrs.size.data[i]).toBeCloseTo(0.5);
      expect(Array.from(r.attrs.N.data.slice(i * 3, i * 3 + 3))).toEqual([1, 2, 3]);
      expect(r.attrs.age.data[i]).toBe(9);
    }
    expect(r.attrs.N.size).toBe(3);
    expect(JSON.stringify([Array.from(pv.P), Array.from(pv.attrs.Cd.data), Array.from(pv.attrs.size.data)])).toBe(before);
  });

  it('changing one colour channel keeps the rest, and size starts from the default when there is none', () => {
    const r = run('g = 0.5');
    expect(Array.from(r.attrs.Cd.data.slice(0, 4))).toEqual([1, 0.5, 0, 1]);
    const bare: PointsValue = { kind: 'points', count: 2, P: new Float32Array([0, 0, 0, 1, 0, 0]), attrs: {} };
    const s = run('size = size * 2', bare);
    expect(s.attrs.size.data[0]).toBeGreaterThan(0);
    const c = run('r = 0.2', bare);
    expect(Array.from(c.attrs.Cd.data.slice(0, 4)).map((v) => +v.toFixed(5))).toEqual([0.2, 1, 1, 1]);
  });

  it('lines see what earlier lines did, and += style lines work', () => {
    const r = run('x = x + 1\nx = x * 2\ny += 3\ny *= 2\nz -= 1\n_t = 4\nz /= _t');
    expect(Array.from(r.P.slice(3, 6))).toEqual([4, 6, -0.25]);
  });

  it('creates a new value for an unknown name, and reads it back', () => {
    const r = run('wobble = index * 2\nsize = wobble + 1');
    expect(Array.from(r.attrs.wobble.data)).toEqual([0, 2, 4, 6]);
    expect(r.attrs.wobble.size).toBe(1);
    expect(Array.from(r.attrs.size.data)).toEqual([1, 3, 5, 7]);
    // an existing custom value is read and changed in place
    const first = run('heat = index');
    const again = run('heat = heat + 10', first);
    expect(Array.from(again.attrs.heat.data)).toEqual([10, 11, 12, 13]);
    expect(Array.from(first.attrs.heat.data)).toEqual([0, 1, 2, 3]);
    // reading a custom value the points do not have gives 0
    expect(val('missing + 1')).toBe(1);
  });

  it('helper names starting with _ are not kept', () => {
    const r = run('_k = 5\nx = _k');
    expect(Object.keys(r.attrs)).not.toContain('_k');
    expect(r.P[0]).toBe(5);
    expect(Object.keys(r.attrs).sort()).toEqual(['Cd', 'size']);
  });

  it('time, frame, phase, count, index, id and height01 / width01 / depth01 work', () => {
    expect(val('time')).toBe(1.5);
    expect(val('frame')).toBe(36);
    expect(val('phase')).toBe(0.25);
    expect(val('count')).toBe(4);
    const idx = run('out = index').attrs.out.data;
    expect(Array.from(idx)).toEqual([0, 1, 2, 3]);
    expect(Array.from(run('out = height01').attrs.out.data)).toEqual([0, 0, 1, 1]);
    expect(Array.from(run('out = width01').attrs.out.data)).toEqual([0, 1, 1, 0]);
    expect(Array.from(run('out = depth01').attrs.out.data)).toEqual([0, 0, 0, 1]);
    const withId = { ...cloud(), attrs: { ...cloud().attrs, id: { size: 1 as const, data: new Float32Array([10, 11, 12, 13]) } } };
    expect(Array.from(run('out = id', withId).attrs.out.data)).toEqual([10, 11, 12, 13]);
    expect(Array.from(run('out = id').attrs.out.data)).toEqual([0, 1, 2, 3]);
  });

  it('reads selected when the points carry it, 0 otherwise', () => {
    const withSel = { ...cloud(), attrs: { ...cloud().attrs, selected: { size: 1 as const, data: new Float32Array([1, 0, 1, 0]) } } };
    expect(Array.from(run('out = selected', withSel).attrs.out.data)).toEqual([1, 0, 1, 0]);
    expect(Array.from(run('out = selected').attrs.out.data)).toEqual([0, 0, 0, 0]);
  });

  it('flags usesTime only when a time word is read, and bad numbers become 0', () => {
    const a = compileFormula('y = y + 1');
    const b = compileFormula('y = sin(phase)');
    const c = compileFormula('y = frame');
    expect(a.ok && a.program.usesTime).toBe(false);
    expect(b.ok && b.program.usesTime).toBe(true);
    expect(c.ok && c.program.usesTime).toBe(true);
    const r = run('x = pow(-1, 0.5)\ny = log(0) \nz = 1e300 * 1e300');
    expect(Array.from(r.P.slice(0, 3))).toEqual([0, 0, 0]);
    expect(Array.from(r.P).every(Number.isFinite)).toBe(true);
  });

  it('keeps faces, origin and other values, and drops the card copy', () => {
    const pv = { ...cloud(), tris: new Uint32Array([0, 1, 2]), key: 'k', from: { kind: 'path' as const, closed: false } };
    const r = run('y = y + 1', pv);
    expect(r.tris).toBe(pv.tris);
    expect(r.from).toBe(pv.from);
    expect(r.attrs.Cd).toBe(pv.attrs.Cd);
    expect(r.key).toBeUndefined();
  });

  it('is fast enough for 300,000 points', () => {
    const n = 300_000;
    const P = new Float32Array(n * 3);
    for (let i = 0; i < P.length; i++) P[i] = Math.sin(i);
    const pv: PointsValue = { kind: 'points', count: n, P, attrs: {} };
    const t = performance.now();
    run('y = y + sin(x * 3 + phase * tau) * 0.2\nsize = 0.05 + rand(id) * 0.05\nr = height01\nb = 1 - height01', pv);
    expect(performance.now() - t).toBeLessThan(3000);
  });
});
