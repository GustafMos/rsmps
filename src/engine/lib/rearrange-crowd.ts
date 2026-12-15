/**
 * Crowd motion for Rearrange Pixels. Every pixel is pulled toward its place in the new picture by a spring that gets stronger over
 * time, pixels closer than one cell push each other apart (personal space), they bounce off the picture edges, and their speed is
 * damped and capped. So they jostle, flow round each other and settle. (Our own code; only the idea of the look comes from the
 * Spu7Nix app, see Credits.)
 *
 * RSMPS must be scrubbable and repeatable, so the crowd is simulated once for a fixed number of steps (in slices, so a page never
 * freezes), a keyframe is kept every few steps, and a frame at any progress is read off those keyframes. Everything is seeded: the same
 * inputs always give the same trajectories. Positions are in cell units (cell i is at (x + 0.5, y + 0.5)).
 */

import { getCore, type CoreExports } from '../../wasm/core';

export const CROWD_STEPS = 240;
/** One keyframe every this many steps: 241 steps -> 31 keyframes, about 16 MB at 256 x 256 cells. */
export const CROWD_KEY_EVERY = 8;
/** The last part of the move is blended onto the exact destinations so the end picture is crisp. */
const SETTLE_FROM = 0.86;

export interface CrowdInput {
  cols: number;
  rows: number;
  /** `dest[source] = target cell`. */
  dest: Int32Array;
  /** 0..1 how strongly pixels shove each other. */
  pushing: number;
}

export interface CrowdTrajectory {
  cols: number;
  rows: number;
  count: number;
  /** keyframes[k] holds x,y interleaved (cell units) of every pixel at step k * CROWD_KEY_EVERY. */
  keyframes: Float32Array[];
  /** Bytes held by the keyframes. */
  bytes: number;
}

