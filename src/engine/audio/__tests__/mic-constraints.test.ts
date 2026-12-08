import { describe, expect, it } from 'vitest';
import { isPermissionRefusal, isSystemDefaultId, micAttempts, worstMicState } from '../mic-constraints';
import { cloneDefault, resolveParams } from '../params';
import { micStatusLine } from '../../../ui/lib/mic-status';
import microphone from '../../nodes/audio-source/microphone.node';

const off = { echoCancellation: false, noiseSuppression: false, autoGainControl: false };

describe('micAttempts', () => {
  it('system default: our settings first, then a plain request, never an exact id', () => {
    const a = micAttempts('', off);
    expect(a.map((x) => x.label)).toEqual(['default', 'plain']);
    expect(a[0].audio).toEqual(off);
    expect(a[1].audio).toBe(true);
  });
  it('ids that Android lists for the system default are not asked for as exact devices', () => {
    for (const id of ['default', 'communications']) {
      expect(isSystemDefaultId(id)).toBe(true);
      expect(micAttempts(id, off).map((x) => x.label)).toEqual(['default', 'plain']);
    }
  });
  it('a chosen microphone is tried first, with the fallbacks after it', () => {
    const a = micAttempts('abc', { ...off, echoCancellation: true });
    expect(a.map((x) => x.label)).toEqual(['chosen', 'default', 'plain']);
    expect(a[0].audio).toEqual({ echoCancellation: true, noiseSuppression: false, autoGainControl: false, deviceId: { exact: 'abc' } });
  });
  it('only a refusal by the user or system stops the retries', () => {
    expect(isPermissionRefusal('NotAllowedError')).toBe(true);
    expect(isPermissionRefusal('OverconstrainedError')).toBe(false);
    expect(isPermissionRefusal('NotFoundError')).toBe(false);
  });
});

describe('worstMicState', () => {
  it('reports the problem, else ready, else off', () => {
    expect(worstMicState([])).toBe('off');
    expect(worstMicState(['ready', 'ready'])).toBe('ready');
    expect(worstMicState(['ready', 'opening'])).toBe('opening');
    expect(worstMicState(['opening', 'unavailable'])).toBe('unavailable');
    expect(worstMicState(['unavailable', 'blocked', 'ready'])).toBe('blocked');
  });
});

describe('micStatusLine', () => {
  const s = '+16 dB · heard';
  it('never says "heard" before sound is coming in', () => {
    expect(micStatusLine(s, false, 'off')).toBe('Not listening yet: tap Enable audio');
    expect(micStatusLine(s, true, 'off')).not.toMatch(/heard/);
    expect(micStatusLine(s, true, 'opening')).toMatch(/Waiting/);
    expect(micStatusLine(s, true, 'blocked')).toMatch(/blocked/);
    expect(micStatusLine(s, true, 'unavailable')).toMatch(/No microphone/);
  });
  it('keeps the settings once the microphone is open', () => {
    expect(micStatusLine(s, true, 'ready')).toBe('Listening · +16 dB · heard');
  });
});

describe('audio worklet parameters', () => {
  it('cloneDefault copies plain data without structuredClone (absent in the AudioWorklet scope)', () => {
    const src = { c: [0, 1, 0, 1], n: { a: [1, 2] } };
    const c = cloneDefault(src);
    expect(c).toEqual(src);
    expect(c.c).not.toBe(src.c);
  });
  it('resolves a colour-like default with structuredClone missing, as in the worklet', () => {
    const real = globalThis.structuredClone;
    // @ts-expect-error simulate the AudioWorkletGlobalScope
    globalThis.structuredClone = undefined;
    try {
      const def = { ...microphone, params: { ...microphone.params, tint: { type: 'color', default: [1, 0, 0, 1], label: 'Tint' } } };
      expect(resolveParams(def as never, {}).tint).toEqual([1, 0, 0, 1]);
    } finally {
      globalThis.structuredClone = real;
    }
  });
});
