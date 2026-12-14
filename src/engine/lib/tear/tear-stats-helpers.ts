/** Shared by the Tear Apart statistics tests (tear-paper-*.test.ts, tear-goo-*.test.ts): pieces, sweeps over seeds 1-8. Not a test itself. */
import { builtInSheet } from './sheet';
import { FibreSolver, PaperSolver } from './solver';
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


/* ---------------------------------- Stringy ---------------------------------- */

export interface StringyTrace {
  seed: number;
  strands: number;
  /** Snapped share at 0.8 s, 1.6 s, 2.8 s and 3.7 s (of the time scale, see `over`). */
  share: { s08: number; s16: number; s28: number; s37: number };
  /** Seconds at which each strand snapped (sorted), and the last. */
  times: number[];
  letGo: number;
  /** Longest strand just before the let-go, as a multiple of its first taut length (its rest length when the line opened, not the distance of its roots). */
  longest: number;
  /** Recoil within 0.3 s of the let-go: how far each torn edge moved toward its hand, as a share of the width; and the longest stub as a share of its length when it snapped. */
  recoilLeft: number;
  recoilRight: number;
  stubMax: number;
  /** At 2.0 s: spread / mean of the gaps between strands along the line, spread of the directions (degrees), widest / median drawn width. */
  spacing: number;
  angle: number;
  /** The largest angle (degrees) any strand makes with the pull at 1.5 s and at 2.5 s. */
  maxLean15: number;
  maxLean25: number;
  widthRatio: number;
  /** The two largest pieces at the end, percent. */
  pieces: number[];
}

/** Run one seed of Stringy on the built-in slab and measure everything the statistics tests need. `scale` stretches the clock (Pull speed 1.2 runs 0.7/1.2 as long). */
export function runStringy(settingsOf: SettingsOf, o: { how?: 'pulled' | 'rip' | 'hang'; seed: number; over?: Record<string, unknown>; detail?: number; tough?: number; scale?: number }): StringyTrace {
  const how = o.how ?? 'pulled';
  const scale = o.scale ?? 1;
  const s = settingsOf({ material: 'stringy', how, seed: o.seed, ...(o.over ?? {}) }, 30);
  if (o.tough) s.toughness *= o.tough;
  const sv = new FibreSolver(builtInSheet('stringy', o.detail ?? 80, [0, 0, 0], o.seed), s, null);
  const [x0, , , x1] = sv.sheet.box;
  const W = x1 - x0;
  const D = s.delay;
  const real = (t: number) => D + (t - D) * scale;
  const norm = (t: number) => D + (t - D) / scale;
  const at = (t: number) => Math.round(real(t) * 30);
  const share: Record<string, number> = {};
  const marks: [string, number][] = [['s08', 0.8], ['s16', 1.6], ['s28', 2.8], ['s37', 3.7]];
  const last = at(3.8);
  const edge = () => {
    let l = 0, nl = 0, r = 0, nr = 0;
    for (let i = 0; i < sv.n; i++) {
      if (!(sv.torn[i] > 0)) continue;
      // a torn point is in the sheet twice (one copy in each piece): the side is where the copy is now
      const px = sv.x[i * 3];
      if (px < (x0 + x1) / 2) { l += px; nl++; } else { r += px; nr++; }
    }
    // distance of each torn edge from its hand (the hands start at the sheet's ends and move out by `pulled`)
    return { left: nl ? l / nl - (x0 - sv.pulled) : 0, right: nr ? x1 + sv.pulled - r / nr : 0 };
  };
  let letFrame = -1, e0: { left: number; right: number } | null = null, rec = { left: 0, right: 0 }, longest = 0, stubMax = 0;
  let spacing = 0, angle = 0, widthRatio = 0, maxLean15 = 0, maxLean25 = 0;
  for (let f = 1; f <= last; f++) {
    sv.advance(s.substeps);
    for (const [k, t] of marks) if (f === at(t)) share[k] = (sv.strandCount - sv.strandsLeft) / sv.strandCount;
    if (letFrame < 0) {
      if (sv.strandsLeft > 0) for (let i = 0; i < sv.strandCount; i++) { const st = sv.strandInfo(i); if (st.state === 1 && sv.strandFirstLength(i) > 1e-6) longest = Math.max(longest, sv.strandLength(i) / sv.strandFirstLength(i)); }
      else { letFrame = f; e0 = edge(); }
    } else if (f === letFrame + Math.round(0.3 * 30 * scale)) {
      const e1 = edge();
      rec = { left: (e0!.left - e1.left) / W, right: (e0!.right - e1.right) / W };
      for (let i = 0; i < sv.strandCount; i++) {
        const p = sv.stubLengths(i);
        if (p && sv.snapTime(i) < (letFrame - 6) / 30) stubMax = Math.max(stubMax, p.now / Math.max(1e-9, p.atSnap));
      }
    }
    if (f === at(1.5) || f === at(2.5)) {
      // strands that cross the gap (a strand in a pinched corner, much shorter than the rest, is skipped)
      const dxs: number[] = [], angs: number[] = [];
      for (let i = 0; i < sv.strandCount; i++) {
        const st = sv.strandInfo(i);
        if (st.state !== 1) continue;
        const dx = Math.abs(sv.x[st.rb * 3] - sv.x[st.ra * 3]), dy = sv.x[st.rb * 3 + 1] - sv.x[st.ra * 3 + 1];
        dxs.push(dx); angs.push((Math.atan2(Math.abs(dy), dx) * 180) / Math.PI);
      }
      const med = [...dxs].sort((a, b) => a - b)[Math.floor(dxs.length / 2)] ?? 0;
      let mx = 0;
      angs.forEach((a, k) => { if (dxs[k] >= 0.4 * med) mx = Math.max(mx, a); });
      if (f === at(1.5)) maxLean15 = mx; else maxLean25 = mx;
    }
    if (f === at(2.0)) {
      const us: number[] = [], angs: number[] = [], ws: number[] = [];
      for (let i = 0; i < sv.strandCount; i++) {
        const st = sv.strandInfo(i);
        if (st.state !== 1) continue;
        us.push(st.u);
        const x = sv.x;
        angs.push((Math.atan2(x[st.rb * 3 + 1] - x[st.ra * 3 + 1], Math.abs(x[st.rb * 3] - x[st.ra * 3])) * 180) / Math.PI);
        ws.push(sv.strandPaths(i)!.widthK);
      }
      us.sort((a, b) => a - b);
      const gaps = us.slice(1).map((v, i) => v - us[i]);
      const mean = gaps.reduce((a, b) => a + b, 0) / Math.max(1, gaps.length);
      spacing = Math.sqrt(gaps.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, gaps.length)) / Math.max(1e-9, mean);
      const am = angs.reduce((a, b) => a + b, 0) / Math.max(1, angs.length);
      angle = Math.sqrt(angs.reduce((a, b) => a + (b - am) ** 2, 0) / Math.max(1, angs.length));
      ws.sort((a, b) => a - b);
      widthRatio = ws.length ? ws[ws.length - 1] / ws[Math.floor(ws.length / 2)] : 0;
    }
  }
  const times: number[] = [];
  for (let i = 0; i < sv.strandCount; i++) times.push(norm(sv.snapTime(i)));
  times.sort((a, b) => a - b);
  return {
    seed: o.seed, strands: sv.strandCount,
    share: { s08: share.s08, s16: share.s16, s28: share.s28, s37: share.s37 },
    times, letGo: sv.letGoTime() < 0 ? -1 : norm(sv.letGoTime()), longest, recoilLeft: rec.left, recoilRight: rec.right, stubMax, spacing, angle, widthRatio, maxLean15, maxLean25,
    pieces: pieces(sv).sizes,
  };
}