function hash01(i: number): number {
  let h = Math.imul(i + 0x9e3779b9, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/**
 * The Rust step (rust/core/src/crowd.rs) gives the same numbers bit for bit, but measured it is only about 1.3x faster at the default
 * detail and 1.1x at ten times the pixels (the work is memory bound), under the 1.3x the project asks of a kernel. So it is switched
 * off: the JavaScript steps run. Tests and the benchmark switch it on to keep it checked; flip `enabled` here if a faster version lands.
 */
export const crowdOnCore = { enabled: false };

/** A simulation that is dropped before it finishes must still give its core memory back. */
const coreCleanup = new FinalizationRegistry<{ core: CoreExports; ptr: number; bytes: number }>((r) => r.core.rs_free(r.ptr, r.bytes));

export class CrowdSimulator {
  readonly cols: number;
  readonly rows: number;
  private readonly n: number;
  private readonly pushing: number;
  private readonly tx: Float32Array;
  private readonly ty: Float32Array;
  private readonly kScale: Float32Array;
  private x: Float32Array;
  private y: Float32Array;
  private vx: Float32Array;
  private vy: Float32Array;
  private ax: Float32Array;
  private ay: Float32Array;
  private readonly binHead: Int32Array;
  private readonly binNext: Int32Array;
  private stepNo = 0;
  /** When the Rust core runs the steps, all the arrays live in its memory (so nothing is copied per step); see `advanceCore`. */
  private coreRun: { core: CoreExports; ptr: number; bytes: number } | null = null;
  private readonly maxSpeed: number;
  readonly trajectory: CrowdTrajectory;

  constructor(input: CrowdInput) {
    const { cols, rows, dest } = input;
    const n = cols * rows;
    this.cols = cols;
    this.rows = rows;
    this.n = n;
    this.pushing = Math.min(1, Math.max(0, input.pushing));
    this.tx = new Float32Array(n);
    this.ty = new Float32Array(n);
    this.kScale = new Float32Array(n);
    this.x = new Float32Array(n);
    this.y = new Float32Array(n);
    this.vx = new Float32Array(n);
    this.vy = new Float32Array(n);
    this.ax = new Float32Array(n);
    this.ay = new Float32Array(n);
    this.binHead = new Int32Array(n).fill(-1); // one bin per cell-sized square
    this.binNext = new Int32Array(n);
    this.maxSpeed = 0.012 * Math.max(cols, rows) + 0.4;
    for (let i = 0; i < n; i++) {
      this.x[i] = (i % cols) + 0.5;
      this.y[i] = Math.floor(i / cols) + 0.5;
      this.tx[i] = (dest[i] % cols) + 0.5;
      this.ty[i] = Math.floor(dest[i] / cols) + 0.5;
      this.kScale[i] = 0.75 + 0.5 * hash01(i); // pixels pull a little differently, so they overtake each other
    }
    this.trajectory = { cols, rows, count: n, keyframes: [], bytes: 0 };
    this.startCore();
    this.keyframe();
  }

  get done(): boolean {
    return this.stepNo >= CROWD_STEPS;
  }
  get progress(): number {
    return this.stepNo / CROWD_STEPS;
  }

  /** Move the simulation into the Rust core's memory, when the core is there. */
  private startCore(): void {
    const core = crowdOnCore.enabled ? getCore() : null;
    if (!core || this.n === 0) return;
    const n = this.n;
    const bytes = n * 11 * 4;
    const ptr = core.rs_alloc(bytes);
    const mem = new Float32Array(core.memory.buffer, ptr, n * 9);
    mem.set(this.x, 0);
    mem.set(this.y, n);
    mem.set(this.vx, 2 * n);
    mem.set(this.vy, 3 * n);
    mem.set(this.ax, 4 * n);
    mem.set(this.ay, 5 * n);
    mem.set(this.tx, 6 * n);
    mem.set(this.ty, 7 * n);
    mem.set(this.kScale, 8 * n);
    this.coreRun = { core, ptr, bytes };
    coreCleanup.register(this, { core, ptr, bytes }, this);
  }

  private endCore(): void {
    const run = this.coreRun;
    if (!run) return;
    this.coreRun = null;
    coreCleanup.unregister(this);
    run.core.rs_free(run.ptr, run.bytes);
  }

  private keyframe(): void {
    const f = new Float32Array(this.n * 2);
    const run = this.coreRun;
    if (run) {
      const n = this.n;
      const m = new Float32Array(run.core.memory.buffer, run.ptr, n * 2);
      for (let i = 0; i < n; i++) {
        f[i * 2] = m[i];
        f[i * 2 + 1] = m[n + i];
      }
    } else {
      for (let i = 0; i < this.n; i++) {
        f[i * 2] = this.x[i];
        f[i * 2 + 1] = this.y[i];
      }
    }
    this.trajectory.keyframes.push(f);
    this.trajectory.bytes += f.byteLength;
  }

  /** Run for about `budgetMs`; returns true when finished. */
  step(budgetMs: number): boolean {
    const t0 = performance.now();
    while (!this.done) {
      this.advance();
      if (this.stepNo % CROWD_KEY_EVERY === 0) this.keyframe();
      if (performance.now() - t0 >= budgetMs) break;
    }
    if (this.done) this.endCore();
    return this.done;
  }

  private advance(): void {
    if (this.coreRun) return this.advanceCore();
    this.advanceJs();
  }

  private advanceCore(): void {
    const { core, ptr } = this.coreRun!;
    const s = this.stepNo / CROWD_STEPS;
    // the same three numbers the JavaScript version works out below, so both versions step identically
    const k = 0.001 + 0.018 * s * s;
    const damp = 0.97 - 0.07 * Math.max(0, (s - 0.5) * 2) ** 2;
    const push = 0.012 + 0.09 * this.pushing;
    core.rs_crowd_advance(ptr, this.n, this.cols, this.rows, k, damp, push, this.pushing > 0 ? 1 : 0, this.maxSpeed);
    this.stepNo++;
  }

  /** The JavaScript version: the reference the Rust one is tested against, and the fallback. */
  private advanceJs(): void {
    const { n, cols, rows, x, y, vx, vy, ax, ay, binHead, binNext, tx, ty, kScale } = this;
    const s = this.stepNo / CROWD_STEPS;
    // the pull grows over time; the crowd gets heavier-damped toward the end so it settles
    const k = 0.001 + 0.018 * s * s;
    const damp = 0.97 - 0.07 * Math.max(0, (s - 0.5) * 2) ** 2;
    const push = 0.012 + 0.09 * this.pushing;
    for (let i = 0; i < n; i++) {
      ax[i] = (tx[i] - x[i]) * k * kScale[i];
      ay[i] = (ty[i] - y[i]) * k * kScale[i];
    }
    if (this.pushing > 0) {
      // bins of one cell: every neighbour closer than one cell is in the 3 x 3 bins around
      binHead.fill(-1);
      for (let i = 0; i < n; i++) {
        const bx = Math.min(cols - 1, Math.max(0, Math.floor(x[i])));
        const by = Math.min(rows - 1, Math.max(0, Math.floor(y[i])));
        const b = by * cols + bx;
        binNext[i] = binHead[b];
        binHead[b] = i;
      }
      for (let i = 0; i < n; i++) {
        const bx = Math.min(cols - 1, Math.max(0, Math.floor(x[i])));
        const by = Math.min(rows - 1, Math.max(0, Math.floor(y[i])));
        for (let oy = Math.max(0, by - 1); oy <= Math.min(rows - 1, by + 1); oy++) {
          for (let ox = Math.max(0, bx - 1); ox <= Math.min(cols - 1, bx + 1); ox++) {
            for (let j = binHead[oy * cols + ox]; j >= 0; j = binNext[j]) {
              if (j <= i) continue; // each pair once, applied to both
              let dx = x[i] - x[j];
              let dy = y[i] - y[j];
              const d2 = dx * dx + dy * dy;
              if (d2 >= 1) continue;
              let d = Math.sqrt(d2);
              if (d < 1e-4) {
                const a = hash01(i * 7919 + j) * Math.PI * 2;
                dx = Math.cos(a);
                dy = Math.sin(a);
                d = 0;
              } else {
                dx /= d;
                dy /= d;
              }
              const f = push * (1 - d);
              ax[i] += dx * f;
              ay[i] += dy * f;
              ax[j] -= dx * f;
              ay[j] -= dy * f;
            }
          }
        }
      }
    }
    const maxS = this.maxSpeed;
    for (let i = 0; i < n; i++) {
      let nvx = (vx[i] + ax[i]) * damp;
      let nvy = (vy[i] + ay[i]) * damp;
      const sp = Math.hypot(nvx, nvy);
      if (sp > maxS) {
        nvx *= maxS / sp;
        nvy *= maxS / sp;
      }
      let nx = x[i] + nvx;
      let ny = y[i] + nvy;
      // bounce off the picture edges
      if (nx < 0.5) {
        nx = 1 - nx;
        nvx = Math.abs(nvx) * 0.5;
      } else if (nx > cols - 0.5) {
        nx = 2 * cols - 1 - nx;
        nvx = -Math.abs(nvx) * 0.5;
      }
      if (ny < 0.5) {
        ny = 1 - ny;
        nvy = Math.abs(nvy) * 0.5;
      } else if (ny > rows - 0.5) {
        ny = 2 * rows - 1 - ny;
        nvy = -Math.abs(nvy) * 0.5;
      }
      vx[i] = nvx;
      vy[i] = nvy;
      x[i] = Math.min(cols - 0.5, Math.max(0.5, nx));
      y[i] = Math.min(rows - 0.5, Math.max(0.5, ny));
    }
    this.stepNo++;
  }
}

/** Simulate in one go (tests, exports). */
export function simulateCrowd(input: CrowdInput): CrowdTrajectory {
  const s = new CrowdSimulator(input);
  while (!s.step(1e9)) {
    /* runs until done */
  }
  return s.trajectory;
}

/**
 * Where pixel `i` is at progress `u` (0..1 of the whole move), in cell units, written to `out[0..1]`. Smooth (Catmull-Rom) between
 * keyframes; the last stretch is blended onto the exact destination `(tx, ty)`, and u = 0 is exactly home.
 */
export function crowdPosition(traj: CrowdTrajectory, i: number, u: number, tx: number, ty: number, out: number[] | Float32Array): void {
  const frames = traj.keyframes;
  const last = frames.length - 1;
  const uu = Math.min(1, Math.max(0, u));
  const f = uu * last;
  const k = Math.min(last - 1, Math.floor(f));
  const w = f - k;
  const p0 = frames[Math.max(0, k - 1)];
  const p1 = frames[k];
  const p2 = frames[k + 1];
  const p3 = frames[Math.min(last, k + 2)];
  const w2 = w * w;
  const w3 = w2 * w;
  for (let c = 0; c < 2; c++) {
    const a = p0[i * 2 + c];
    const b = p1[i * 2 + c];
    const d = p2[i * 2 + c];
    const e = p3[i * 2 + c];
    out[c] = 0.5 * (2 * b + (-a + d) * w + (2 * a - 5 * b + 4 * d - e) * w2 + (-a + 3 * b - 3 * d + e) * w3);
  }
  if (uu > SETTLE_FROM) {
    const m = Math.min(1, (uu - SETTLE_FROM) / (1 - SETTLE_FROM));
    const s = m * m * (3 - 2 * m);
    out[0] += (tx - out[0]) * s;
    out[1] += (ty - out[1]) * s;
  }
}
