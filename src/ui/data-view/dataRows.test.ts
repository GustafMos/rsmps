import { describe, expect, it } from 'vitest';
import { makePoints } from '../../engine/lib/points';
import { cellText, chooseSource, dataColumns, formatNumber, headerLine, plainName, toPointsSync, visibleRange, withCommas } from './dataRows';

const pts = () =>
  makePoints(new Float32Array([0, 1, 2, 3.14159, -0, 5]), {
    mine: { size: 1, data: new Float32Array([7, 8]) },
    Cd: { size: 4, data: new Float32Array([1, 0, 0, 1, 0, 1, 0, 1]) },
    id: { size: 1, data: new Float32Array([0, 1]) },
  });

describe('data view rows', () => {
  it('uses plain names and keeps custom ones', () => {
    expect(plainName('Cd')).toBe('Color');
    expect(plainName('uv')).toBe('Picture spot');
    expect(plainName('wobble')).toBe('wobble');
  });
  it('orders columns: known values first, then custom', () => {
    expect(dataColumns(pts()).map((c) => c.title)).toEqual(['Color', 'Number', 'mine']);
    expect(dataColumns(pts())[0].swatch).toBe(true);
  });
  it('formats numbers', () => {
    expect(formatNumber(3.14159)).toBe('3.142');
    expect(formatNumber(-0)).toBe('0');
    expect(formatNumber(NaN)).toBe('-');
    expect(cellText(pts(), 'position', 1)).toBe('3.142  0  5');
  });
  it('picks the visible rows', () => {
    expect(visibleRange(0, 100, 20, 1_000_000, 0)).toEqual({ first: 0, last: 5 });
    expect(visibleRange(2000, 100, 20, 1_000_000, 2)).toEqual({ first: 98, last: 107 });
    expect(visibleRange(0, 100, 20, 0)).toEqual({ first: 0, last: 0 });
    expect(visibleRange(900, 100, 20, 50, 3).last).toBe(50);
  });
  it('chooses what to show', () => {
    expect(chooseSource({ a: { type: 'model' }, b: { type: 'points' } })).toEqual({ kind: 'points', port: 'b', shownAs: null });
    expect(chooseSource({ a: { type: 'model' } }).kind).toBe('model');
    expect(chooseSource({ a: { type: 'image' } }).kind).toBe('picture');
    expect(chooseSource({ a: { type: 'number' } }).kind).toBe('none');
  });
  it('writes the header in plain words', () => {
    const p = makePoints(new Float32Array(3), {}, { tris: new Uint32Array(6) });
    expect(headerLine('3D Object', p, chooseSource({ m: { type: 'model' } }))).toBe('3D Object: 1 point (corners of the model), 2 faces, shown as points');
    expect(headerLine('Draw Points input', makePoints(new Float32Array(12400 * 3)), { kind: 'points', port: 'p', shownAs: null })).toBe('Draw Points input: 12,400 points');
    expect(withCommas(1206)).toBe('1,206');
  });
  it('converts a path', () => {
    const p = toPointsSync({ kind: 'path', pts: [[0, 0, 0], [1, 0, 0]], closed: false, length: 1 });
    expect(p?.count).toBe(2);
    expect(toPointsSync({ kind: 'image' })).toBeNull();
  });
});
