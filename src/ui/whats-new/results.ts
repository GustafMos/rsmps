/** Test results of "Test this beta" / "What's new": kept on this device only, one record per app version. */
import { createStore } from '../store/createStore';

export type TryResult = 'works' | 'broken' | null;
export interface TryRecord {
  result: TryResult;
  comment: string;
  at: number;
}
export type Results = Record<string, TryRecord>;

export const resultsKey = (version: string): string => `rsmps.whatsNew.${version}`;

export function loadResults(version: string, storage: Pick<Storage, 'getItem'> | null = safeStorage()): Results {
  try {
    const raw = storage?.getItem(resultsKey(version));
    if (!raw) return {};
    const o = JSON.parse(raw) as unknown;
    if (!o || typeof o !== 'object' || Array.isArray(o)) return {};
    const out: Results = {};
    for (const [id, v] of Object.entries(o as Record<string, Partial<TryRecord>>)) {
      if (!v || typeof v !== 'object') continue;
      out[id] = { result: v.result === 'works' || v.result === 'broken' ? v.result : null, comment: typeof v.comment === 'string' ? v.comment : '', at: typeof v.at === 'number' ? v.at : 0 };
    }
    return out;
  } catch {
    return {};
  }
}

export function saveResults(version: string, r: Results, storage: Pick<Storage, 'setItem'> | null = safeStorage()): void {
  try {
    storage?.setItem(resultsKey(version), JSON.stringify(r));
  } catch {
    /* lasts for this session */
  }
}

function safeStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

/** A try counts as tried once it has a result. */
export const triedCount = (r: Results, ids: readonly string[]): number => ids.filter((id) => r[id]?.result).length;

/** Mark a try. Tapping the same result again clears it. A comment survives either way. */
export function withResult(r: Results, id: string, result: Exclude<TryResult, null>, now = Date.now()): Results {
  const cur = r[id];
  const next: TryResult = cur?.result === result ? null : result;
  return { ...r, [id]: { result: next, comment: cur?.comment ?? '', at: now } };
}

export function withComment(r: Results, id: string, comment: string, now = Date.now()): Results {
  return { ...r, [id]: { result: r[id]?.result ?? null, comment, at: now } };
}

/** The live store for the version of the open project. */
export const resultsStore = createStore<{ version: string; results: Results }>({ version: '', results: {} });

export function useResultsFor(version: string): void {
  if (resultsStore.get().version !== version) resultsStore.set({ version, results: loadResults(version) });
}

export function markTry(id: string, result: Exclude<TryResult, null>): void {
  resultsStore.set((s) => {
    const results = withResult(s.results, id, result);
    saveResults(s.version, results);
    return { ...s, results };
  });
}
export function commentTry(id: string, comment: string): void {
  resultsStore.set((s) => {
    const results = withComment(s.results, id, comment);
    saveResults(s.version, results);
    return { ...s, results };
  });
}
