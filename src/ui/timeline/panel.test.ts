import { describe, expect, it, vi } from 'vitest';
import { dragWindow } from './panel';

const target = new EventTarget();
vi.stubGlobal('window', target);
vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined });

describe('dragWindow', () => {
  it('ends the drag on pointer up and on pointer cancel (a finger the browser takes over), and stops listening', () => {
    for (const end of ['pointerup', 'pointercancel']) {
      const move = vi.fn();
      const done = vi.fn();
      dragWindow(move, done);
      target.dispatchEvent(new Event('pointermove'));
      expect(move).toHaveBeenCalledTimes(1);
      target.dispatchEvent(new Event(end));
      expect(done).toHaveBeenCalledTimes(1);
      target.dispatchEvent(new Event('pointermove'));
      expect(move).toHaveBeenCalledTimes(1);
    }
  });
});
