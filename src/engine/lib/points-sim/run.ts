/**
 * Simulate Points: one simulation kept between frames (like the Gas and Liquid runs). Playing forward = a few more steps; scrubbing back
 * or jumping rebuilds from the nearest checkpoint (a copy of the whole state kept every `stride` frames, as many as fit in a memory
 * budget) or from the start. The rebuild runs the same fixed steps, so a frame is the same however it was reached.
 */
import { PointsSolver, BYTES_PER_SLOT, type PointsSnapshot, type SimAlloc } from './solver';
import type { ColliderData } from './collider';
import { disposePackedPlayer } from './cache';
import { specSignature, stepsAtFrame, warmSteps, type EmitterData, type PointsSimSpec } from './spec';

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
  private stride = CHECKPOINT_EVERY;
  private chain: Promise<unknown> = Promise.resolve();
  lastUse = 0;

  constructor(
    readonly device: GPUDevice,
    readonly spec: PointsSimSpec,
    emitter: EmitterData | null,
    alloc?: SimAlloc,
    readonly owner: object = device,
    collider: ColliderData | null = null,
  ) {
    this.solver = new PointsSolver(device, spec, emitter, alloc, collider);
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

  /** Bring the solver to the state of `frame` (serialised: asks queue up). */
  ensure(frame: number): Promise<void> {
    const want = Math.max(0, Math.floor(frame));
    const job = this.chain.then(() => this.goto(want));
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
      } else {
        s.reset();
        await s.advance(warmSteps(this.spec));
        this.cur = 0;
      }
    }
    const sub = Math.max(1, this.spec.substeps);
    while (this.cur < want) {
      const nextStop = (Math.floor(this.cur / this.stride) + 1) * this.stride;
      const to = Math.min(want, nextStop);
      await s.advance((to - this.cur) * sub);
      this.cur = to;
      if (this.cur % this.stride === 0) this.keep(this.cur);
    }
    // steps and frames must agree (a drift here would break "scrub = play")
    if (s.step !== stepsAtFrame(this.spec, this.cur)) throw new Error(`points sim: step count ${s.step} does not match frame ${this.cur}`);
  }

  private keep(frame: number): void {
    if (this.checkpoints.has(frame)) return;
    if (this.maxCheckpoints < 1) return;
    this.checkpoints.set(frame, this.solver.snapshot());
    while (this.checkpoints.size > this.maxCheckpoints) {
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
    this.solver.dispose();
  }
}

/* ------------------------------ kept runs --------------------------------- */

/** One kept run per node (by its path id): changing a setting replaces that node's run, it never adds one. */
interface Slot {
  sig: string;
  run: PointsSimRun;
}
const runs = new WeakMap<GPUDevice, Map<string, Slot>>();
let useClock = 0;
const sigOf = (spec: PointsSimSpec, emitterSig: string) => `${specSignature(spec)}|${emitterSig}`;

/** The run of this node for this spec and emitter (`emitterSig`: the structural signature of what feeds the emitter). A different spec disposes the node's old run. */
export function getPointsRun(device: GPUDevice, nodeKey: string, spec: PointsSimSpec, emitterSig: string, make: () => PointsSimRun): PointsSimRun {
  let m = runs.get(device);
  if (!m) runs.set(device, (m = new Map()));
  const sig = sigOf(spec, emitterSig);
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
  return slot.run;
}

export function hasPointsRun(device: GPUDevice, nodeKey: string, spec: PointsSimSpec, emitterSig: string): boolean {
  return runs.get(device)?.get(nodeKey)?.sig === sigOf(spec, emitterSig);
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
