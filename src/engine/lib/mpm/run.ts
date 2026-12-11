/**
 * MPM solver: one simulation kept between frames (same shape as points-sim/run.ts). Playing forward = one more frame of substeps;
 * scrubbing back or jumping rebuilds from the nearest checkpoint (a copy of the particle state every `stride` frames, as many as fit in
 * a memory budget) or from the start. Every frame is the same fixed number of steps, so frame f is the same bytes however it was reached.
 */
import type { SimAlloc } from '../points-sim/solver';
import { MPM_BYTES_PER_PARTICLE, MpmSolver, type MpmParticles, type MpmSnapshot, type MpmThings } from './solver';
import type { Pacer } from './pace';
import type { MpmSpec } from './spec';
import type { ThingFrames } from './things';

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
  /** Set for a live (preview) run: spreads the steps so the card keeps idle gaps. Null for exports (finish as fast as possible). */
  pacer: Pacer | null = null;
  /** The structural signature of what was wired to Things in the way when the places were recorded. */
  thingsSig = '';

  constructor(
    readonly device: GPUDevice,
    readonly spec: MpmSpec,
    particles: MpmParticles,
    alloc?: SimAlloc,
    things: MpmThings | null = null,
  ) {
    this.solver = new MpmSolver(device, spec, particles, alloc, things);
    this.frames = things?.frames ?? null;
  }

  /** Where the things in the way are at every frame (null: none are wired). */
  private readonly frames: ThingFrames | null;

  /** Frames up to `want` whose object matrices are not recorded yet: the node pulls those, then calls `recordThings`. */
  missingThingFrames(want: number): number[] {
    return this.frames ? this.frames.missing(Math.max(0, Math.floor(want))) : [];
  }

  /**
   * Record where the things in the way are at `frame` (one column-major matrix per object, null = unknown). A frame that is recorded
   * again with other numbers (the user moved something) makes the run forget what it simulated from that frame on and step it again;
   * the run itself is kept (only a change of the meshes makes a new one). `fixed`: nothing moves, one set holds for every frame.
   */
  recordThings(frame: number, mats: readonly (readonly number[] | null)[], fixed = false): void {
    if (!this.frames) return;
    const changed = fixed ? this.frames.setStatic(mats) : this.frames.set(frame, mats);
    if (!changed) return;
    const from = fixed ? 0 : Math.max(0, Math.floor(frame));
    for (const [k, snap] of [...this.checkpoints]) {
      if (k >= from) {
        this.solver.freeSnapshot(snap);
        this.checkpoints.delete(k);
      }
    }
    if (this.cur >= from) this.cur = -1;
  }

  /** Forget every recorded place (the things were changed in the graph): the run steps again from the start. */
  forgetThings(): void {
    if (!this.frames) return;
    this.frames.clear();
    for (const snap of this.checkpoints.values()) this.solver.freeSnapshot(snap);
    this.checkpoints.clear();
    this.cur = -1;
  }

  private get maxCheckpoints(): number {
    return Math.max(0, Math.min(16, Math.floor(CHECKPOINT_BUDGET / Math.max(1, this.solver.count * MPM_BYTES_PER_PARTICLE + this.solver.snapshotExtraBytes))));
  }

  /** The frame the state shows. */
  get current(): number {
    return this.cur;
  }
  get checkpointCount(): number {
    return this.checkpoints.size;
  }

  /**
   * Bring the solver to the state of frame `f` (asks queue up, so concurrent calls are safe). With `maxWork` (the cost of a frame is
   * `frameCost`) at most that much work is stepped now: the state then shows the newest frame reached, which is returned (`f` when it got
   * there). Ask again to go on; the bytes of frame `f` are the same whether it was reached in one ask or in many.
   */
  frame(f: number, maxWork?: number): Promise<number> {
    const want = Math.max(0, Math.floor(f));
    const job = this.chain.then(() => this.goto(want, maxWork === undefined ? Infinity : Math.max(1, Math.floor(maxWork / this.frameCost))));
    this.chain = job.catch(() => undefined);
    return job;
  }

  /** What one frame costs, in the units of the submit budget (`SUBMIT_BUDGET`): points plus active grid cells, times the substeps. */
  get frameCost(): number {
    return Math.max(1, (this.solver.count + this.solver.workCells) * this.solver.substepsPerFrame);
  }

  /** Where stepping to `want` starts: the state as it is, a restored checkpoint, or a reset to frame 0. */
  private startFor(want: number): { how: 'keep' | 'restore' | 'reset'; frame: number } {
    let at = -1;
    for (const k of this.checkpoints.keys()) if (k <= want && k > at) at = k;
    if (this.cur < 0 || want < this.cur) return at >= 0 ? { how: 'restore', frame: at } : { how: 'reset', frame: 0 };
    if (at > this.cur) return { how: 'restore', frame: at };
    return { how: 'keep', frame: this.cur };
  }

  /** The frame an ask for `want` with `maxWork` reaches (see `frame`), without doing anything: the node pulls what the run needs up to it. */
  nextReach(want: number, maxWork?: number): number {
    const w = Math.max(0, Math.floor(want));
    if (maxWork === undefined) return w;
    return Math.min(w, this.startFor(w).frame + Math.max(1, Math.floor(maxWork / this.frameCost)));
  }

  /** `maxFrames`: the most frames to step now (frames restored from a checkpoint or reset cost nothing). Returns the frame reached. */
  private async goto(want: number, maxFrames = Infinity): Promise<number> {
    const s = this.solver;
    if (this.cur === want) return want;
    // Where to start: the state as it is (when it is at or before the frame wanted), or a checkpoint that is nearer. A checkpoint also
    // helps when jumping AHEAD (the playhead and Fill cache take turns at different frames): restoring one is a copy, stepping to it is
    // dozens of frames. No checkpoint and the state is past the frame wanted: frame 0 is a reset (cheap), never a rebuild.
    const from = this.startFor(want);
    if (from.how === 'restore') {
      s.restore(this.checkpoints.get(from.frame)!);
      this.cur = from.frame;
    } else if (from.how === 'reset') {
      s.reset();
      this.cur = 0;
    }
    const sub = s.substepsPerFrame;
    const stop = Math.min(want, this.cur + maxFrames);
    while (this.cur < stop) {
      const nextStop = (Math.floor(this.cur / this.stride) + 1) * this.stride;
      const to = Math.min(stop, nextStop, this.cur + FRAMES_PER_SUBMIT);
      const p = this.pacer;
      if (p) {
        const w = p.wait();
        if (w > 0) await p.sleep(w);
      }
      const t0 = p ? p.now() : 0;
      await s.advance((to - this.cur) * sub);
      p?.spent(p.now() - t0);
      this.cur = to;
      if (this.cur % this.stride === 0) this.keep(this.cur);
    }
    if (s.step !== this.cur * sub) throw new Error(`mpm: step count ${s.step} does not match frame ${this.cur}`);
    return this.cur;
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
