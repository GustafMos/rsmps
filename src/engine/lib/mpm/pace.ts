/**
 * Duty cycle for a heavy live simulation. A phone card that is asked for steps back to back runs at 100 % for as long as the project
 * plays, gets hot and the page stalls. The pacer keeps the card's share of time under `duty` (0.7 = at least 3 ms idle in every 10 ms): a
 * token bucket that refills at `duty` ms per ms of wall time and is spent by the measured time of each piece of work. A short burst (a
 * scrub, one frame of catching up) costs nothing; only sustained work is spread out. It changes WHEN steps run, never which steps, so
 * results stay the same bytes.
 */
export interface Pacer {
  /** Milliseconds to wait before starting more card work (0 = go now). */
  wait(): number;
  /** Report `ms` of card time just used. */
  spent(ms: number): void;
  now(): number;
  sleep(ms: number): Promise<void>;
}

export class DutyPacer implements Pacer {
  private tokens: number;
  private last: number;
  /** Total milliseconds this pacer made work wait (diagnostics, tests). */
  waited = 0;

  constructor(
    readonly duty = 0.7,
    readonly burstMs = 150,
    private readonly clock: () => number = () => performance.now(),
    private readonly sleeper: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
  ) {
    this.tokens = burstMs;
    this.last = clock();
  }

  now(): number {
    return this.clock();
  }

  private refill(): void {
    const t = this.clock();
    this.tokens = Math.min(this.burstMs, this.tokens + Math.max(0, t - this.last) * this.duty);
    this.last = t;
  }

  wait(): number {
    this.refill();
    return this.tokens >= 0 ? 0 : Math.min(500, -this.tokens / this.duty);
  }

  spent(ms: number): void {
    this.refill();
    this.tokens -= Math.max(0, ms);
  }

  async sleep(ms: number): Promise<void> {
    this.waited += ms;
    await this.sleeper(ms);
  }
}

/** One pacer per card, shared by every live simulation on it (two simulations together still leave the card its idle gaps). */
const livePacers = new WeakMap<object, DutyPacer>();
export function livePacer(device: object): DutyPacer {
  let p = livePacers.get(device);
  if (!p) livePacers.set(device, (p = new DutyPacer(LIVE_DUTY, 150)));
  return p;
}

/** The card's share a live simulation may use (see DutyPacer). */
export const LIVE_DUTY = 0.7;

/**
 * The most work ONE live evaluation may step (the units of `SUBMIT_BUDGET`: particles plus active cells, times substeps). 24 million is about
 * a quarter of a second on a middle phone card, so this is about 120 ms. A run further behind the frame asked for shows the newest frame
 * it reached and is asked again (`RenderCtx.provisional`), so one evaluation never holds the page for seconds. Exports step all the way.
 */
export const LIVE_WORK_BUDGET = 11_500_000;
/** The budget in force (a box so tests can make the pieces small; nothing else changes it). */
export const liveWork = { budget: LIVE_WORK_BUDGET };
