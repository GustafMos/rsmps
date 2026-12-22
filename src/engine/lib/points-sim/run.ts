/**
 * Simulate Points: one simulation kept between frames (like the Gas and Liquid runs). Playing forward = a few more steps; scrubbing back
 * or jumping rebuilds from the nearest checkpoint (a copy of the whole state kept every `stride` frames, as many as fit in a memory
 * budget) or from the start. The rebuild runs the same fixed steps, so a frame is the same however it was reached.
 * Frame 0 has a copy of its own (when one fits the budget and no input is live): a loop wraps back to it without running the warm-up again,
 * and the blend over the loop seam (spec.ts) reads it. A changing input is handed over again before every step, so going on from a copy is
 * the same as rebuilding.
 */
import { PointsSolver, BYTES_PER_SLOT, type PointsSnapshot, type SimAlloc } from './solver';
import type { ColliderData } from './collider';
import type { SlowData } from './slow';
import { disposePackedPlayer } from './cache';
import { specSignature, stepsAtFrame, warmSteps, type EmitterData, type PointsSimSpec, type ShapeData } from './spec';

const CHECKPOINT_EVERY = 48;
/** Bytes of checkpoints one run may keep on the card. */
const CHECKPOINT_BUDGET = 320 * 1024 * 1024;
/** Never more kept runs than this per device, whatever the nodes (a second bound next to "one run per node"). */
const MAX_RUNS = 4;

export class PointsSimRun {
  readonly solver: PointsSolver;
  /** The frame the solver's state shows. -1 = fresh (warm-up not done yet). */
  private cur = -1;
  private readonly checkpoints = new Map<number, PointsSnapshot>();
  /** The state of frame 0 (after the warm-up). */
  private zero: PointsSnapshot | null = null;
  private stride = CHECKPOINT_EVERY;
  private chain: Promise<unknown> = Promise.resolve();
  lastUse = 0;
  /** The "Bump into picture" picture changes over time: 'timed' = it is asked for again at every frame stepped, 'live' = the newest one. */
  wall: 'timed' | 'live' | null = null;
  /** "Born from", "Slow down on picture" and "Pull into shape", the same way. Null = a still one, read once when the run is made. */
  born: 'timed' | 'live' | null = null;
  slowing: 'timed' | 'live' | null = null;
  shaping: 'timed' | 'live' | null = null;
  /** A wired input changes over time or is live. Such a run is never the periodic kind (`loopSteps`): frame L would not be frame 0. */
  get follows(): boolean {
    return !!(this.born || this.wall || this.shaping || this.slowing);
  }
  /** The points last handed to the solver, so the same value is not uploaded twice. */
  bornValue: object | null = null;
  /** Gives the solver what it follows at frame `f` before the steps that lead into it (only while something is 'timed'; set by `ensure`). */
  private before: ((frame: number) => Promise<void>) | null = null;
  private picturesLeft = Infinity;

  constructor(
    readonly device: GPUDevice,
    readonly spec: PointsSimSpec,
    emitter: EmitterData | 'moving' | null,
    alloc?: SimAlloc,
    readonly owner: object = device,
    collider: ColliderData | 'moving' | null = null,
    shape: ShapeData | null = null,
    slow: SlowData | null = null,
  ) {
    this.solver = new PointsSolver(device, spec, emitter, alloc, collider, shape, slow);
    this.solver.pullAt = (step) => this.pullForStep(step);
  }

  /**
   * The strength of "Pull into shape" can be animated, but the run is kept between frames, so it is not part of the spec. The node tells
   * the run the value for every frame it shows (`setPull`); the steps that lead into frame f use the value recorded for f, or the latest
   * recorded before it. Playing forward records each frame just before it is stepped, so play = scrub as long as the frames in between
   * were seen (a jump ahead uses the last seen value for the unseen frames, and is corrected: when a later frame's value turns out
   * different, every checkpoint from it on is dropped and the run re-steps from the one before).
   */
  private readonly pulls = new Map<number, number>();
  private pullLast = new Map<number, number>();
  private pullStart = 0;

  /** Record the value that frame `frame` shows. */
  setPull(frame: number, value: number): void {
    const f = Math.max(0, Math.floor(frame));
    const v = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
    if (this.pulls.size === 0) this.pullStart = v;
    if (this.pulls.get(f) === v) return;
    this.pulls.set(f, v);
    this.pullLast.clear();
    if (f === 0) this.dropZero();
    // frames from f on may have been stepped with another value: forget the checkpoints from there, and re-step if the state is past it
    for (const [k, snap] of [...this.checkpoints]) {
      if (k >= f) {
        this.solver.freeSnapshot(snap);
        this.checkpoints.delete(k);
      }
    }
    if (this.cur >= f) this.cur = -1;
  }

