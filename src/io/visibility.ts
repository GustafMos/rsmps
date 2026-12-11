/**
 * Is the app on screen? A phone keeps a page that is switched away from alive for a while: its animation frames stop but timers and the
 * graphics card keep going, so background work (Cache simulation, Fill cache, a simulation catching up) would heat the phone for nothing
 * and then lose the card anyway when the system takes it back. Work pauses while the page is hidden and goes on when it is shown again.
 */
export interface VisibilitySource {
  /** True while the page is not shown (another app or tab is in front, the screen is off). */
  hidden(): boolean;
  /** Called when `hidden()` changes. Returns the way to stop listening. */
  subscribe(fn: (hidden: boolean) => void): () => void;
  /**
   * A phone or tablet (touch first). There even a job the user started pauses while hidden; elsewhere only background work does, so a
   * long export on a computer carries on when the user looks at another tab.
   */
  readonly phone?: boolean;
}

/** The browser's page visibility, or null where there is no page (tests, the command line). */
export function documentVisibility(): VisibilitySource | null {
  if (typeof document === 'undefined' || typeof document.addEventListener !== 'function') return null;
  let phone = false;
  try {
    phone = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  } catch {
    phone = false;
  }
  return {
    phone,
    hidden: () => document.visibilityState === 'hidden',
    subscribe(fn) {
      const on = () => fn(document.visibilityState === 'hidden');
      document.addEventListener('visibilitychange', on);
      return () => document.removeEventListener('visibilitychange', on);
    },
  };
}

/** A visibility source you drive by hand (tests). */
export class ManualVisibility implements VisibilitySource {
  private isHidden = false;
  private listeners = new Set<(hidden: boolean) => void>();
  constructor(readonly phone = true) {}
  hidden(): boolean {
    return this.isHidden;
  }
  set(hidden: boolean): void {
    if (hidden === this.isHidden) return;
    this.isHidden = hidden;
    for (const l of [...this.listeners]) l(hidden);
  }
  subscribe(fn: (hidden: boolean) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
}
