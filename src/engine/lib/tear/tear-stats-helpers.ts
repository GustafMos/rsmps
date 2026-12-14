/** Shared by the Tear Apart statistics tests (tear-paper-*.test.ts, tear-goo-*.test.ts): pieces, sweeps over seeds 1-8. Not a test itself. */
import { builtInSheet } from './sheet';
import { PaperSolver } from './solver';
import { TearRun } from './run';
import type { GooSolver } from './solver';
import type { TearSettings } from './types';

export type SettingsOf = (p: Record<string, unknown>, fps: number) => TearSettings;
export const loadNode = async () => await import('../../nodes/points/tear-apart.node');

/** Triangle shares (percent, biggest first) of the separate pieces, and of the pieces a hand holds. */
export function pieces(sv: PaperSolver): { sizes: number[]; held: number[] } {
  const T = sv.tris.length / 3;
  const parent = Array.from({ length: sv.n }, (_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (let t = 0; t < T; t++) { parent[find(sv.tris[t * 3])] = find(sv.tris[t * 3 + 1]); parent[find(sv.tris[t * 3 + 1])] = find(sv.tris[t * 3 + 2]); }
  const c = new Map<number, number>();
  for (let t = 0; t < T; t++) c.set(find(sv.tris[t * 3]), (c.get(find(sv.tris[t * 3])) ?? 0) + 1);
  const pin = (sv as unknown as { pinOf: Int32Array }).pinOf;
  const held = new Set<number>();
  for (let i = 0; i < sv.n0; i++) if (pin[i] >= 0) held.add(find(i));
  return { sizes: [...c.values()].sort((a, b) => b - a).map((v) => (100 * v) / T), held: [...held].map((r) => (100 * (c.get(r) ?? 0)) / T) };
}

export interface Try { how: 'rip' | 'pulled'; over?: Record<string, unknown>; detail?: number; frames?: number; tough?: number }

/**
 * Run seeds 1..`seeds` (8 for the defaults, fewer for knob variants) on the built-in card; the number of good tears and the sizes seen.
 * With `need` it stops as soon as that many are good, or can no longer be reached (then `good` is only a lower bound, never wrong about pass/fail).
 */
export function sweep(settingsOf: SettingsOf, t: Try, seeds = 8, need = 0): { good: number; seen: string[] } {
  let good = 0;
  const seen: string[] = [];
  for (let seed = 1; seed <= seeds; seed++) {
    if (need > 0 && (good >= need || good + (seeds - seed + 1) < need)) break;
    const s = settingsOf({ material: 'paper', how: t.how, seed, ...(t.over ?? {}) }, 30);
    if (t.tough) s.toughness *= t.tough;
    const sv = new PaperSolver(builtInSheet('paper', t.detail ?? 80, [0, 0, 0], seed), s, null);
    sv.advance((t.frames ?? 120) * s.substeps);
    const z = pieces(sv).sizes;
    seen.push(z.slice(0, 3).map(Math.round).join('/'));
    if (z[0] + (z[1] ?? 0) >= 85 && (z[1] ?? 0) >= (t.how === 'rip' ? 30 : 15)) good++;
  }
  return { good, seen };
}


export function parts(sv: GooSolver): number[] {
  const parent = Array.from({ length: sv.n }, (_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (let l = 0; l < sv.L; l++) if (!sv.broken[l]) parent[find(sv.la[l])] = find(sv.lb[l]);
  const c = new Map<number, number>();
  for (let i = 0; i < sv.n; i++) c.set(find(i), (c.get(find(i)) ?? 0) + 1);
  return [...c.values()].sort((a, b) => b - a).map((v) => (100 * v) / sv.n);
}

/**
 * Seeds 1..`seeds` (8 by default): how many split (two parts of >= 30 percent) by `by` frames, and the frame of the first split (looked at every 3 frames).
 * With `need` it stops once that many have split, or it can no longer be reached (`early` is only counted for the seeds that ran).
 */
export function gooSweep(settingsOf: SettingsOf, autoDetail: number, how: 'pulled' | 'rip' | 'hang', o: { detail?: number; over?: Record<string, unknown>; tough?: number; by?: number; seeds?: number; need?: number } = {}): { good: number; early: number; seen: string[] } {
  let good = 0, early = 0;
  const seen: string[] = [];
  const by = o.by ?? 112;
  const seeds = o.seeds ?? 8, need = o.need ?? 0;
  for (let seed = 1; seed <= seeds; seed++) {
    if (need > 0 && (good >= need || good + (seeds - seed + 1) < need)) break;
    const s = settingsOf({ material: 'goo', how, seed, ...(o.over ?? {}) }, 30);
    if (o.tough) s.toughness *= o.tough;
    const run = new TearRun(builtInSheet('goo', o.detail ?? autoDetail, [0.4, 0.85, 0.22], seed), s, null);
    let first = -1;
    for (let f = 3; f <= by; f += 3) {
      const z = parts(run.ensure(f) as GooSolver);
      if (z[1] !== undefined && z[1] >= 30) { first = f; break; }
    }
    seen.push(first < 0 ? 'never' : `${(first / 30).toFixed(1)}s`);
    if (first > 0) { good++; if (first < 30) early++; }
  }
  return { good, early, seen };
}

