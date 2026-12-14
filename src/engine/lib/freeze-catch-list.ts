/**
 * The hidden `catches` list of a Freeze into Points node: one entry per live catch ("Freeze now" on a live camera). The points of a
 * catch are NOT in the project text: they are a hidden stored asset (src/io/freeze-catches.ts) that this entry names. The list is read
 * with the care of any text that may come from outside (a project file from someone else): a plain asset id, finite numbers, a small
 * list. Pure.
 */
export interface CatchEntry {
  /** The stored asset holding the packed points (`packCatch`, lib/freeze-points.ts). */
  asset: string;
  /** Project seconds when it was caught. */
  at: number;
  /** How many points it holds (the stored bytes say the truth; this is for the chip and the summary line). */
  count: number;
}

/** The most catches one node keeps (the newest win). */
export const MAX_CATCHES = 24;
const ASSET_ID = /^[A-Za-z0-9_.-]{1,64}$/;

export function catchesOf(raw: unknown): CatchEntry[] {
  if (!Array.isArray(raw)) return [];
  const out: CatchEntry[] = [];
  for (const e of raw) {
    if (!e || typeof e !== 'object') continue;
    const { asset, at, count } = e as Record<string, unknown>;
    if (typeof asset !== 'string' || !ASSET_ID.test(asset)) continue;
    if (typeof at !== 'number' || !Number.isFinite(at) || typeof count !== 'number' || !Number.isFinite(count)) continue;
    if (out.some((x) => x.asset === asset)) continue;
    out.push({ asset, at: Math.max(0, Math.round(at * 1000) / 1000), count: Math.max(0, Math.min(1_000_000, Math.round(count))) });
  }
  return out.slice(-MAX_CATCHES);
}
