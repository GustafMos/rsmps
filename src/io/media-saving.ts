/**
 * Which imported files are still on their way into the browser's storage. The list is written synchronously to sessionStorage, so a
 * page that closes too early can name what was lost on the next start. sessionStorage on purpose: per tab, survives a reload.
 */
export const SAVING_KEY = 'rsmps.media.saving';

export interface SavingItem {
  id: string;
  name: string;
  /** Guarded like any write, but never named to the user (hidden working files, renames). */
  silent?: boolean;
}

interface Listed {
  id: string;
  name: string;
}

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export class MediaSaving {
  private pending = new Map<string, SavingItem & { count: number }>();
  /** The list the previous page left, kept in storage until `takeLost` has reported it. */
  private previous: Listed[];
  private listeners = new Set<(busy: number) => void>();

  constructor(private storage: Store | null) {
    this.previous = this.read();
  }

  /** Files (or writes) in flight. */
  get busy(): number {
    return this.pending.size;
  }

  begin(items: SavingItem[]): void {
    for (const it of items) {
      const have = this.pending.get(it.id);
      if (have) have.count++;
      else this.pending.set(it.id, { ...it, count: 1 });
    }
    this.changed();
  }

  /** One write of `id` finished, or its import failed. */
  done(id: string): void {
    const have = this.pending.get(id);
    if (!have || --have.count > 0) return;
    this.pending.delete(id);
    this.changed();
  }

  /** The asset was removed by the user: it is not lost. */
  forget(id: string): void {
    this.previous = this.previous.filter((p) => p.id !== id);
    this.pending.delete(id);
    this.changed();
  }

  /** At start-up, after restore: names of the previous page's files that are not in the library. Reports each only once. */
  takeLost(has: (id: string) => boolean): string[] {
    const lost = this.previous.filter((p) => !has(p.id)).map((p) => p.name);
    this.previous = [];
    this.write();
    return lost;
  }

  subscribe(listener: (busy: number) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private changed(): void {
    this.write();
    for (const l of [...this.listeners]) l(this.busy);
  }

  private read(): Listed[] {
    try {
      const list: unknown = JSON.parse(this.storage?.getItem(SAVING_KEY) ?? '[]');
      return Array.isArray(list) ? list.filter((p): p is Listed => typeof p?.id === 'string' && typeof p?.name === 'string') : [];
    } catch {
      return [];
    }
  }

  private write(): void {
    try {
      const list = [...this.previous, ...[...this.pending.values()].filter((p) => !p.silent).map(({ id, name }) => ({ id, name }))];
      if (list.length) this.storage?.setItem(SAVING_KEY, JSON.stringify(list));
      else this.storage?.removeItem(SAVING_KEY);
    } catch {
      /* storage blocked or full: saving still works, only the warning after a reload is lost */
    }
  }
}

/** This tab's sessionStorage, or null where there is none. */
export function tabStorage(): Store | null {
  try {
    return typeof sessionStorage === 'undefined' ? null : sessionStorage;
  } catch {
    return null;
  }
}

/** At most three names, then how many more. */
function shortList(names: string[]): string {
  return names.slice(0, 3).join(', ') + (names.length > 3 ? ` and ${names.length - 3} more` : '');
}

export function lostText(names: string[]): string {
  return `Not saved before the page closed: ${shortList(names)}. Please add ${names.length === 1 ? 'it' : 'them'} again.`;
}

export function notSavedText(names: string[]): string {
  const what = names.length === 1 ? `"${names[0]}"` : shortList(names.map((n) => `"${n}"`));
  return `${what} could not be saved in this browser and will be gone after a reload. The storage may be full.`;
}