/** The statistics checks on one trace (the numbers of the brief's pacing table); returns what failed. */
export function stringyFailures(t: StringyTrace): string[] {
  const bad: string[] = [];
  const n = t.times.length;
  if (t.share.s08 > 0) bad.push(`snapped before 0.8 s (${t.share.s08.toFixed(2)})`);
  if (!(t.share.s16 >= 0.15 && t.share.s16 <= 0.45)) bad.push(`share at 1.6 s ${t.share.s16.toFixed(2)}`);
  if (!(t.share.s28 >= 0.5 && t.share.s28 <= 0.88)) bad.push(`share at 2.8 s ${t.share.s28.toFixed(2)}`);
  if (t.share.s37 !== 1) bad.push(`share at 3.7 s ${t.share.s37.toFixed(2)}`);
  if (!(t.letGo >= 2.9 && t.letGo <= 3.6)) bad.push(`let go at ${t.letGo.toFixed(2)} s`);
  // the cliff: the share of the snaps in the last 0.3 s is 15-40%, and the fifth of the snaps before them takes at least half a second
  const last = t.times.filter((x) => x >= t.letGo - 0.3).length;
  if (!(last / n >= 0.15 && last / n <= 0.4)) bad.push(`cliff share ${(last / n).toFixed(2)}`);
  const m = Math.max(1, Math.round(0.2 * n));
  const before = t.times.slice(Math.max(0, n - last - m), n - last);
  if (before.length && before[before.length - 1] - before[0] < 0.5) bad.push(`the fifth before the cliff spans ${(before[before.length - 1] - before[0]).toFixed(2)} s`);
  return bad;
}
