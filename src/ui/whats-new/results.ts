/** Test results of "Test this beta" / "What's new": kept on this device only, one record per app version. */
import { createStore } from '../store/createStore';

export type TryResult = 'works' | 'broken' | 'idea' | null;
export interface TryRecord {
  result: TryResult;
  comment: string;
  at: number;
  /** A Broken try keeps the test project as it was then (the project file as JSON text), so it can come along when results are sent. */
  project?: string;
  /** Why there is no `project`: the graph was too big to keep on this device. */
  projectNote?: 'too-big';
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
      const rec: TryRecord = { result: v.result === 'works' || v.result === 'broken' || v.result === 'idea' ? v.result : null, comment: typeof v.comment === 'string' ? v.comment : '', at: typeof v.at === 'number' ? v.at : 0 };
      if (typeof v.project === 'string' && rec.result === 'broken') rec.project = v.project;
      if (v.projectNote === 'too-big' && rec.result === 'broken') rec.projectNote = 'too-big';
      out[id] = rec;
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
    // Probably the saved test projects: keep the marks and notes without them.
    try {
      const slim: Results = {};
      for (const [id, rec] of Object.entries(r)) slim[id] = { result: rec.result, comment: rec.comment, at: rec.at, ...(rec.project ? { projectNote: 'too-big' as const } : {}) };
      storage?.setItem(resultsKey(version), JSON.stringify(slim));
    } catch {
      /* lasts for this session */
    }
  }
}

/** The biggest test project kept per try on this device (serialized characters). */
export const SNAPSHOT_MAX = 1_500_000;

type GraphLike = { whatsNew?: { single?: string } | null };

/** The project file of `graph` as JSON text, when `graph` is the project of try `id` (the test project holds one try at a time). Otherwise null. */
export function snapshotOf(graph: GraphLike | null | undefined, id: string): { project?: string; projectNote?: 'too-big' } | null {
  if (!graph || graph.whatsNew?.single !== id) return null;
  try {
    const text = JSON.stringify(graph);
    return text.length > SNAPSHOT_MAX ? { projectNote: 'too-big' } : { project: text };
  } catch {
    return null;
  }
}

type Snap = { project?: string; projectNote?: 'too-big' } | null | undefined;
/** The record with its snapshot: a Broken try takes the new one (or keeps the old when there is none); any other result drops it. */
function keepSnapshot(rec: TryRecord, old: TryRecord | undefined, snap: Snap): TryRecord {
  if (rec.result !== 'broken') return rec;
  const use = snap ?? (old?.project ? { project: old.project } : old?.projectNote ? { projectNote: old.projectNote } : null);
  return use ? { ...rec, ...use } : rec;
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
export function withResult(r: Results, id: string, result: Exclude<TryResult, null>, now = Date.now(), snap?: Snap): Results {
  const cur = r[id];
  const next: TryResult = cur?.result === result ? null : result;
  return { ...r, [id]: keepSnapshot({ result: next, comment: cur?.comment ?? '', at: now }, cur?.result === 'broken' ? cur : undefined, snap) };
}

export function withComment(r: Results, id: string, comment: string, now = Date.now(), snap?: Snap): Results {
  const cur = r[id];
  return { ...r, [id]: keepSnapshot({ result: cur?.result ?? null, comment, at: now }, cur, snap) };
}

/** A Broken try's saved project is brought up to date (the graph being left may hold edits). Nothing else changes. */
export function withSnapshot(r: Results, id: string, snap: Snap): Results {
  const cur = r[id];
  if (!cur || cur.result !== 'broken' || !snap) return r;
  return { ...r, [id]: keepSnapshot({ ...cur, project: undefined, projectNote: undefined }, undefined, snap) };
}

/** The live store for the version of the open project. */
export const resultsStore = createStore<{ version: string; results: Results }>({ version: '', results: {} });

export function useResultsFor(version: string): void {
  if (resultsStore.get().version !== version) resultsStore.set({ version, results: loadResults(version) });
}

export function markTry(id: string, result: Exclude<TryResult, null>, graph?: GraphLike | null): void {
  resultsStore.set((s) => {
    const results = withResult(s.results, id, result, Date.now(), snapshotOf(graph, id));
    saveResults(s.version, results);
    return { ...s, results };
  });
}
export function commentTry(id: string, comment: string, graph?: GraphLike | null): void {
  resultsStore.set((s) => {
    const results = withComment(s.results, id, comment, Date.now(), snapshotOf(graph, id));
    saveResults(s.version, results);
    return { ...s, results };
  });
}
/** Before the graph of try `id` is replaced: a Broken try keeps what it looked like last. */
export function refreshSnapshot(id: string, graph: GraphLike | null | undefined): void {
  const snap = snapshotOf(graph, id);
  if (!snap) return;
  resultsStore.set((s) => {
    const results = withSnapshot(s.results, id, snap);
    if (results === s.results) return s;
    saveResults(s.version, results);
    return { ...s, results };
  });
}
