/**
 * Keyboard, gamepad and on-screen controls of a playing game, without any framework: the editor's Play game view (ui/viewer/GameDriver.tsx)
 * and the exported web game (play/main.ts) both use it, so a game answers the same buttons in both. While started it publishes the
 * combined `GameControls` every animation frame (`setGameControls`); stopped, it clears them.
 */
import { clearGameControls, combineControls, controlsFromKeys, controlsFromPad, setGameControls, type GameControls } from './game-input';

const KEY_ALIASES: Record<string, string> = { ' ': 'space', spacebar: 'space' };
export const keyName = (e: { key: string }): string => {
  const k = e.key.toLowerCase();
  return KEY_ALIASES[k] ?? k;
};
export const GAME_KEYS = new Set(['arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'w', 'a', 's', 'd', 'space', 'enter', 'shift', 'x', 'z', 'c']);

const typing = (e: KeyboardEvent): boolean => {
  const t = e.target as HTMLElement | null;
  return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
};

export class GameKeys {
  private held = new Set<string>();
  private stickNow: Partial<GameControls> = {};
  private buttons = { a: 0, b: 0, c: 0 };
  private raf = 0;
  private on = false;

  /** `onEscape`: when given, Esc is taken (and the page's own Esc handling is skipped); when absent Esc is left to the browser. */
  constructor(private opts: { onEscape?: () => void } = {}) {}

  setStick(c: Partial<GameControls>): void {
    this.stickNow = c;
  }
  setButton(name: 'a' | 'b' | 'c', on: boolean): void {
    this.buttons[name] = on ? 1 : 0;
  }

  private down = (e: KeyboardEvent) => {
    if (typing(e)) return;
    if (e.key === 'Escape' && this.opts.onEscape) {
      e.preventDefault();
      e.stopImmediatePropagation();
      this.opts.onEscape();
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = keyName(e);
    if (!GAME_KEYS.has(k)) return;
    this.held.add(k);
    e.preventDefault();
    e.stopImmediatePropagation(); // Space must not toggle the timeline, arrows must not step frames or scroll
  };
  private up = (e: KeyboardEvent) => void this.held.delete(keyName(e));
  private clear = () => {
    this.held.clear();
    this.stickNow = {};
    this.buttons = { a: 0, b: 0, c: 0 };
  };
  private frame = () => {
    this.raf = requestAnimationFrame(this.frame);
    const pads = typeof navigator.getGamepads === 'function' ? navigator.getGamepads() : [];
    const pad = Array.from(pads).find((p) => p && p.connected) ?? null;
    setGameControls(combineControls([controlsFromKeys(this.held), controlsFromPad(pad), this.stickNow, this.buttons]));
  };

  start(): void {
    if (this.on) return;
    this.on = true;
    window.addEventListener('keydown', this.down, true);
    window.addEventListener('keyup', this.up, true);
    window.addEventListener('blur', this.clear);
    document.addEventListener('visibilitychange', this.clear);
    this.raf = requestAnimationFrame(this.frame);
  }

  stop(): void {
    if (!this.on) return;
    this.on = false;
    cancelAnimationFrame(this.raf);
    window.removeEventListener('keydown', this.down, true);
    window.removeEventListener('keyup', this.up, true);
    window.removeEventListener('blur', this.clear);
    document.removeEventListener('visibilitychange', this.clear);
    this.clear();
    clearGameControls();
  }
}
