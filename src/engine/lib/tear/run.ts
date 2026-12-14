/**
 * Tear Apart: one simulation kept between frames. Playing forward steps one frame at a time; scrubbing back or jumping rebuilds from the
 * nearest checkpoint (a copy of the whole state kept every `stride` frames) or from the start. The steps are fixed, so frame k is the same
 * state however it was reached (play, scrub, export).
 */
import { createSolver, type TearSim } from './solver';
import type { TearMask, TearSettings, TearSheet } from './types';

/** Solver steps in one frame: the substeps times the time scale. */
export function stepsPerFrame(s: TearSettings): number {
  return Math.max(1, Math.round(Math.max(1, s.substeps) * Math.max(0.25, s.timeScale ?? 1)));
}

const CHECKPOINT_EVERY = 10;
const MAX_CHECKPOINTS = 40;
const MAX_RUNS = 4;

export class TearRun {
  readonly solver: TearSim;
  private cur = -1;
  private stride = CHECKPOINT_EVERY;
  private readonly checkpoints = new Map<number, unknown>();
  lastUse = 0;

  constructor(sheet: TearSheet, readonly settings: TearSettings, mask: TearMask | null) {
    this.solver = createSolver(sheet, settings, mask);
  }

  get frame(): number {
    return this.cur;
  }
  get checkpointCount(): number {
    return this.checkpoints.size;
  }

  /** Bring the solver to the state of `frame`. */
  ensure(frame: number): TearSim {
    const want = Math.max(0, Math.floor(frame));
    const s = this.solver;
    if (this.cur < 0 || want < this.cur) {
      let at = -1;
      for (const k of this.checkpoints.keys()) if (k <= want && k > at) at = k;
      if (at >= 0) {
        s.restore(this.checkpoints.get(at) as never);
        this.cur = at;
      } else {
        s.reset();
        this.cur = 0;
      }
    }
    const sub = stepsPerFrame(this.settings);
    while (this.cur < want) {
      s.advance(sub);
      this.cur++;
      if (this.cur % this.stride === 0) this.keep(this.cur);
    }
    return s;
  }

  private keep(frame: number): void {
    if (this.checkpoints.has(frame)) return;
    this.checkpoints.set(frame, this.solver.snapshot());
    while (this.checkpoints.size > MAX_CHECKPOINTS) {
      this.stride *= 2;
      for (const k of [...this.checkpoints.keys()]) if (k % this.stride !== 0) this.checkpoints.delete(k);
    }
  }
}

const runs = new Map<string, { sig: string; run: TearRun }>();
let clock = 0;

/** The kept run of this node for this signature, or null when there is none (a different signature means the old run is gone). */
export function getTearRun(nodeKey: string, sig: string): TearRun | null {
  const slot = runs.get(nodeKey);
  if (!slot) return null;
  if (slot.sig !== sig) {
    runs.delete(nodeKey);
    return null;
  }
  slot.run.lastUse = ++clock;
  return slot.run;
}

/** Keep a new run for this node (replacing its old one); the least recently used runs of other nodes go when there are too many. */
export function setTearRun(nodeKey: string, sig: string, run: TearRun): void {
  run.lastUse = ++clock;
  runs.set(nodeKey, { sig, run });
  while (runs.size > MAX_RUNS) {
    let oldest: string | null = null;
    for (const [k, v] of runs) if (k !== nodeKey && (oldest === null || v.run.lastUse < runs.get(oldest)!.run.lastUse)) oldest = k;
    if (oldest === null) break;
    runs.delete(oldest);
  }
}

export function hasTearRun(nodeKey: string, sig: string): boolean {
  return runs.get(nodeKey)?.sig === sig;
}

/** Forget every kept run (tests, project close). */
export function clearTearRuns(): void {
  runs.clear();
}
