/**
 * MPM solver: one simulation kept between frames (same shape as points-sim/run.ts). Playing forward = one more frame of substeps;
 * scrubbing back or jumping rebuilds from the nearest checkpoint (a copy of the particle state every `stride` frames, as many as fit in
 * a memory budget) or from the start. Every frame is the same fixed number of steps, so frame f is the same bytes however it was reached.
 */
import type { SimAlloc } from '../points-sim/solver';
import { MPM_BYTES_PER_PARTICLE, MpmSolver, type MpmParticles, type MpmSnapshot } from './solver';
import type { MpmSpec } from './spec';

const CHECKPOINT_EVERY = 24;
const CHECKPOINT_BUDGET = 320 * 1024 * 1024;
/** Frames stepped per submit while catching up (keeps one submit short for the card's watchdog). */
const FRAMES_PER_SUBMIT = 4;

export class MpmRun {
  readonly solver: MpmSolver;
  /** The frame the solver's state shows. -1 = fresh. */
  private cur = -1;
  private readonly checkpoints = new Map<number, MpmSnapshot>();
  private stride = CHECKPOINT_EVERY;
  private chain: Promise<unknown> = Promise.resolve();
  lastUse = 0;

  constructor(
    readonly device: GPUDevice,
    readonly spec: MpmSpec,
    particles: MpmParticles,
    alloc?: SimAlloc,
  ) {
    this.solver = new MpmSolver(device, spec, particles, alloc);
  }

  private get maxCheckpoints(): number {
    return Math.max(0, Math.min(16, Math.floor(CHECKPOINT_BUDGET / Math.max(1, this.solver.count * MPM_BYTES_PER_PARTICLE))));
  }

  /** The frame the state shows. */
  get current(): number {
    return this.cur;
  }
  get checkpointCount(): number {
    return this.checkpoints.size;
  }

  /** Bring the solver to the state of frame `f` (asks queue up, so concurrent calls are safe). */
  frame(f: number): Promise<void> {
    const want = Math.max(0, Math.floor(f));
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
        this.cur = 0;
      }
    }
    const sub = s.substepsPerFrame;
    while (this.cur < want) {
      const nextStop = (Math.floor(this.cur / this.stride) + 1) * this.stride;
      const to = Math.min(want, nextStop, this.cur + FRAMES_PER_SUBMIT);
      await s.advance((to - this.cur) * sub);
      this.cur = to;
      if (this.cur % this.stride === 0) this.keep(this.cur);
    }
    if (s.step !== this.cur * sub) throw new Error(`mpm: step count ${s.step} does not match frame ${this.cur}`);
  }

  private keep(frame: number): void {
    if (this.checkpoints.has(frame) || this.maxCheckpoints < 1) return;
    this.checkpoints.set(frame, this.solver.snapshot());
    while (this.checkpoints.size > this.maxCheckpoints) {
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