  private dropZero(): void {
    if (this.zero) this.solver.freeSnapshot(this.zero);
    this.zero = null;
  }

  private pullForStep(step: number): number {
    const sub = Math.max(1, this.spec.substeps);
    const frame = Math.max(0, Math.floor((step - warmSteps(this.spec)) / sub) + 1);
    const hit = this.pullLast.get(frame);
    if (hit !== undefined) return hit;
    let v = this.pullStart;
    for (let k = frame; k >= 0; k--) {
      const g = this.pulls.get(k);
      if (g !== undefined) {
        v = g;
        break;
      }
    }
    if (step < warmSteps(this.spec)) v = this.pulls.get(0) ?? this.pullStart;
    if (this.pullLast.size > 4096) this.pullLast.clear();
    this.pullLast.set(frame, v);
    return v;
  }

  /**
   * How many checkpoints this run may keep: its share of the budget (the budget is split between the runs kept on this device), at most 16.
   * Zero when even one copy of the state does not fit: scrubbing back then simulates again from the start (the same numbers, slower).
   */
  private get maxCheckpoints(): number {
    const share = CHECKPOINT_BUDGET / Math.max(1, runs.get(this.device)?.size ?? 1);
    return Math.max(0, Math.min(16, Math.floor(share / (this.solver.cap * BYTES_PER_SLOT))));
  }

  get frame(): number {
    return this.cur;
  }
  get checkpointCount(): number {
    return this.checkpoints.size;
  }

  /**
   * Make the dissolved picture for position `u` (0..1) of the seam window from the current state and frame 0 (read it with
   * `solver.copyToTextures(t, true)`). False when there is no copy of frame 0 (it did not fit the budget, or an input is live): show the plain
   * state then.
   */
  dissolve(u: number): boolean {
    if (!this.zero) return false;
    this.solver.dissolve(this.zero, u);
    return true;
  }

  /**
   * Bring the solver to the state of `frame` (serialised: asks queue up). With `before` (a picture that changes) frames are stepped one at a
   * time, each after its own picture, and at most `maxPictures` of them in one call: check `frame` afterwards.
   */
  ensure(frame: number, before?: (frame: number) => Promise<void>, maxPictures = Infinity): Promise<void> {
    const want = Math.max(0, Math.floor(frame));
    const job = this.chain.then(() => {
      this.before = before ?? null;
      this.picturesLeft = Math.max(1, maxPictures);
      return this.goto(want).finally(() => (this.before = null));
    });
    this.chain = job.catch(() => undefined);
    return job;
  }

  private async goto(want: number): Promise<void> {
    const s = this.solver;
    if (this.cur === want) return;
    if (this.cur < 0 || want < this.cur) {
      let at = -1;
      for (const k of this.checkpoints.keys()) if (k <= want && k > at) at = k;
      if (at >= 0) {
        s.restore(this.checkpoints.get(at)!);
        this.cur = at;
      } else if (this.zero) {
        s.restore(this.zero);
        this.cur = 0;
      } else {
        // before the reset: with "All at the start" the reset itself is the birth
        if (this.before && (warmSteps(this.spec) > 0 || (this.spec.born === 'start' && this.born === 'timed'))) {
          await this.before(0);
          this.picturesLeft--;
        }
        s.reset();
        await s.advance(warmSteps(this.spec));
        this.cur = 0;
        // With a live source no copy is kept: coming back to frame 0 warms up again with what the source shows now, and there is nothing
        // to dissolve into.
        const live = [this.born, this.wall, this.shaping, this.slowing].includes('live');
        if (!live && this.maxCheckpoints >= 1) this.zero = s.snapshot(true);
      }
    }
    const sub = Math.max(1, this.spec.substeps);
    while (this.cur < want) {
      if (this.before) {
        if (this.picturesLeft <= 0) break;
        this.picturesLeft--;
        await this.before(this.cur + 1);
      }
      const nextStop = (Math.floor(this.cur / this.stride) + 1) * this.stride;
      const to = this.before ? this.cur + 1 : Math.min(want, nextStop);
      await s.advance((to - this.cur) * sub);
      this.cur = to;
      if (this.cur % this.stride === 0) this.keep(this.cur);
    }
    // steps and frames must agree (a drift here would break "scrub = play")
    if (s.step !== stepsAtFrame(this.spec, this.cur)) throw new Error(`points sim: step count ${s.step} does not match frame ${this.cur}`);
  }

