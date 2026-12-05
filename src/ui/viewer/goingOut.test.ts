import { describe, expect, it } from 'vitest';
import { goingOutOf, orbitBlockedReason, readGoingOut } from './goingOut';
import { createStore } from '../store/createStore';

describe('goingOutOf', () => {
  it('is null when nothing captures the picture', () => {
    expect(goingOutOf({ open: false }, { phase: 'idle' }, { phase: 'idle' })).toBeNull();
    expect(goingOutOf({ open: false }, { phase: 'idle' }, { phase: 'rendering' })).toBeNull();
  });
  it('names what is active', () => {
    expect(goingOutOf({ open: true }, { phase: 'idle' }, { phase: 'idle' })).toBe('output');
    expect(goingOutOf({ open: false }, { phase: 'starting' }, { phase: 'idle' })).toBe('stream');
    expect(goingOutOf({ open: false }, { phase: 'live' }, { phase: 'idle' })).toBe('stream');
    expect(goingOutOf({ open: false }, { phase: 'idle' }, { phase: 'recording' })).toBe('recording');
    expect(goingOutOf({ open: true }, { phase: 'live' }, { phase: 'recording' })).toBe('stream');
  });
  it('reads the three stores', () => {
    const output = createStore({ open: false });
    const stream = createStore({ phase: 'idle' });
    const recorder = createStore({ phase: 'idle' });
    const live = { output: { store: output }, stream: { store: stream }, recorder: { store: recorder } } as never;
    expect(readGoingOut(live)).toBeNull();
    output.set({ open: true });
    expect(readGoingOut(live)).toBe('output');
  });
  it('words the reason in plain language', () => {
    expect(orbitBlockedReason('output')).toContain('Output window is open');
    expect(orbitBlockedReason('stream')).toContain('you are live');
    expect(orbitBlockedReason('recording')).toContain('recording is running');
  });
});
