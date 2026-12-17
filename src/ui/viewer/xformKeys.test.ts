import { describe, expect, it } from 'vitest';
import { cycleLock, hintText, moveAlongAxis, parseTyped, toggleLock, turnOneAxis, turnSign, typeKey } from './xformKeys';
import { lensOf } from './gizmoMath';
import type { CameraValue } from '../../engine/types';

const cam = (over: Partial<CameraValue> = {}): CameraValue => ({ kind: 'camera', projection: 'orthographic', position: [0, 0, -5], target: [0, 0, 0], roll: 0, fov: 50, orthoSize: 4, shift: [0, 0], ...over });

describe('typed numbers', () => {
  it('builds a number key by key', () => {
    let b = '';
    for (const k of ['4', '5', '.', '5', '.']) b = typeKey(b, k)!;
    expect(b).toBe('45.5');
    expect(parseTyped(b)).toBe(45.5);
    expect(typeKey(b, 'Backspace')).toBe('45.');
    expect(typeKey('45', '-')).toBe('-45');
    expect(typeKey('-45', '-')).toBe('45');
    expect(typeKey('', 'q')).toBeNull();
  });
  it('treats nothing as "the mouse decides" and a lone minus as zero', () => {
    expect(parseTyped('')).toBeNull();
    expect(parseTyped('-')).toBe(0);
    expect(parseTyped('.')).toBe(0);
  });
});

describe('axis lock', () => {
  it('cycles any -> x -> y -> z -> any', () => {
    expect([null, 'x', 'y', 'z'].map((a) => cycleLock(a as never))).toEqual(['x', 'y', 'z', null]);
  });
  it('pressing the locked axis again frees it', () => {
    expect(toggleLock('y', 'y')).toBeNull();
    expect(toggleLock('y', 'x')).toBe('x');
    expect(toggleLock(null, 'z')).toBe('z');
  });
});

describe('moving along an axis', () => {
  const l = lensOf(cam(), 800, 800);
  it('follows the mouse along the axis as it looks on screen', () => {
    // orthoSize 4 over 800 px: 1 world unit = 200 px; world +x may point left or right on screen, so compare against y
    const a = moveAlongAxis(l, [0, 0, 0], 'y', 0, -200, 800, 800);
    expect(Math.abs(a)).toBeCloseTo(1, 3);
    expect(moveAlongAxis(l, [0, 0, 0], 'y', 0, 200, 800, 800)).toBeCloseTo(-a, 6);
    expect(moveAlongAxis(l, [0, 0, 0], 'y', 100, 0, 800, 800)).toBeCloseTo(0, 6);
  });
  it('does nothing for an axis that points at the camera', () => {
    expect(moveAlongAxis(l, [0, 0, 0], 'z', 50, 50, 800, 800)).toBe(0);
  });
});

describe('turning about one axis', () => {
  it('changes only that angle', () => {
    expect(turnOneAxis([10, 20, 30], 'y', 45)).toEqual([10, 65, 30]);
  });
  it('flips the direction for an axis that points towards the viewer', () => {
    expect(turnSign({ fwd: [0, 0, 1] }, 'z')).toBe(1);
    expect(turnSign({ fwd: [0, 0, -1] }, 'z')).toBe(-1);
  });
});

describe('hint chip', () => {
  it('says what is happening in plain words', () => {
    const t = hintText({ kind: 'turn', axis: 'y', typed: '', value: '45°' });
    expect(t).toContain('Rotate · Y axis · 45°');
    expect(t).toContain('Esc: cancel');
  });
  it('has no axis keys for 3D size', () => {
    expect(hintText({ kind: 'size', axis: null, typed: '', value: 'x1.5' })).not.toContain('X Y Z');
  });
});