  private keep(frame: number): void {
    if (this.checkpoints.has(frame)) return;
    // the copy of frame 0 takes one of the places
    const max = this.maxCheckpoints - (this.zero ? 1 : 0);
    if (max < 1) return;
    this.checkpoints.set(frame, this.solver.snapshot());
    while (this.checkpoints.size > max) {
      // thin out: drop every other checkpoint and double the spacing
      this.stride *= 2;
      for (const [k, snap] of [...this.checkpoints]) {
        if (k % this.stride !== 0) {
          this.solver.freeSnapshot(snap);
          this.checkpoints.delete(k);
        }
      }
    }
  }

  dispose(): void {
    for (const c of this.checkpoints.values()) this.solver.freeSnapshot(c);
    this.checkpoints.clear();
    this.dropZero();
    this.solver.dispose();
  }
}

/* ------------------------------ kept runs --------------------------------- */

/** One kept run per node (by its path id): changing a setting replaces that node's run, it never adds one. */
/** What the registry needs of a kept simulation (Simulate Points and Material Solver share it, so MAX_RUNS bounds both). */
export interface KeptRun {
  lastUse: number;
  dispose(): void;
}
interface Slot {
  sig: string;
  run: KeptRun;
}
const runs = new WeakMap<GPUDevice, Map<string, Slot>>();
let useClock = 0;
const sigOf = (spec: PointsSimSpec, emitterSig: string) => `${specSignature(spec)}|${emitterSig}`;

/** The run of this node for this spec and emitter (`emitterSig`: the structural signature of what feeds the emitter). A different spec disposes the node's old run. */
export function getPointsRun(device: GPUDevice, nodeKey: string, spec: PointsSimSpec, emitterSig: string, make: () => PointsSimRun): PointsSimRun {
  return getKeptRun(device, nodeKey, sigOf(spec, emitterSig), make);
}

/** The kept run of this node for this signature (any kind of simulation); a different signature disposes the node's old run. */
export function getKeptRun<T extends KeptRun>(device: GPUDevice, nodeKey: string, sig: string, make: () => T): T {
  let m = runs.get(device);
  if (!m) runs.set(device, (m = new Map()));
  let slot = m.get(nodeKey);
  if (slot && slot.sig !== sig) {
    slot.run.dispose();
    m.delete(nodeKey);
    slot = undefined;
  }
  if (!slot) {
    slot = { sig, run: make() };
    m.set(nodeKey, slot);
    while (m.size > MAX_RUNS) {
      let oldest: [string, Slot] | null = null;
      for (const e of m) if (e[1] !== slot && (!oldest || e[1].run.lastUse < oldest[1].run.lastUse)) oldest = e;
      if (!oldest) break;
      oldest[1].run.dispose();
      m.delete(oldest[0]);
    }
  }
  slot.run.lastUse = ++useClock;
  return slot.run as T;
}

/** The kept run of this node for this spec and emitter, if there is one. */
export function peekPointsRun(device: GPUDevice, nodeKey: string, spec: PointsSimSpec, emitterSig: string): PointsSimRun | null {
  const slot = runs.get(device)?.get(nodeKey);
  return slot?.sig === sigOf(spec, emitterSig) ? (slot.run as PointsSimRun) : null;
}

export function hasPointsRun(device: GPUDevice, nodeKey: string, spec: PointsSimSpec, emitterSig: string): boolean {
  return hasKeptRun(device, nodeKey, sigOf(spec, emitterSig));
}

export function hasKeptRun(device: GPUDevice, nodeKey: string, sig: string): boolean {
  return runs.get(device)?.get(nodeKey)?.sig === sig;
}

/** Free the runs of nodes that are no longer in the project (`alive`: top-level node ids; a path id starts with its top-level id). */
export function pruneRunsExcept(device: GPUDevice, alive: ReadonlySet<string>, sep: string): void {
  const m = runs.get(device);
  if (!m) return;
  for (const [k, slot] of m) {
    if (alive.has(k.split(sep)[0])) continue;
    slot.run.dispose();
    m.delete(k);
  }
}

/** Free every kept simulation of this device (project close, memory pressure, tests). */
export function clearPointsRuns(device: GPUDevice): void {
  const m = runs.get(device);
  if (m) {
    for (const s of m.values()) s.run.dispose();
    m.clear();
  }
  disposePackedPlayer(device);
}

/** Forget the runs of a lost device without touching it. */
export function forgetPointsRuns(device: GPUDevice): void {
  runs.delete(device);
}
